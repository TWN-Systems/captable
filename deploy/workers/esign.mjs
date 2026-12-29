// Worker signing envelopes use the same private CompanyBook and committed R2
// document receipt as the data room. No bearer link, external email, or PKI claim.
import { documentRecords } from "./workspace.mjs";
import { uuid } from "./companies.mjs";
import { normalizeFields, normalizeValues, inspectPdf, renderCompletedPdf, DERIVED_MAX } from "./esign-pdf.mjs";
const MAX=5*1024*1024, schema="captable.esign.evidence.v1";
const consent="I have reviewed the exact document identified by this SHA-256 digest and intend to sign it electronically.";
const invalid=(error,status=422)=>({error,status});
const notFound=()=>invalid("Signing request not found",404);
const emailOf=value=>typeof value==="string"?value.trim().toLowerCase():"";
const emailOk=value=>value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const digestOk=value=>typeof value==="string"&&/^[0-9a-f]{64}$/.test(value);
const str=(value,max,required=true)=>typeof value==="string"&&value.length<=max&&(!required||Boolean(value.trim()))&&!/[\u0000-\u001f\u007f]/.test(value);
const exact=(obj,keys)=>obj&&typeof obj==="object"&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const manager=identity=>["owner","administrator"].includes(identity.role);
function init(db){
 db.exec("CREATE TABLE IF NOT EXISTS signing_envelopes(id TEXT PRIMARY KEY,creator TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,title TEXT NOT NULL,room_id TEXT NOT NULL,file_id TEXT NOT NULL,file_name TEXT NOT NULL,digest TEXT NOT NULL,size INTEGER NOT NULL,ordered INTEGER NOT NULL,message TEXT NOT NULL,state TEXT NOT NULL,created_at TEXT NOT NULL,expires_at TEXT NOT NULL,completed_at TEXT,UNIQUE(creator,request_id))");
 db.exec("CREATE TABLE IF NOT EXISTS signing_recipients(envelope_id TEXT NOT NULL,position INTEGER NOT NULL,email TEXT NOT NULL,name TEXT NOT NULL,state TEXT NOT NULL,subject TEXT,identity_issuer TEXT,signature_name TEXT,acted_at TEXT,evidence TEXT,PRIMARY KEY(envelope_id,email),UNIQUE(envelope_id,position))");
 db.exec("CREATE INDEX IF NOT EXISTS signing_recipient_email ON signing_recipients(email,envelope_id)");
 db.exec("CREATE TABLE IF NOT EXISTS signing_template_fields(envelope_id TEXT PRIMARY KEY,fields TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS signing_pdf_artifacts(envelope_id TEXT PRIMARY KEY,digest TEXT NOT NULL,size INTEGER NOT NULL,state TEXT NOT NULL,committed_at TEXT,audit_event TEXT)");
 db.exec("CREATE TABLE IF NOT EXISTS signing_events(id TEXT PRIMARY KEY,envelope_id TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,evidence TEXT NOT NULL,created_at TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS workspace_audit(event TEXT PRIMARY KEY,record_id TEXT NOT NULL,kind TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,revision INTEGER NOT NULL,happened_at TEXT NOT NULL)");
}
const recipientRows=(db,id)=>db.exec("SELECT * FROM signing_recipients WHERE envelope_id=? ORDER BY position",id).toArray();
function accessible(db,identity,id){
 const row=db.exec("SELECT * FROM signing_envelopes WHERE id=?",id).toArray()[0];
 if(!row)return null;
 const people=recipientRows(db,id),self=people.find(r=>r.email===identity.email&&(!r.subject||r.subject===identity.actor));
 if(!manager(identity)&&!self)return null;
 return {row,people,self};
}
const templateFields=(db,id)=>JSON.parse(db.exec("SELECT fields FROM signing_template_fields WHERE envelope_id=?",id).toArray()[0]?.fields||"[]");
function pdfReceipt(db,id){
 const r=db.exec("SELECT p.* FROM signing_pdf_artifacts p JOIN signing_events e ON e.id=p.audit_event AND e.envelope_id=p.envelope_id AND e.action='pdf_generated' WHERE p.envelope_id=? AND p.state='committed'",id).toArray()[0];
 return r?{sha256:r.digest,size:r.size,committedAt:r.committed_at}:null;
}
function status(row){return row.state==="pending"&&Date.now()>=Date.parse(row.expires_at)?"expired":row.state}
function view(db,identity,entry){
 const {row,people,self}=entry, state=status(row),admin=manager(identity);
 const p=r=>({email:r.email,name:r.name,position:r.position,state:r.state,actedAt:r.acted_at,evidence:r.evidence?JSON.parse(r.evidence):null});
 const next=people.find(r=>r.state==="pending");
 return {id:row.id,title:row.title,document:{roomId:row.room_id,fileId:row.file_id,name:row.file_name,sha256:row.digest,size:row.size},ordered:Boolean(row.ordered),message:row.message,
  state,createdAt:row.created_at,expiresAt:row.expires_at,completedAt:row.completed_at,recipientCount:people.length,acceptedCount:people.filter(r=>r.state==="accepted").length,
  recipients:(admin?people:self?[self]:[]).map(p),mine:self?p(self):null,canDecide:Boolean(state==="pending"&&self?.state==="pending"&&(!row.ordered||next?.email===self.email)),
  canRevoke:admin&&state==="pending",fields:templateFields(db,row.id).filter(f=>admin||f.recipientEmail===self?.email),completedPdf:pdfReceipt(db,row.id),events:admin?db.exec("SELECT evidence FROM signing_events WHERE envelope_id=? ORDER BY created_at,id",row.id).toArray().map(r=>JSON.parse(r.evidence)):self?.evidence?[JSON.parse(self.evidence)]:[]};
}
function audit(db,identity,company,id,action,detail,at){
 const eventId=crypto.randomUUID();
 const record={schema,eventId,companyId:company,requestId:id,action,actorSubject:identity.actor,actorEmail:identity.email,identityIssuer:identity.issuer,...(typeof identity.grantId==="string"?{membershipGrantId:identity.grantId}:{}),occurredAt:at,...detail};
 // Canonical JSON in insertion order is preserved byte-equivalently as the event.
 db.exec("INSERT INTO signing_events VALUES(?,?,?,?,?,?)",eventId,id,identity.actor,action,JSON.stringify(record),at);
 db.exec("INSERT INTO workspace_audit VALUES(?,?,?,?,?,?,?)",eventId,id,"esign",identity.actor,"signing_"+action,1,at);
 return record;
}
function createFields(c){
 const keys=["op","requestId","title","roomId","fileId","recipients","ordered","message"];if(Object.hasOwn(c??{},"templateFields"))keys.push("templateFields");
 if(!exact(c,keys)||!uuid(c.requestId)||!uuid(c.roomId)||!uuid(c.fileId)||!str(c.title,160)||!str(c.message,2000,false)||typeof c.ordered!=="boolean"||!Array.isArray(c.recipients)||!c.recipients.length||c.recipients.length>12)return null;
 const recipients=[];
 for(const r of c.recipients){
  if(!exact(r,["email","name"])||!str(r.name,160,false)||!emailOk(emailOf(r.email))||recipients.some(p=>p.email===emailOf(r.email)))return null;
  recipients.push({email:emailOf(r.email),name:r.name.trim()});
 }
 let templateFields;
 if(Object.hasOwn(c,"templateFields"))try{templateFields=normalizeFields(c.templateFields,recipients)}catch{return null}
 return {title:c.title.trim(),roomId:c.roomId,fileId:c.fileId,recipients,ordered:c.ordered,message:c.message.trim(),...(templateFields?{templateFields}:{})};
}
// Only called by trusted Worker RPC. Actor/issuer/role derive from a verified
// request; command fields cannot overwrite them. Calls for one company share its book.
export function signingRecords(store,company,identity,command){
 if(!identity||!str(identity.actor,200)||!emailOk(emailOf(identity.email))||!str(identity.issuer,300)||!str(company,100))return invalid("Forbidden",403);
 identity={...identity,email:emailOf(identity.email)};
 const db=store.sql;init(db);
 if(!command||typeof command!=="object")return invalid("Invalid command");
 const {op,id}=command;
 if(op==="list"&&exact(command,["op"])){
  const rows=manager(identity)?db.exec("SELECT id FROM signing_envelopes ORDER BY created_at DESC,id LIMIT 501").toArray():db.exec("SELECT e.id FROM signing_envelopes e JOIN signing_recipients r ON r.envelope_id=e.id WHERE r.email=? AND (r.subject IS NULL OR r.subject=?) ORDER BY e.created_at DESC,e.id LIMIT 501",identity.email,identity.actor).toArray();
  return {requests:rows.slice(0,500).map(x=>view(db,identity,accessible(db,identity,x.id))),truncated:rows.length>500,consentStatement:consent};
 }
 if(op==="create"){
  if(!manager(identity))return invalid("Only a company owner or administrator can create signing requests",403);
  const fields=createFields(command);
  if(!fields)return invalid("Enter a title, committed document and one to twelve unique recipients");
  const fingerprint=JSON.stringify(fields);
  return store.transactionSync(()=>{
   const prior=db.exec("SELECT * FROM signing_envelopes WHERE creator=? AND request_id=?",identity.actor,command.requestId).toArray()[0];
   if(prior)return prior.fingerprint===fingerprint?{request:view(db,identity,accessible(db,identity,prior.id)),replayed:true}:invalid("Request ID was used for different signing details",409);
   if(db.exec("SELECT COUNT(*) AS n FROM signing_envelopes").one().n>=500)return invalid("Signing request capacity reached");
   const file=documentRecords(store,identity.actor,fields.roomId,{op:"get",id:fields.fileId});
   if(file.error)return file;
   const at=new Date().toISOString(),expiresAt=new Date(Date.now()+14*86400000).toISOString(),rid=crypto.randomUUID();
   db.exec("INSERT INTO signing_envelopes VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",rid,identity.actor,command.requestId,fingerprint,fields.title,fields.roomId,fields.fileId,file.file.name,file.file.sha256,file.file.size,Number(fields.ordered),fields.message,"pending",at,expiresAt,null);
   for(const [i,r] of fields.recipients.entries())db.exec("INSERT INTO signing_recipients VALUES(?,?,?,?,?,?,?,?,?,?)",rid,i,r.email,r.name,"pending",null,null,null,null,null);
   if(fields.templateFields)db.exec("INSERT INTO signing_template_fields VALUES(?,?)",rid,JSON.stringify(fields.templateFields));
   audit(db,identity,company,rid,"created",{documentSha256:file.file.sha256,documentId:fields.fileId,...(fields.templateFields?{templateFields:fields.templateFields}:{})},at);
   return {request:view(db,identity,accessible(db,identity,rid)),replayed:false};
  });
 }
 if(!uuid(id))return notFound();
 const entry=accessible(db,identity,id);
 if(!entry)return notFound();
 if(op==="get"&&exact(command,["op","id"]))return {request:view(db,identity,entry),consentStatement:consent};
 // These commands are internal RPCs, never dispatched directly from public JSON.
 if(op==="pdf_data"&&exact(command,["op","id"])){
  if(entry.row.state!=="complete")return invalid("All recipients must accept first",409);
  return {envelope:view(db,{...identity,role:"administrator"},entry)};
 }
 if(op==="pdf_get"&&exact(command,["op","id"])){
  const file=pdfReceipt(db,id);
  return file?{file}:invalid("Completed PDF not generated",404);
 }
 if(["pdf_reserve","pdf_commit"].includes(op)&&exact(command,["op","id","digest","size"])){
  if(entry.row.state!=="complete"||!digestOk(command.digest)||!Number.isSafeInteger(command.size)||command.size<1||command.size>DERIVED_MAX)return invalid("Completed PDF receipt invalid",409);
  return store.transactionSync(()=>{
   let prior=db.exec("SELECT * FROM signing_pdf_artifacts WHERE envelope_id=?",id).toArray()[0];
   if(prior&&(prior.digest!==command.digest||prior.size!==command.size))return invalid("Completed PDF differs from its existing reservation",409);
   if(op==="pdf_reserve"){
    if(!prior){db.exec("INSERT INTO signing_pdf_artifacts VALUES(?,?,?,'pending',NULL,NULL)",id,command.digest,command.size);prior={state:"pending"}}
    if(prior.state==="committed"&&!pdfReceipt(db,id))return invalid("Completed PDF receipt inconsistent",503);
    return {committed:prior.state==="committed"};
   }
   if(!prior)return invalid("Completed PDF reservation missing",409);
   if(prior.state==="committed"){const file=pdfReceipt(db,id);return file?{file,replayed:true}:invalid("Completed PDF receipt inconsistent",503)}
   const at=new Date().toISOString();
   const event=audit(db,identity,company,id,"pdf_generated",{documentSha256:entry.row.digest,derivedSha256:prior.digest,derivedSize:prior.size},at);
   db.exec("UPDATE signing_pdf_artifacts SET state='committed',committed_at=?,audit_event=? WHERE envelope_id=?",at,event.eventId,id);
   return {file:pdfReceipt(db,id),replayed:false};
  });
 }
 if(op==="revoke"&&exact(command,["op","id"])){
  if(!manager(identity))return invalid("Forbidden",403);
  return store.transactionSync(()=>{
   const now=accessible(db,identity,id);
   if(now.row.state==="revoked")return {request:view(db,identity,now),replayed:true};
   if(status(now.row)!=="pending")return invalid("Request is no longer pending",409);
   const at=new Date().toISOString();
   db.exec("UPDATE signing_envelopes SET state='revoked',completed_at=? WHERE id=?",at,id);
   audit(db,identity,company,id,"revoked",{documentSha256:now.row.digest,documentId:now.row.file_id},at);
   return {request:view(db,identity,accessible(db,identity,id)),replayed:false};
  });
 }
 const decideKeys=["op","id","decision","name","sha256","consent"];if(Object.hasOwn(command,"fieldValues"))decideKeys.push("fieldValues");
 if(op!=="decide"||!exact(command,decideKeys)||!["accept","decline"].includes(command.decision)||!digestOk(command.sha256)||!str(command.name,160,command.decision==="accept")||command.consent!==(command.decision==="accept"))return invalid("Invalid signing decision");
 return store.transactionSync(()=>{
  const current=accessible(db,identity,id),{row,people,self}=current;
  if(!self)return notFound();
  if(row.digest!==command.sha256)return invalid("Document changed; review the exact digest",409);
  const decision=command.decision==="accept"?"accepted":"declined",name=command.name.trim();
  let values;try{values=normalizeValues(templateFields(db,id),identity,command)}catch(e){return invalid(e.message)}
  if(self.state!=="pending"){
   if(self.state===decision&&self.subject===identity.actor&&self.identity_issuer===identity.issuer&&self.signature_name===name&&JSON.stringify(JSON.parse(self.evidence).fieldValues??{})===JSON.stringify(values))return {request:view(db,identity,current),receipt:JSON.parse(self.evidence),replayed:true};
   return invalid("Decision already recorded",409);
  }
  if(status(row)!=="pending")return invalid("Request is no longer pending",409);
  if(row.ordered&&people.find(r=>r.state==="pending")?.email!==identity.email)return invalid("Waiting for the previous recipient",409);
  const at=new Date().toISOString();
  const evidence=audit(db,identity,company,id,decision,{documentSha256:row.digest,documentId:row.file_id,documentName:row.file_name,documentSize:row.size,signatureName:name,consentStatement:decision==="accepted"?consent:null,recipientPosition:self.position,...(Object.keys(values).length?{fieldValues:values}:{})},at);
  db.exec("UPDATE signing_recipients SET state=?,subject=?,identity_issuer=?,signature_name=?,acted_at=?,evidence=? WHERE envelope_id=? AND email=?",decision,identity.actor,identity.issuer,name,at,JSON.stringify(evidence),id,identity.email);
  if(decision==="declined")db.exec("UPDATE signing_envelopes SET state='declined',completed_at=? WHERE id=?",at,id);
  else if(db.exec("SELECT COUNT(*) AS n FROM signing_recipients WHERE envelope_id=? AND state!='accepted'",id).one().n===0)db.exec("UPDATE signing_envelopes SET state='complete',completed_at=? WHERE id=?",at,id);
  return {request:view(db,identity,accessible(db,identity,id)),receipt:evidence,replayed:false};
 });
}
async function verifiedBytes(bucket,key,expected,max=MAX){
 if(!bucket||expected.size<1||expected.size>max||!digestOk(expected.sha256))return null;
 const obj=await bucket.get(key);
 if(!obj||obj.size!==expected.size||!obj.body)return null;
 const reader=obj.body.getReader(),chunks=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>expected.size){await reader.cancel();return null}chunks.push(value)}
 if(size!==expected.size)return null;
 const out=new Uint8Array(size);let offset=0;for(const part of chunks){out.set(part,offset);offset+=part.byteLength}
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",out)),b=>b.toString(16).padStart(2,"0")).join("");
 return hash===expected.sha256?out:null;
}
const response=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const result=(data,status=200)=>data.error?response({error:data.error},data.status):response(data,status);
export async function serveSigning(req,env,identity,book,path,readBody){
 if(env.MODE!=="live")return response({error:"Workspace not live"},423);
 if(!env.DOCUMENTS)return response({error:"Private document storage is not configured"},503);
 const ledger=command=>book().signing(identity,command);
 const parts=path.match(/^\/api\/captable\/v1\/signing(?:\/([0-9a-f-]{36})(\/(?:document|signed-pdf|pdf-preview))?)?$/);
 if(!parts)return response({error:"Not found"},404);
 const [,id,suffix]=parts;
 const document=suffix==="/document",signedPdf=suffix==="/signed-pdf",preview=suffix==="/pdf-preview";
 const read=async info=>verifiedBytes(env.DOCUMENTS,"captable/v1/"+env.COMPANY_ID+"/rooms/"+info.roomId+"/"+info.fileId,info);
 try{
  if(signedPdf){
   const key="captable/v1/"+env.COMPANY_ID+"/signing/"+id+"/completed.pdf";
   if(req.method==="GET"){
    const receipt=await ledger({op:"pdf_get",id});if(receipt.error)return result(receipt);
    const data=await verifiedBytes(env.DOCUMENTS,key,receipt.file,DERIVED_MAX);
    if(!data)return response({error:"Completed PDF bytes unavailable or integrity mismatch"},503);
    return new Response(data,{headers:{"Cache-Control":"private, no-store","Content-Type":"application/pdf","Content-Disposition":'attachment; filename="completed-'+id+'.pdf"',"X-Content-Type-Options":"nosniff"}});
   }
   if(req.method!=="POST"||req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return response({error:"Forbidden"},403);
   const command=await readBody(req);if(!exact(command,["op"])||command.op!=="generate")return response({error:"Invalid generation command"},422);
   const found=await ledger({op:"pdf_data",id});if(found.error)return result(found);
   const existing=await ledger({op:"pdf_get",id});
   if(!existing.error){
    if(!await verifiedBytes(env.DOCUMENTS,key,existing.file,DERIVED_MAX))return response({error:"Completed PDF bytes unavailable or integrity mismatch"},503);
    return result(existing);
   }
   const source=await read(found.envelope.document);if(!source)return response({error:"Original document bytes unavailable or integrity mismatch"},503);
   let pdf;try{pdf=await renderCompletedPdf(source,found.envelope)}catch(e){return response({error:String(e.message||"PDF generation failed").slice(0,200)},422)}
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",pdf)),b=>b.toString(16).padStart(2,"0")).join("");
   const reservation=await ledger({op:"pdf_reserve",id,digest,size:pdf.length});if(reservation.error)return result(reservation);
   if(!reservation.committed)await env.DOCUMENTS.put(key,pdf,{onlyIf:new Headers({"If-None-Match":"*"}),httpMetadata:{contentType:"application/pdf"},customMetadata:{sha256:digest}});
   if(!await verifiedBytes(env.DOCUMENTS,key,{sha256:digest,size:pdf.length},DERIVED_MAX))return response({error:"Completed PDF integrity mismatch; retry exact request"},503);
   return result(await ledger({op:"pdf_commit",id,digest,size:pdf.length}),201);
  }
  if(req.method==="GET"){
   if(!id)return result(await ledger({op:"list"}));
   const found=await ledger({op:"get",id});
   if(found.error||(!document&&!preview))return result(found);
   const info=found.request.document,data=await read(info);
   if(!data)return response({error:"Document bytes unavailable or integrity mismatch"},503);
   if(preview){
    try{await inspectPdf(data,found.request.fields||[])}catch(e){return response({error:String(e.message||"PDF preview unsupported").slice(0,200)},422)}
    return new Response(data,{headers:{"Cache-Control":"private, no-store","Content-Type":"application/pdf","X-Content-Type-Options":"nosniff"}});
   }
   return new Response(data,{headers:{"Cache-Control":"private, no-store","Content-Type":"application/octet-stream","Content-Disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(info.name),"X-Content-Type-Options":"nosniff"}});
  }
  if(req.method!=="POST"||document||id)return response({error:"Method not allowed"},405);
  if(req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return response({error:"Forbidden"},403);
  const c=await readBody(req);
  if(c?.op==="create"){
   if(!manager(identity))return response({error:"Forbidden"},403);
   const fields=createFields(c);
   if(!fields)return response({error:"Invalid signing request"},422);
   const receipt=await book().documentRecords(identity.actor,fields.roomId,{op:"get",id:fields.fileId});
   if(receipt.error)return result(receipt);
   const bytes=await read({roomId:fields.roomId,fileId:fields.fileId,...receipt.file});if(!bytes)return response({error:"Document bytes unavailable or integrity mismatch"},503);
   if(fields.templateFields||String.fromCharCode(...bytes.slice(0,5))==="%PDF-")try{await inspectPdf(bytes,fields.templateFields||[])}catch(e){return response({error:String(e.message||"PDF template invalid").slice(0,200)},422)}
   return result(await ledger(c),201);
  }
  if(c?.op==="decide"&&c.decision==="accept"){
   const found=await ledger({op:"get",id:c.id});
   if(found.error)return result(found);
   // An exact terminal replay returns the immutable receipt even if R2
   // subsequently becomes unavailable; it does not record another acceptance.
   if(found.request.mine?.state!=="accepted"&&!await read(found.request.document))return response({error:"Document bytes unavailable or integrity mismatch"},503);
  }
  if(!["decide","revoke"].includes(c?.op))return response({error:"Unknown signing command"},422);
  return result(await ledger(c));
 }catch(e){return e instanceof Response?e:response({error:"Signing operation unavailable; retry the same request"},503)}
}

// Private document index derived from committed, audit-linked DO receipts,
// not a bucket listing. Bounded list; detail is an exact indexed lookup.
export function documentIndexRecords(store,command){
 const db=store.sql;
 const tables=db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('room_documents','workspace_records','workspace_audit')").toArray();
 if(!tables.some(r=>r.name==="workspace_records"))return command.fileId||command.roomId?invalid("Document or room not found",404):{files:[],rooms:[],truncated:false};
 const roomRows=command.roomId?db.exec("SELECT id,fields FROM workspace_records WHERE kind='data-rooms' AND status!='archived' AND id=?",command.roomId).toArray():db.exec("SELECT id,fields FROM workspace_records WHERE kind='data-rooms' AND status!='archived' ORDER BY updated_at DESC,id LIMIT 1001").toArray();
 if(command.roomId&&!roomRows.length)return invalid("Room not found",404);
 if(!tables.some(r=>r.name==="room_documents")||!tables.some(r=>r.name==="workspace_audit"))return command.fileId?invalid("Document not found",404):{files:[],rooms:roomRows.slice(0,1000).map(r=>({id:r.id,...JSON.parse(r.fields)})),truncated:roomRows.length>1000};
 const join="SELECT d.id,d.room,d.name,d.size,d.digest,d.committed_at,r.fields FROM room_documents d JOIN workspace_audit a ON a.event=d.audit_event AND a.record_id=d.id AND a.actor=d.actor AND a.kind='data-rooms' AND a.action='file_uploaded' AND a.revision=1 JOIN workspace_records r ON r.id=d.room AND r.kind='data-rooms' AND r.status!='archived' WHERE d.state='committed'";
 const rows=command.fileId?db.exec(join+" AND d.id=?",command.fileId).toArray():command.roomId?db.exec(join+" AND d.room=? ORDER BY d.committed_at DESC,d.id LIMIT 1001",command.roomId).toArray():db.exec(join+" ORDER BY d.committed_at DESC,d.id LIMIT 1001").toArray();
 if(command.fileId&&!rows.length)return invalid("Document not found",404);
 const files=rows.slice(0,1000).map(r=>({id:r.id,roomId:r.room,name:r.name,size:r.size,sha256:r.digest,uploadedAt:r.committed_at,roomName:JSON.parse(r.fields).name}));
 return {files,rooms:roomRows.slice(0,1000).map(r=>({id:r.id,...JSON.parse(r.fields)})),truncated:rows.length>1000||roomRows.length>1000};
}
export async function serveDocumentIndex(req,env,identity,book,path){
 if(env.MODE!=="live")return response({error:"Workspace not live"},423);
 if(!["owner","administrator","editor","viewer"].includes(identity.role))return response({error:"Forbidden"},403);
 if(req.method!=="GET")return response({error:"Method not allowed"},405);
 const parts=path.match(/^\/api\/captable\/v1\/document-index(?:\/(rooms\/)?([0-9a-f-]{36})(\/pdf-preview)?)?$/);
 if(!parts)return response({error:"Not found"},404);
 const [,isRoom,id,preview]=parts;
 if(isRoom&&preview)return response({error:"Not found"},404);
 try{
  const found=await book().documentIndex(id?(isRoom?{roomId:id}:{fileId:id}):{});
  if(found.error||!preview)return result(found);
  const file=found.files[0],key="captable/v1/"+env.COMPANY_ID+"/rooms/"+file.roomId+"/"+file.id;
  const data=await verifiedBytes(env.DOCUMENTS,key,file);
  if(!data)return response({error:"Document bytes unavailable or integrity mismatch"},503);
  try{await inspectPdf(data)}catch(e){return response({error:String(e.message||"PDF preview unsupported").slice(0,200)},422)}
  return new Response(data,{headers:{"Cache-Control":"private, no-store","Content-Type":"application/pdf","X-Content-Type-Options":"nosniff"}});
 }catch{return response({error:"Document index unavailable"},503)}
}
