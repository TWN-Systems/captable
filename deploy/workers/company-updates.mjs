// Private, immutable company update publications. Draft editing retains the
// existing workspace_records kind='updates' data/schema. Share grants bind
// verified membership subject and exact grant generation, not email or URL.
import {publishInboxEvent} from "./notifications.mjs";
const err=(status,error)=>({status,error});
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const subject=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>0&&x<Number.MAX_SAFE_INTEGER;
const exact=(o,keys)=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function ensure(db){
 db.exec("CREATE TABLE IF NOT EXISTS workspace_records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,actor TEXT NOT NULL,revision INTEGER NOT NULL,fields TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS workspace_audit(event TEXT PRIMARY KEY,record_id TEXT NOT NULL,kind TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,revision INTEGER NOT NULL,happened_at TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS update_publications(id TEXT PRIMARY KEY,update_id TEXT NOT NULL,draft_revision INTEGER NOT NULL,fields TEXT NOT NULL,actor TEXT NOT NULL,published_at TEXT NOT NULL,revoked_at TEXT)");
 db.exec("CREATE INDEX IF NOT EXISTS update_publications_draft ON update_publications(update_id,published_at)");
 db.exec("CREATE TABLE IF NOT EXISTS update_shares(id TEXT PRIMARY KEY,publication_id TEXT NOT NULL,subject TEXT NOT NULL,grant_id TEXT NOT NULL,created_at TEXT NOT NULL,revoked_at TEXT)");
 db.exec("CREATE INDEX IF NOT EXISTS update_shares_member ON update_shares(subject,grant_id,publication_id,revoked_at)");
 db.exec("CREATE UNIQUE INDEX IF NOT EXISTS update_one_active_share ON update_shares(publication_id,subject,grant_id) WHERE revoked_at IS NULL");
 db.exec("CREATE TABLE IF NOT EXISTS update_requests(actor TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,receipt TEXT NOT NULL,PRIMARY KEY(actor,request_id))");
}
function validateFields(fields){
 if(!exact(fields,["title","body","date"])||typeof fields.title!=="string"||!fields.title.trim()||fields.title.length>256||/[\u0000-\u001f\u007f]/.test(fields.title)||typeof fields.body!=="string"||!fields.body.trim()||fields.body.length>4096||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(fields.body)||typeof fields.date!=="string"||fields.date&&(!/^\d{4}-\d{2}-\d{2}$/.test(fields.date)||Number.isNaN(Date.parse(fields.date))||new Date(fields.date).toISOString().slice(0,10)!==fields.date))return null;
 return {title:fields.title.trim(),body:fields.body,date:fields.date};
}
function recipientSet(recipients){
 if(!Array.isArray(recipients)||!recipients.length||recipients.length>100)return null;
 const result=[],seen=new Set();
 for(const r of recipients){if(!exact(r,["subject","grantId"])||!subject(r.subject)||!uuid(r.grantId)||seen.has(r.subject))return null;seen.add(r.subject);result.push({subject:r.subject,grantId:r.grantId});}
 return result.sort((a,b)=>a.subject.localeCompare(b.subject));
}
function validated(command){
 if(!command||!uuid(command.requestId))return null;
 const requestId=command.requestId,op=command.op;
 if(op==="create"&&exact(command,["op","requestId","fields"])){const fields=validateFields(command.fields);return fields?{op,requestId,fields}:null;}
 if(op==="edit"&&exact(command,["op","requestId","id","expectedRevision","fields"])&&uuid(command.id)&&rev(command.expectedRevision)){const fields=validateFields(command.fields);return fields?{op,requestId,id:command.id,expectedRevision:command.expectedRevision,fields}:null;}
 if(["clone","archive"].includes(op)&&exact(command,["op","requestId","id","expectedRevision"])&&uuid(command.id)&&rev(command.expectedRevision))return {op,requestId,id:command.id,expectedRevision:command.expectedRevision};
 if(op==="publish"&&exact(command,["op","requestId","id","expectedRevision","recipients"])&&uuid(command.id)&&rev(command.expectedRevision)){const recipients=recipientSet(command.recipients);return recipients?{op,requestId,id:command.id,expectedRevision:command.expectedRevision,recipients}:null;}
 if(op==="share"&&exact(command,["op","requestId","publicationId","recipients"])&&uuid(command.publicationId)){const recipients=recipientSet(command.recipients);return recipients?{op,requestId,publicationId:command.publicationId,recipients}:null;}
 if(op==="revoke"&&exact(command,["op","requestId","publicationId","shareId"])&&uuid(command.publicationId)&&uuid(command.shareId))return {op,requestId,publicationId:command.publicationId,shareId:command.shareId};
 if(op==="unpublish"&&exact(command,["op","requestId","publicationId"])&&uuid(command.publicationId))return {op,requestId,publicationId:command.publicationId};
 return null;
}
const decode=r=>({id:r.id,revision:r.revision,fields:JSON.parse(r.fields),status:r.status,createdAt:r.created_at,updatedAt:r.updated_at});
const publicView=r=>({id:r.id,updateId:r.update_id,draftRevision:r.draft_revision,fields:JSON.parse(r.fields),publishedAt:r.published_at,revokedAt:r.revoked_at});
const shareView=r=>({id:r.id,subject:r.subject,grantId:r.grant_id,createdAt:r.created_at,revokedAt:r.revoked_at});
export function companyUpdates(store,actor,role,grantId,id,command,approvedRecipients=[]){
 if(!subject(actor)||!["owner","editor","viewer"].includes(role))return err(403,"Company update access required");
 if(role!=="owner"&&!uuid(grantId))return err(403,"Verified membership required");
 const db=store.sql;ensure(db);
 const ownDraft=id=>db.exec("SELECT * FROM workspace_records WHERE kind='updates' AND id=?",id).toArray()[0];
 const publication=p=>db.exec("SELECT * FROM update_publications WHERE id=?",p).toArray()[0];
 const shares=p=>db.exec("SELECT * FROM update_shares WHERE publication_id=? ORDER BY created_at,id",p).toArray().map(shareView);
 if(!command){
  if(role!=="owner"){
   const query="SELECT DISTINCT p.* FROM update_publications p JOIN update_shares s ON p.id=s.publication_id WHERE p.revoked_at IS NULL AND s.revoked_at IS NULL AND s.subject=? AND s.grant_id=?";
   if(id){const item=db.exec(query+" AND p.id=?",actor,grantId,id).toArray()[0];return item?{canManage:false,publication:publicView(item)}:err(404,"Update not found");}
   const rows=db.exec(query+" ORDER BY p.published_at DESC,p.id LIMIT 201",actor,grantId).toArray();
   return {canManage:false,publications:rows.slice(0,200).map(publicView),truncated:rows.length>200};
  }
  if(id){
   const draft=ownDraft(id);
   if(!draft)return err(404,"Update not found");
   return {canManage:true,record:decode(draft),publications:db.exec("SELECT * FROM update_publications WHERE update_id=? ORDER BY revoked_at IS NOT NULL,published_at DESC,id LIMIT 200",id).toArray().map(p=>({...publicView(p),shares:shares(p.id)}))};
  }
  const rows=db.exec("SELECT * FROM workspace_records WHERE kind='updates' AND (status!='archived' OR EXISTS(SELECT id FROM update_publications p WHERE p.update_id=workspace_records.id AND p.revoked_at IS NULL)) ORDER BY updated_at DESC,id LIMIT 201").toArray();
  return {canManage:true,records:rows.slice(0,200).map(r=>({...decode(r),activePublications:db.exec("SELECT COUNT(*) AS n FROM update_publications WHERE update_id=? AND revoked_at IS NULL",r.id).one().n})),truncated:rows.length>200};
 }
 if(role!=="owner"||id)return err(403,"Owner access required");
 const c=validated(command);
 if(!c)return err(422,"Invalid update command");
 const fingerprint=JSON.stringify(c);
 // The HTTP handler validates exact current recipient membership generation.
 // The DO requires the same approved set rather than trusting the payload.
 if(c.recipients&&JSON.stringify(recipientSet(approvedRecipients))!==JSON.stringify(c.recipients))return err(422,"Choose active, verified recipient memberships");
 return store.transactionSync(()=>{
  const replay=db.exec("SELECT fingerprint,receipt FROM update_requests WHERE actor=? AND request_id=?",actor,c.requestId).toArray()[0];
  if(replay)return replay.fingerprint===fingerprint?JSON.parse(replay.receipt):err(409,"Request ID was already used for another update");
  const now=new Date().toISOString(),event=crypto.randomUUID();
  let result,recordId,revision;
  const addShares=(pub,list)=>{
   if(db.exec("SELECT COUNT(*) AS n FROM update_shares WHERE publication_id=?",pub).one().n+list.length>1000)return err(422,"Publication share history capacity reached");
   for(const r of list)if(db.exec("SELECT id FROM update_shares WHERE publication_id=? AND subject=? AND grant_id=? AND revoked_at IS NULL",pub,r.subject,r.grantId).toArray().length)return err(409,"A chosen member already has access");
   for(const r of list){db.exec("INSERT INTO update_shares VALUES(?,?,?,?,?,NULL)",crypto.randomUUID(),pub,r.subject,r.grantId,now);publishInboxEvent(store,{subject:r.subject,grantId:r.grantId,eventId:event,type:"update.published",message:"A private company update was shared with you",at:now});}
   return null;
  };
  if(c.op==="create"){
   if(db.exec("SELECT COUNT(*) AS n FROM workspace_records WHERE kind='updates' AND status!='archived'").one().n>=1000)return err(422,"Update capacity reached");
   recordId=crypto.randomUUID();revision=1;
   db.exec("INSERT INTO workspace_records VALUES(?,?,?,?,?,?,?,?)",recordId,"updates",actor,revision,JSON.stringify(c.fields),"draft",now,now);
   result={record:decode(ownDraft(recordId))};
  }else if(["edit","clone","archive","publish"].includes(c.op)){
   const prior=ownDraft(c.id);
   if(!prior||prior.status==="archived")return err(404,"Update not found");
   if(prior.revision!==c.expectedRevision)return err(409,"Draft changed; reload before saving");
   recordId=c.id;revision=prior.revision;
   if(c.op==="edit"){revision++;db.exec("UPDATE workspace_records SET fields=?,revision=?,updated_at=? WHERE id=?",JSON.stringify(c.fields),revision,now,c.id);result={record:decode(ownDraft(recordId))};}
   else if(c.op==="clone"){
    if(db.exec("SELECT COUNT(*) AS n FROM workspace_records WHERE kind='updates' AND status!='archived'").one().n>=1000)return err(422,"Update capacity reached");
    const fields=JSON.parse(prior.fields);fields.title=("Copy of "+fields.title).slice(0,256);revision=1;recordId=crypto.randomUUID();db.exec("INSERT INTO workspace_records VALUES(?,?,?,?,?,?,?,?)",recordId,"updates",actor,revision,JSON.stringify(fields),"draft",now,now);result={record:decode(ownDraft(recordId))};
   }else if(c.op==="archive"){
    if(db.exec("SELECT id FROM update_publications WHERE update_id=? AND revoked_at IS NULL",c.id).toArray().length)return err(409,"Unpublish active snapshots before archiving the draft");
    revision++;db.exec("UPDATE workspace_records SET revision=?,status='archived',updated_at=? WHERE id=?",revision,now,c.id);result={record:decode(ownDraft(recordId))};
   }else{
    const fields=JSON.parse(prior.fields);
    const checked=validateFields({title:fields.title,body:fields.body,date:fields.date||""});
    if(!checked)return err(422,"Edit this legacy draft before publishing");
    if(db.exec("SELECT id FROM update_publications WHERE update_id=? AND draft_revision=? AND revoked_at IS NULL",c.id,revision).toArray().length)return err(409,"This revision is already published; share the existing snapshot");
    if(db.exec("SELECT COUNT(*) AS n FROM update_publications WHERE update_id=? AND revoked_at IS NULL",c.id).one().n>=200)return err(422,"Unpublish an older snapshot before publishing another");
    const pid=crypto.randomUUID();db.exec("INSERT INTO update_publications VALUES(?,?,?,?,?,?,NULL)",pid,c.id,revision,JSON.stringify(checked),actor,now);
    const failure=addShares(pid,c.recipients);if(failure)throw Error("New publication unexpectedly conflicts");
    result={publication:{...publicView(publication(pid)),shares:shares(pid)}};
   }
  }else{
   const p=publication(c.publicationId);if(!p||p.revoked_at)return err(404,"Active publication not found");
   recordId=p.update_id;revision=p.draft_revision;
   if(c.op==="share"){const failure=addShares(p.id,c.recipients);if(failure)return failure;}
   else if(c.op==="revoke"){
    const share=db.exec("SELECT * FROM update_shares WHERE publication_id=? AND id=? AND revoked_at IS NULL",p.id,c.shareId).toArray()[0];if(!share)return err(404,"Active recipient share not found");
    db.exec("UPDATE update_shares SET revoked_at=? WHERE id=?",now,c.shareId);
   }else if(c.op==="unpublish"){
    db.exec("UPDATE update_publications SET revoked_at=? WHERE id=?",now,p.id);db.exec("UPDATE update_shares SET revoked_at=? WHERE publication_id=? AND revoked_at IS NULL",now,p.id);
   }
   result={publication:{...publicView(publication(p.id)),shares:shares(p.id)}};
  }
  const action={"create":"create","edit":"update","clone":"clone","archive":"archive","publish":"published","share":"shared","revoke":"share_revoked","unpublish":"unpublished"}[c.op];
  db.exec("INSERT INTO workspace_audit VALUES(?,?,?,?,?,?,?)",event,recordId,"updates",actor,action,revision,now);
  const receipt={...result,auditEvent:event};
  db.exec("INSERT INTO update_requests VALUES(?,?,?,?)",actor,c.requestId,fingerprint,JSON.stringify(receipt));
  return receipt;
 });
}
const reply=(r)=>Response.json(r,{status:r?.status||200,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
export async function serveCompanyUpdates(req,body,path,directory,book,identity,base,company,admins){
 const match=path.match(/^\/updates(?:\/([0-9a-f-]{36}))?$/);if(!match)return reply(err(404,"Unknown update path"));
 // Resolve membership on every request, including exact publication detail.
 const member=await directory.teamIdentity(base,company,identity);
 if(!member||!["owner","editor","viewer"].includes(member.role))return reply(err(403,"Company update access required"));
 if(req.method==="GET")return reply(await book.updates(identity.actor,member.role,member.grantId,match[1]||null,null,[]));
 if(req.method!=="POST"||match[1])return reply(err(405,"Method not allowed"));
 if(member.role!=="owner"||req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return reply(err(403,"Forbidden"));
 let command;try{command=await body(req)}catch{return reply(err(400,"Invalid update request"))}
 const checked=validated(command);if(!checked)return reply(err(422,"Invalid update command"));
 let approved=[];
 if(checked.recipients){
  const team=await directory.team(base,company,identity,null,admins);if(team.error)return reply(team);
  approved=checked.recipients.filter(r=>team.members.some(m=>m.subject===r.subject&&m.grant_id===r.grantId&&["editor","viewer"].includes(m.role)));
  if(approved.length!==checked.recipients.length)return reply(err(422,"Select active editor or viewer membership"));
 }
 return reply(await book.updates(identity.actor,member.role,member.grantId,null,command,approved));
}
