// Private R2 data-room objects. Room authority is checked through the
// company-scoped DO before a caller can list, read or append an object.
const MAX=5*1024*1024;
function fail(status,error){return Response.json({error},{status,headers:{"Cache-Control":"private, no-store"}})}
const json=(value,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
async function bytes(req){
 const reader=req.body?.getReader();if(!reader)return null;
 const parts=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();throw Error("File exceeds 5 MiB")}parts.push(value)}
 const out=new Uint8Array(size);let pos=0;for(const p of parts){out.set(p,pos);pos+=p.byteLength}return out;
}
export async function serveDocuments(req,env,actor,book,match){
 if(env.MODE!=="live")return fail(423,"Workspace not live");
 if(!env.DOCUMENTS)return fail(503,"Private document storage is not configured");
 const [,room,file]=match;
 const listing=await book().workspace(actor,"data-rooms",null);
 if(!listing.records?.some(r=>r.id===room))return fail(404,"Data room not found");
 const prefix="captable/v1/"+env.COMPANY_ID+"/rooms/"+room+"/";
 if(req.method==="GET"){
  if(file){
   const obj=await env.DOCUMENTS.get(prefix+file);
   if(!obj)return fail(404,"File not found");
   const name=obj.customMetadata?.name||"document";
   return new Response(obj.body,{headers:{"Cache-Control":"private, no-store","Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename*=UTF-8\'\''+encodeURIComponent(name),"X-Content-Type-Options":"nosniff"}});
  }
  const list=await env.DOCUMENTS.list({prefix,include:["customMetadata"],limit:1000});
  return json({files:list.objects.map(o=>({id:o.key.slice(prefix.length),size:o.size,name:o.customMetadata?.name||"document",sha256:o.customMetadata?.sha256,uploadedAt:o.uploaded.toISOString()})),truncated:list.truncated});
 }
 if(req.method!=="POST"||file)return fail(405,"Method not allowed");
 if(req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")!=="application/octet-stream")return fail(403,"Forbidden");
 let name, data;
 try{name=decodeURIComponent(req.headers.get("x-file-name")||"");if(!name||name.length>200||/[\\/\u0000-\u001f\u007f]/.test(name))return fail(422,"Invalid file name");data=await bytes(req)}catch(e){return fail(413,"Invalid or oversized file")}
 if(!data?.length)return fail(422,"Empty file");
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
 const id=crypto.randomUUID();
 await env.DOCUMENTS.put(prefix+id,data,{httpMetadata:{contentType:"application/octet-stream"},customMetadata:{name,sha256:digest,actor}});
 try{
  const head=await env.DOCUMENTS.head(prefix+id);
  if(head?.size!==data.length||head.customMetadata?.sha256!==digest) throw Error("Readback mismatch");
  await book().fileAudit(actor,room,id);
 }catch(e){await env.DOCUMENTS.delete(prefix+id);return fail(503,"Document receipt unavailable")}
 return json({id,name,size:data.length,sha256:digest},201);
}
