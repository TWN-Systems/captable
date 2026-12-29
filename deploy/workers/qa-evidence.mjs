// Private user-reviewed QA evidence. Uses the existing CompanyBook and browser Access
// identity; no public publisher, agent credential, or financial operation.
const MAX=16*1024*1024, CAP=50, RATE=12;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HASH=/^[a-f0-9]{64}$/;
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox","Referrer-Policy":"no-referrer"};
const reply=(v,status=200)=>Response.json(v,{status,headers});
const error=(status,message)=>({status,error:message});
const fail=(status,message)=>reply({error:message},status);
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
const text=new TextEncoder();
const canUpload=role=>["owner","editor","viewer"].includes(role);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const publicView=r=>({id:r.id,sha:r.digest,size:r.size,type:r.media_type,context:JSON.parse(r.report_context),createdAt:r.committed_at});
const draftLink=id=>"https://github.com/TWN-Systems/captable/issues/new?"+new URLSearchParams({title:"Private QA evidence: "+id.slice(0,12),body:"CapTable private evidence reference: "+id+"\nReview the capture through the authorized company QA review page. Do not attach customer data or copy raw media into GitHub."});

export function qaRecords(store,identity,command){
 const {actor,role,grantId}=identity;
 if(!canUpload(role)||typeof actor!=="string"||!actor||(role!=="owner"&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(grantId||"")))return error(403,"Company membership required");
 const db=store.sql;
 db.exec("CREATE TABLE IF NOT EXISTS qa_evidence(id TEXT PRIMARY KEY,actor TEXT NOT NULL,grant_id TEXT NOT NULL,request_id TEXT NOT NULL,digest TEXT NOT NULL,size INTEGER NOT NULL,media_type TEXT NOT NULL,report_context TEXT NOT NULL,state TEXT NOT NULL,created_at TEXT NOT NULL,committed_at TEXT,UNIQUE(actor,grant_id,request_id))");
 db.exec("CREATE TABLE IF NOT EXISTS qa_rate(minute INTEGER PRIMARY KEY,attempts INTEGER NOT NULL)");
 const grant=grantId||"owner";
 if(command.op==="list"||command.op==="get"){
  if(role!=="owner")return error(403,"Owner review required");
  if(command.op==="get"){
    const row=db.exec("SELECT * FROM qa_evidence WHERE id=? AND state='committed'",command.id).toArray()[0];
    return row?{report:publicView(row)}:error(404,"Evidence not found");
  }
  return {reports:db.exec("SELECT * FROM qa_evidence WHERE state='committed' ORDER BY committed_at DESC,id LIMIT ?",CAP).toArray().map(publicView)};
 }
 if(command.op==="admit"){
  return store.transactionSync(()=>{
   const minute=Math.floor(Date.now()/60000);
   db.exec("DELETE FROM qa_rate WHERE minute!=?",minute);
   const row=db.exec("SELECT attempts FROM qa_rate WHERE minute=?",minute).toArray()[0];
   if((row?.attempts||0)>=RATE)return error(429,"Too many report attempts; retry next minute");
   db.exec("INSERT INTO qa_rate VALUES(?,1) ON CONFLICT(minute) DO UPDATE SET attempts=attempts+1",minute);
   return {allowed:true};
  });
 }
 const {id,requestId,digest,size,type,context}=command;
 if(!HASH.test(id||"")||!UUID.test(requestId||"")||!HASH.test(digest||"")||!Number.isSafeInteger(size)||size<1||size>MAX||!["image/png","video/webm"].includes(type)||typeof context!=="string"||text.encode(context).length>1200)return error(422,"Invalid evidence reservation");
 return store.transactionSync(()=>{
  let row=db.exec("SELECT * FROM qa_evidence WHERE actor=? AND grant_id=? AND request_id=?",actor,grant,requestId).toArray()[0];
  if(row&&(row.id!==id||row.digest!==digest||row.size!==size||row.media_type!==type||row.report_context!==context))return error(409,"Request ID conflicts with an existing capture");
  if(command.op==="reserve"){
   if(!row){
    if(db.exec("SELECT COUNT(*) AS n FROM qa_evidence").one().n>=CAP)return error(422,"Company QA evidence capacity reached");
    db.exec("INSERT INTO qa_evidence VALUES(?,?,?,?,?,?,?,?,?,?,NULL)",id,actor,grant,requestId,digest,size,type,context,"pending",new Date().toISOString());
    row=db.exec("SELECT * FROM qa_evidence WHERE id=?",id).one();
   }
   return {report:publicView(row),committed:row.state==="committed"};
  }
  if(command.op!=="commit"||!row)return error(404,"Evidence reservation not found");
  if(row.state==="pending"){
   db.exec("UPDATE qa_evidence SET state='committed',committed_at=? WHERE id=?",new Date().toISOString(),id);
   row=db.exec("SELECT * FROM qa_evidence WHERE id=?",id).one();
  }
  return {report:publicView(row)};
 });
}
async function bounded(body){
 const reader=body?.getReader();if(!reader)return null;const parts=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();return null;}parts.push(value);}}finally{reader.releaseLock();}
 if(!size)return null;const returned=new Uint8Array(size);let pos=0;for(const part of parts){returned.set(part,pos);pos+=part.length;}return returned;
}
function validMedia(bytes,type){const signature=type==="image/png"?[137,80,78,71,13,10,26,10]:[26,69,223,163];return signature.every((v,i)=>bytes[i]===v);}
function contextOf(req,company,base){
 const encoded=req.headers.get("x-qa-context")||"";
 if(!encoded||encoded.length>2048)return null;
 try{
  const raw=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));if(raw.length>1200)return null;
  const c=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  if(!c||typeof c!=="object"||Array.isArray(c)||Object.keys(c).sort().join(",")!=="note,page,release"||typeof c.note!=="string"||typeof c.page!=="string"||typeof c.release!=="string"||!c.note.trim()||c.note.length>300||c.page.length>400||!(/^[a-zA-Z0-9._:+-]{0,80}$/).test(c.release)||/[\u0000-\u001f\u007f]/.test(c.note))return null;
  const page=new URL(c.page);
  if(page.origin!==new URL(req.url).origin||page.search||page.hash||page.username||page.password)return null;
  if(page.pathname!=="/"){
    const match=page.pathname.match(/^\/company\/([0-9a-f-]{36})(?:\/|$)/);
    if(company===base&&match||company!==base&&match?.[1]!==company)return null;
    if(!page.pathname.startsWith("/company"))return null;
  }
  return JSON.stringify({note:c.note,page:page.href,release:c.release});
 }catch{return null;}
}
async function verifiedBytes(bucket,key,receipt){
 const object=await bucket.get(key);
 if(!object||!object.body||object.size!==receipt.size||object.size>MAX)return null;
 const bytes=await bounded(object.body);
 return bytes&&bytes.length===receipt.size&&await hash(bytes)===receipt.sha&&validMedia(bytes,receipt.type)?bytes:null;
}
export async function serveQaEvidence(req,env,identity,book,relative,base,stillMember){
 const role=identity.role,root="/qa-evidence",url=new URL(req.url),bucket=env.QA_MEDIA;
 if(env.MODE!=="live"||!canUpload(role))return fail(403,"Company membership required");
 if(relative===root+"/capability"&&req.method==="GET")return reply({enabled:env.QA_ENABLED==="true"&&!!bucket,canReview:role==="owner"&&!!bucket});
 if(!bucket)return fail(503,"Private QA storage not configured");
 const sendRecords=command=>book().qaEvidence(identity,command);
 const key=id=>"captable/qa/v1/"+env.COMPANY_ID+"/"+id;
 if(req.method==="GET"){
  if(role!=="owner")return fail(403,"Owner review required");
  if(relative===root||relative===root+"/review"){
   const value=await sendRecords({op:"list"});
   if(value.error)return fail(value.status,value.error);
   if(!await stillMember())return fail(403,"Membership changed");
   const reports=value.reports.map(r=>({...r,issueDraft:draftLink(r.id)}));
   if(relative===root)return reply({reports});
   // Only reviewed owner sees raw note/context. Link contains opaque ID only.
   const basePath=url.pathname.slice(0,-"/review".length);
   const rows=reports.map(r=>`<article><h2>${esc(r.context.note)}</h2><p>${esc(r.context.page)} · ${esc(r.context.release||"unknown release")} · ${esc(r.createdAt)}</p><p><a href="${esc(basePath+"/"+r.id)}">Download private capture</a> · <a href="${esc(r.issueDraft)}" rel="noreferrer">Open private GitHub issue draft</a></p><small>Evidence ID ${esc(r.id)}</small></article>`).join("");
   return new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Private QA reports</title><style>html{color-scheme:light dark}body{font:16px system-ui;margin:auto;max-width:800px;padding:24px}article{padding:16px;border:1px solid GrayText;border-radius:8px;margin:12px 0}a{color:LinkText}small{overflow-wrap:anywhere}</style></head><body><h1>Private QA reports</h1><p>Review evidence before opening an issue. The draft includes only the private evidence reference, not the media or raw note.</p>${rows||"<p>No saved reports.</p>"}</body></html>`,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
  }
  const match=relative.match(/^\/qa-evidence\/([0-9a-f]{64})$/);
  if(!match)return fail(404,"Evidence not found");
  const value=await sendRecords({op:"get",id:match[1]});
  if(value.error)return fail(value.status,value.error);
  const data=await verifiedBytes(bucket,key(match[1]),value.report);
  if(!data)return fail(503,"Evidence integrity verification failed");
  if(!await stillMember())return fail(403,"Membership changed");
  return new Response(data,{headers:{...headers,"Content-Type":value.report.type,"Content-Disposition":`attachment; filename="qa-${match[1]}.${value.report.type==="image/png"?"png":"webm"}"`}});
 }
 if(relative!==root||req.method!=="POST")return fail(405,"Method not allowed");
 if(env.QA_ENABLED!=="true")return fail(503,"Private reporting paused");
 if(req.headers.get("origin")!==url.origin||req.headers.get("x-qa-reviewed")!=="yes")return fail(403,"Explicit review and same origin required");
 const admitted=await sendRecords({op:"admit"});if(admitted.error)return fail(admitted.status,admitted.error);
 const type=req.headers.get("content-type"),requestId=req.headers.get("x-qa-id")||"",expected=req.headers.get("x-qa-sha256")||"",context=contextOf(req,env.COMPANY_ID,base);
 if(!["image/png","video/webm"].includes(type))return fail(415,"PNG or WebM required");
 if(!UUID.test(requestId)||!HASH.test(expected)||!context)return fail(400,"Invalid capture metadata");
 if(Number(req.headers.get("content-length"))>MAX)return fail(413,"Capture exceeds 16 MiB");
 const bytes=await bounded(req.body);if(!bytes)return fail(413,"Missing capture or exceeds 16 MiB");
 if(!validMedia(bytes,type))return fail(415,"Capture does not match media type");
 const digest=await hash(bytes);if(digest!==expected)return fail(400,"Capture hash mismatch");
 const id=await hash(text.encode(JSON.stringify([env.COMPANY_ID,identity.actor,identity.grantId||"owner",requestId])));
 if(!await stillMember())return fail(403,"Membership changed");
 const details={id,requestId,digest,size:bytes.length,type,context};
 const reserved=await sendRecords({op:"reserve",...details});if(reserved.error)return fail(reserved.status,reserved.error);
 if(!reserved.committed)await bucket.put(key(id),bytes,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:type},customMetadata:{sha256:digest}});
 if(!await verifiedBytes(bucket,key(id),reserved.report))return fail(503,"Evidence persistence unverified; retry same capture");
 if(!await stillMember())return fail(403,"Membership changed");
 const committed=await sendRecords({op:"commit",...details});if(committed.error)return fail(committed.status,committed.error);
 return reply({id,sha:digest,size:bytes.length,state:"private-evidence"},reserved.committed?200:201);
}
