// Private settings are scoped by the already-authorized company book and
// verified subject. They never mutate COMPANY_ID, incorporated jurisdiction,
// ledger reporting currency, Access login email, or the company directory.
import countries from "../../src/lib/countries";
import { getCompanyTypes } from "../../src/lib/company-types";
import { getStates, hasStateList } from "../../src/lib/states";

const countryCodes=new Set(countries.map(c=>c.code));
const specs={
 company:{displayName:160,website:512,contactEmail:254,streetAddress:256,city:128,state:128,zipcode:32,country:2,incorporationDate:10,incorporationState:128,incorporationType:120},
 profile:{fullName:160,workEmail:254,jobTitle:160,timezone:80},
};
const idOK=id=>typeof id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
const actorOK=id=>typeof id==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
const hexOK=s=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
const revisionOK=n=>Number.isSafeInteger(n)&&n>=0&&n<Number.MAX_SAFE_INTEGER;
const err=(status,error)=>({status,error});
const plain=o=>o!==null&&typeof o==="object"&&!Array.isArray(o);
const MAX_IMAGE=1024*1024;
const imageTypes=new Set(["image/png","image/jpeg"]);
const emailOK=s=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const dateOK=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function validRegion(country,region){const choices=getStates(country);return !region||!hasStateList(country)||choices.some(c=>c.abbreviation===region);}
function normalized(kind,fields,env){
 if(!plain(fields)||Object.keys(fields).some(k=>!Object.hasOwn(specs[kind],k)))return err(422,"Unknown settings field");
 const value={};
 for(const [key,limit] of Object.entries(specs[kind])){
  if(typeof fields[key]!=="string"||fields[key].length>limit||/[\u0000-\u001f\u007f]/.test(fields[key]))return err(422,"Check "+key);
  value[key]=fields[key].trim();
 }
 if(kind==="company"){
  if(!value.displayName)return err(422,"Display name is required");
  if(value.contactEmail&&!emailOK(value.contactEmail))return err(422,"Check contact email");
  if(value.website){try{const u=new URL(value.website);if(!["http:","https:"].includes(u.protocol)||u.username||u.password)return err(422,"Use an HTTP or HTTPS website");value.website=u.href;}catch{return err(422,"Check website URL");}}
  if(!countryCodes.has(value.country))return err(422,"Choose a valid address country");
  if(!validRegion(value.country,value.state)||!validRegion(env.COUNTRY,value.incorporationState))return err(422,"Choose a valid state or region");
  if(value.incorporationType&&!getCompanyTypes(env.COUNTRY).some(c=>c.value===value.incorporationType))return err(422,"Choose an incorporation type for this jurisdiction");
  if(value.incorporationDate&&(!dateOK(value.incorporationDate)||value.incorporationDate>new Date().toISOString().slice(0,10)))return err(422,"Check incorporation date");
 }else{
  if(!value.fullName)return err(422,"Full name is required");
  if(value.workEmail&&!emailOK(value.workEmail))return err(422,"Check work email");
  if(value.timezone){try{new Intl.DateTimeFormat("en",{timeZone:value.timezone});}catch{return err(422,"Choose a valid IANA timezone");}}
 }
 return {value};
}
function ensure(db){
 db.exec("CREATE TABLE IF NOT EXISTS profile_settings(scope TEXT PRIMARY KEY,revision INTEGER NOT NULL,fields TEXT NOT NULL,image TEXT,updated_at TEXT,actor TEXT)");
 db.exec("CREATE TABLE IF NOT EXISTS profile_settings_requests(scope TEXT NOT NULL,actor TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,receipt TEXT NOT NULL,PRIMARY KEY(scope,actor,request_id))");
 db.exec("CREATE TABLE IF NOT EXISTS workspace_audit(event TEXT PRIMARY KEY,record_id TEXT NOT NULL,kind TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,revision INTEGER NOT NULL,happened_at TEXT NOT NULL)");
}
function defaults(db,env,actor,kind){
 const fields=Object.fromEntries(Object.keys(specs[kind]).map(k=>[k,""]));
 if(kind==="company"){fields.displayName=env.COMPANY_NAME||"";fields.country=env.COUNTRY||"";fields.incorporationType=getCompanyTypes(env.COUNTRY).some(c=>c.value===env.COMPANY_TYPE)?env.COMPANY_TYPE:"";}
 else{
  // Preserve personal preferences saved by the previous generic form without
  // touching its old schema. After first explicit save the typed settings win.
  if(db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace_records'").toArray().length){
   const prev=db.exec("SELECT fields FROM workspace_records WHERE actor=? AND kind='profile' AND status!='archived' ORDER BY updated_at DESC,id DESC LIMIT 1",actor).toArray()[0];
   if(prev){const old=JSON.parse(prev.fields);fields.fullName=typeof old.displayName==="string"?old.displayName.slice(0,160):"";fields.timezone=typeof old.timezone==="string"?old.timezone.slice(0,80):"";}
  }
 }
 return fields;
}
export function profileSettings(store,env,actor,kind,command){
 if(env.MODE!=="live")return err(423,"Workspace not live");
 if(!actorOK(actor)||!Object.hasOwn(specs,kind))return err(403,"Forbidden");
 const scope=kind==="company"?"company":"member:"+actor,db=store.sql;ensure(db);
 const load=()=>db.exec("SELECT * FROM profile_settings WHERE scope=?",scope).toArray()[0];
 const get=()=>{
  const row=load();
  return {companyId:env.COMPANY_ID,kind,revision:row?.revision??0,fields:row?JSON.parse(row.fields):defaults(db,env,actor,kind),image:row?.image?JSON.parse(row.image):null,updatedAt:row?.updated_at??null};
 };
 if(!command)return get();
 const {op,requestId,expectedRevision}=command;
 const operation=op==="image-prepare"?"image":op;
 if(!plain(command)||!idOK(requestId)||!revisionOK(expectedRevision))return err(422,"Invalid settings request");
 let next, fingerprint;
 if(op==="save"){
  if(Object.keys(command).length!==4||!Object.hasOwn(command,"fields"))return err(422,"Invalid settings request fields");
  const validated=normalized(kind,command.fields,env);if(validated.error)return validated;
  next=validated.value;fingerprint=JSON.stringify({op,expectedRevision,fields:next});
 }else if(operation==="image"){
  const {image}=command;
  if(Object.keys(command).length!==4||!plain(image)||Object.keys(image).length!==3||!hexOK(image.sha256)||!imageTypes.has(image.type)||!Number.isInteger(image.size)||image.size<1||image.size>MAX_IMAGE)return err(422,"Invalid image receipt");
  next={sha256:image.sha256,type:image.type,size:image.size};fingerprint=JSON.stringify({op:operation,expectedRevision,image:next});
 }else if(op==="clear-image"){
  if(Object.keys(command).length!==3)return err(422,"Invalid image request fields");
  fingerprint=JSON.stringify({op,expectedRevision});
 }else return err(422,"Unknown settings action");
 return store.transactionSync(()=>{
  const replay=db.exec("SELECT fingerprint,receipt FROM profile_settings_requests WHERE scope=? AND actor=? AND request_id=?",scope,actor,requestId).toArray()[0];
  if(replay)return replay.fingerprint===fingerprint?(op==="image-prepare"?{ready:true,replay:true}:JSON.parse(replay.receipt)):err(409,"Request ID has another settings payload");
  const prior=get();
  if(prior.revision!==expectedRevision)return err(409,"Settings changed; reload before saving");
  if(op==="image-prepare")return {ready:true,replay:false};
  const fields=op==="save"?next:prior.fields,image=op==="image"?next:op==="clear-image"?null:prior.image;
  const revision=prior.revision+1,now=new Date().toISOString(),event=crypto.randomUUID();
  db.exec("INSERT INTO profile_settings VALUES(?,?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,fields=excluded.fields,image=excluded.image,updated_at=excluded.updated_at,actor=excluded.actor",scope,revision,JSON.stringify(fields),image?JSON.stringify(image):null,now,actor);
  // Shared audits disclose company updates; personal profile records and
  // their audit metadata remain actor-scoped in the existing audit contract.
  db.exec("INSERT INTO workspace_audit VALUES(?,?,?,?,?,?,?)",event,scope,kind==="company"?"company-settings":"profile",actor,op,revision,now);
  const receipt={companyId:env.COMPANY_ID,kind,revision,fields,image,updatedAt:now,auditEvent:event};
  db.exec("INSERT INTO profile_settings_requests VALUES(?,?,?,?,?)",scope,actor,requestId,fingerprint,JSON.stringify(receipt));
  return receipt;
 });
}
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
function dimensionsOK(w,h){return w>0&&h>0&&w<=2048&&h<=2048;}
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
function crc32(bytes,start,end){let c=0xffffffff;for(let i=start;i<end;i++)c=crcTable[(c^bytes[i])&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function checkedImage(bytes){
 const size=bytes.length,d=view(bytes);
 // PNG chunks must be bounded, begin with IHDR and terminate at IEND;
 // this refuses SVG, HTML, unchecked MIME, trailing bytes and huge dimensions.
 if(size>=45&&d.getUint32(0)===0x89504e47&&d.getUint32(4)===0x0d0a1a0a){
  let p=8,first=true,body=false,end=false;
  while(p+12<=size){const n=d.getUint32(p),tag=d.getUint32(p+4);if(n>size-p-12||crc32(bytes,p+4,p+8+n)!==d.getUint32(p+8+n))return null;
   if(first){if(tag!==0x49484452||n!==13||!dimensionsOK(d.getUint32(p+8),d.getUint32(p+12)))return null;first=false;}
   else if(tag===0x49484452)return null;
   if(tag===0x49444154)body=true;
   p+=n+12;if(tag===0x49454e44){end=n===0&&p===size;break;}
  }
  return body&&end?"image/png":null;
 }
 // JPEG: strict SOI/EOI, scan marker bounds and supported frame dimensions
 // before entropy data. Serve only image/jpeg + nosniff; no active formats.
 if(size>=12&&bytes[0]===255&&bytes[1]===216&&bytes[size-2]===255&&bytes[size-1]===217){
  let p=2,frame=false;
  while(p+4<size){if(bytes[p++]!==255)return null;while(bytes[p]===255)p++;const marker=bytes[p++];if(marker===217)return null;if(marker===0||marker===216||marker===1||marker>=208&&marker<=215)return null;
   if(p+2>size)return null;const n=d.getUint16(p);if(n<2||p+n>size)return null;
   if([192,193,194].includes(marker)){if(frame||n<8||!dimensionsOK(d.getUint16(p+5),d.getUint16(p+3)))return null;frame=true;}
   if(marker===218)return frame&&p+n<size-2?"image/jpeg":null;
   p+=n;
  }
 }
 return null;
}
async function readBytes(req){
 const reader=req.body?.getReader();if(!reader)return null;
 const chunks=[];let n=0;
 for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>MAX_IMAGE){await reader.cancel();throw Error("oversized image")}chunks.push(value)}
 const data=new Uint8Array(n);let i=0;for(const c of chunks){data.set(c,i);i+=c.length;}return data;
}
const response=(result,status=result?.status||200)=>Response.json(result,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
export async function serveProfileSettings(req,env,actor,email,book,kind,image,readBody){
 if(env.MODE!=="live")return response(err(423,"Workspace not live"));
 const canWrite=kind==="profile"||["owner","administrator"].includes(env.MEMBER_ROLE||"administrator");
 const current=await book().profile(actor,kind,null);if(current.error)return response(current);
 const metadata=result=>({...result,canWrite,imageSupported:Boolean(env.DOCUMENTS),identity:{name:env.COMPANY_NAME,country:env.COUNTRY,currency:env.CURRENCY,loginEmail:email}});
 if(!image){
  if(req.method==="GET")return response(metadata(current));
  if(req.method!=="POST")return response(err(405,"Method not allowed"));
  if(!canWrite||req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return response(err(403,"Forbidden"));
  let command;try{command=await readBody(req)}catch{return response(err(400,"Invalid settings body"))}
  if(!["save","clear-image"].includes(command?.op))return response(err(422,"Invalid settings action"));
  const saved=await book().profile(actor,kind,command);
  return response(saved.error?saved:metadata(saved));
 }
 if(!env.DOCUMENTS)return response(err(503,"Private image storage is not configured"));
 const prefix="captable/v1/"+env.COMPANY_ID+"/settings/"+kind+"/"+(kind==="profile"?actor+"/":"");
 async function verifiedObject(info){
  if(!info)return null;
  const obj=await env.DOCUMENTS.get(prefix+info.sha256);
  if(!obj||obj.size!==info.size)return null;
  const bytes=new Uint8Array(await obj.arrayBuffer());
  return await hash(bytes)===info.sha256&&checkedImage(bytes)===info.type?bytes:null;
 }
 if(req.method==="GET"){
  if(!current.image)return response(err(404,"Image not found"));
  const bytes=await verifiedObject(current.image);if(!bytes)return response(err(503,"Image integrity check failed"));
  return new Response(bytes,{headers:{"Content-Type":current.image.type,"Content-Length":String(bytes.length),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox","Cross-Origin-Resource-Policy":"same-origin"}});
 }
 if(req.method!=="POST")return response(err(405,"Method not allowed"));
 if(!canWrite||req.headers.get("origin")!==new URL(req.url).origin)return response(err(403,"Forbidden"));
 const requestId=req.headers.get("x-request-id"),rawRevision=req.headers.get("x-expected-revision"),expectedRevision=Number(rawRevision);
 if(!idOK(requestId)||!rawRevision||!/^\d+$/.test(rawRevision)||!revisionOK(expectedRevision))return response(err(422,"Invalid image request"));
 let data;try{data=await readBytes(req)}catch{return response(err(413,"Image exceeds 1 MiB"))}
 const type=data&&checkedImage(data);if(!type||type!==req.headers.get("content-type"))return response(err(422,"Upload a structurally valid PNG or JPEG up to 2048×2048"));
 const info={sha256:await hash(data),type,size:data.length},key=prefix+info.sha256;
 const readiness=await book().profile(actor,kind,{op:"image-prepare",requestId,expectedRevision,image:info});
 if(readiness.error)return response(readiness);
 if(!readiness.replay)await env.DOCUMENTS.put(key,data,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:type}});
 if(!await verifiedObject(info))return response(err(503,"Image integrity check failed"));
 const result=await book().profile(actor,kind,{op:"image",requestId,expectedRevision,image:info});
 return response(result.error?result:metadata(result));
}
