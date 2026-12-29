// Private room file operations. A committed SQLite receipt, not R2 metadata,
// determines visibility. Raw downloaded bytes must match the receipt.
import {uuid} from "./companies.mjs";
const MAX=5*1024*1024;
function fail(status,error){return Response.json({error},{status,headers:{"Cache-Control":"private, no-store"}})}
const json=(value,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
async function bytes(req){
 const reader=req.body?.getReader();if(!reader)return null;
 const parts=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();throw Error("File exceeds 5 MiB")}parts.push(value)}
 const out=new Uint8Array(size);let pos=0;for(const p of parts){out.set(p,pos);pos+=p.byteLength}return out;
}
const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
async function readVerified(bucket,key,receipt){
 const obj=await bucket.get(key);
 if(!obj||obj.size!==receipt.size||receipt.size>MAX||!obj.body)return null;
 // Bounded by both the advertised and committed size. Never stream data to a
 // caller before checking the exact bytes.
 const data=await bytes({body:obj.body});
 if(!data||data.byteLength!==receipt.size||await hash(data)!==receipt.sha256)return null;
 return data;
}
export async function serveDocuments(req,env,actor,book,match){
 if(env.MODE!=="live")return fail(423,"Workspace not live");
 if(!env.DOCUMENTS)return fail(503,"Private document storage is not configured");
 const [,room,file]=match;
 const prefix="captable/v1/"+env.COMPANY_ID+"/rooms/"+room+"/";
 const ledger=command=>book().documentRecords(actor,room,command);
 if(req.method==="GET"){
  const result=await ledger(file?{op:"get",id:file}:{op:"list"});
  if(result.error)return fail(result.status,result.error);
  if(!file)return json(result);
  const data=await readVerified(env.DOCUMENTS,prefix+file,result.file);
  if(!data)return fail(503,"Committed file bytes unavailable or integrity mismatch");
  return new Response(data,{headers:{"Cache-Control":"private, no-store","Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename*=UTF-8\'\''+encodeURIComponent(result.file.name),"X-Content-Type-Options":"nosniff"}});
 }
 if(req.method!=="POST"||file)return fail(405,"Method not allowed");
 if(req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")!=="application/octet-stream")return fail(403,"Forbidden");
 const requestId=req.headers.get("x-request-id");
 if(!uuid(requestId))return fail(422,"Stable upload request ID required");
 let name,data;
 try{name=decodeURIComponent(req.headers.get("x-file-name")||"");if(!name||name.length>200||/[\\/\u0000-\u001f\u007f]/.test(name))return fail(422,"Invalid file name");data=await bytes(req)}catch{return fail(413,"Invalid or oversized file")}
 if(!data?.length)return fail(422,"Empty file");
 const digest=await hash(data),details={requestId,name,digest,size:data.length};
 const reserved=await ledger({op:"reserve",...details});
 if(reserved.error)return fail(reserved.status,reserved.error);
 const id=reserved.file.id,key=prefix+id;
 try{
  // If an earlier request already wrote bytes, conditional PUT returns null.
  // Never overwrite a mismatched object or delete potentially committed bytes.
  // A committed receipt must not recreate a missing object silently.
  if(!reserved.committed)await env.DOCUMENTS.put(key,data,{onlyIf:new Headers({"If-None-Match":"*"}),httpMetadata:{contentType:"application/octet-stream"},customMetadata:{name,sha256:digest,actor}});
  if(!await readVerified(env.DOCUMENTS,key,reserved.file))return fail(503,"File bytes unavailable or integrity mismatch; retry the original request");
  const result=await ledger({op:"commit",id,...details});
  if(result.error)return fail(result.status,result.error);
  return json(result.file,201);
 }catch{return fail(503,"Document receipt interrupted; retry the same file and request")}
}
