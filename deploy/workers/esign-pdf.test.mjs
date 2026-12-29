import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import {generateKeyPair,SignJWT,exportJWK} from "jose";
import {PDFDocument,PDFName,degrees} from "pdf-lib";
import {renderCompletedPdf} from "./esign-pdf.mjs";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
const issuer="https://fixture.cloudflareaccess.com",origin="https://cap.example.org";
const {privateKey,publicKey}=await generateKeyPair("RS256"),key={...(await exportJWK(publicKey)),kid:"pdf-esign"};
const issue=(email,sub)=>new SignJWT({email}).setProtectedHeader({alg:"RS256",kid:key.kid}).setIssuer(issuer).setAudience("cap").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
const owner=await issue("owner@example.org","owner-1"),alice=await issue("alice@example.org","alice-1"),bob=await issue("bob@example.org","bob-1");
const persist=await mkdtemp(join(tmpdir(),"pdf-esign-"));
const options=()=>({modules:[{type:"ESModule",path:"build/worker.mjs"},{type:"CompiledWasm",path:"build/captable_edge_bg.wasm"}],compatibilityDate:"2026-08-01",bindings:{COMPANY_ID:"pdf-tenant",COMPANY_NAME:"PDF fixture",MODE:"live",CAPTABLE_HOST:"cap.example.org",CAPTABLE_ADMINS:"owner@example.org,alice@example.org,bob@example.org",ACCESS_AUD:"cap",ACCESS_ISSUER:issuer},durableObjects:{BOOKS:{className:"CompanyBook",useSQLite:true}},durableObjectsPersist:join(persist,"do"),r2Buckets:["DOCUMENTS"],r2Persist:join(persist,"r2"),outboundService:()=>Response.json({keys:[key]})});
let mf=new Miniflare(options());test.after(async()=>{await mf.dispose();await rm(persist,{recursive:true,force:true})});
const send=(path,data,token=owner)=>mf.dispatchFetch(origin+"/api/captable/v1/"+path,{method:data?"POST":"GET",headers:{"cf-access-jwt-assertion":token,origin,"content-type":"application/json"},body:data?JSON.stringify(data):undefined});
const read=async(res,status=200)=>{assert.equal(res.status,status,await res.clone().text());return res.json()};
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
async function fixture(rotate=false,active=false){
 const pdf=await PDFDocument.create(),page=pdf.addPage([500,700]);page.drawText("Original agreement",{x:30,y:650,size:18});if(rotate)page.setRotation(degrees(90));if(active)pdf.catalog.set(PDFName.of("OpenAction"),PDFName.of("JavaScript"));return pdf.save();
}
async function upload(room,bytes,name="agreement.pdf"){
 return read(await mf.dispatchFetch(origin+"/api/captable/v1/workspace/data-rooms/"+room+"/files",{method:"POST",headers:{"cf-access-jwt-assertion":owner,origin,"content-type":"application/octet-stream","x-file-name":name,"x-request-id":crypto.randomUUID()},body:bytes}),201);
}
let room,file,original,r,sig,check,text;
const field=(opts)=>({id:crypto.randomUUID(),page:1,x:.1,y:.2,width:.5,height:.08,type:"signature",recipientEmail:"alice@example.org",label:"Sign",required:true,options:[],...opts});
const create=(fields,overrides={})=>({op:"create",requestId:crypto.randomUUID(),title:"PDF review",roomId:room,fileId:file.id,recipients:[{email:"alice@example.org",name:"Alice"},{email:"bob@example.org",name:"Bob"}],ordered:true,message:"Review",templateFields:fields,...overrides});
const accept=(id,name,fieldValues)=>({op:"decide",id,decision:"accept",name,sha256:file.sha256,consent:true,fieldValues});
test("validated PDF fields, required values, scoped roles and exact terminal evidence",async()=>{
 room=(await read(await send("workspace/data-rooms",{op:"create",fields:{name:"PDF fixture"}}))).record.id;
 original=await fixture();file=await upload(room,original);
 sig=field({});check=field({type:"checkbox",label:"Confirm",y:.35});text=field({type:"text",recipientEmail:"bob@example.org",label:"Reference",y:.5});
 await read(await send("signing",create([sig,{...check,y:.2}])),422);
 await read(await send("signing",create([{...sig,page:2}])),422);
 await read(await send("signing",create([{...sig,recipientEmail:"foreign@example.org"}])),422);
 await read(await send("signing",create([{...sig,x:.7,width:.5}])),422);
 const rotated=await upload(room,await fixture(true),"rotated.pdf");await read(await send("signing",create([sig],{fileId:rotated.id})),422);
 const active=await upload(room,await fixture(false,true),"active.pdf");await read(await send("signing",create([sig],{fileId:active.id})),422);
 await read(await send("document-index/"+active.id+"/pdf-preview"),422);
 const bomb=await PDFDocument.create();bomb.addPage();bomb.context.register(bomb.context.flateStream(new Uint8Array(17*1024*1024),{Type:"ObjStm",N:1,First:0}));
 const packed=await upload(room,await bomb.save({useObjectStreams:false}),"structural-expansion.pdf");
 const refused=await read(await send("document-index/"+packed.id+"/pdf-preview"),422);assert.match(refused.error,/decoded byte limit/);
 const preview=await send("document-index/"+file.id+"/pdf-preview");assert.equal(preview.status,200);assert.equal(await sha(new Uint8Array(await preview.arrayBuffer())),file.sha256);
 const c=create([sig,check,text]);r=(await read(await send("signing",c),201)).request;assert.equal(r.fields.length,3);
 await read(await send("signing/"+r.id+"/signed-pdf",{op:"generate"}),409);
 await read(await send("signing",accept(r.id,"Alice",{}),alice),422);
 await read(await send("signing",accept(r.id,"Alice",{[check.id]:false}),alice),422);
 await read(await send("signing",accept(r.id,"Alice",{[check.id]:true,[text.id]:"Forged"}),alice),422);
 const a=await read(await send("signing",accept(r.id,"Alice",{[check.id]:true}),alice));assert.equal(a.receipt.fieldValues[sig.id],"Alice");assert.equal(a.receipt.fieldValues[check.id],true);
 await read(await send("signing",accept(r.id,"Alice",{[check.id]:false}),alice),422);
 await read(await send("signing",accept(r.id,"Bob",{}),bob),422);
 const b=await read(await send("signing",accept(r.id,"Bob",{[text.id]:"Reference ABC"}),bob));assert.equal(b.request.state,"complete");assert.equal(b.receipt.fieldValues[text.id],"Reference ABC");
 // Internal evidence data cannot be fetched through the public command route.
 await read(await send("signing",{op:"pdf_data",id:r.id},alice),422);
});
test("deterministic derivative, interrupted reservation, verified download, tamper and restart",async()=>{
 const ns=await mf.getDurableObjectNamespace("BOOKS"),stub=ns.get(ns.idFromName("captable:v1:pdf-tenant")),identity={actor:"owner-1",email:"owner@example.org",issuer,role:"administrator"};
 const full=await stub.signing(identity,{op:"pdf_data",id:r.id});assert.equal(full.envelope.state,"complete");
 const first=await renderCompletedPdf(original,full.envelope),second=await renderCompletedPdf(original,full.envelope);assert.equal(await sha(first),await sha(second));
 const digest=await sha(first),keyPath="captable/v1/pdf-tenant/signing/"+r.id+"/completed.pdf",bucket=await mf.getR2Bucket("DOCUMENTS");
 assert.equal((await stub.signing(identity,{op:"pdf_reserve",id:r.id,digest,size:first.length})).committed,false);
 await bucket.put(keyPath,first); // emulate interruption after object PUT
 await read(await send("signing/"+r.id+"/signed-pdf"),404);
 const completed=await read(await send("signing/"+r.id+"/signed-pdf",{op:"generate"}),201);assert.equal(completed.file.sha256,digest);
 const downloaded=await send("signing/"+r.id+"/signed-pdf",null,alice);assert.equal(downloaded.status,200);const bytes=new Uint8Array(await downloaded.arrayBuffer());assert.equal(await sha(bytes),digest);
 const pdf=await PDFDocument.load(bytes);assert.ok(pdf.getPageCount()>=2);
 const orig=await send("signing/"+r.id+"/document",null,alice);assert.equal(await sha(new Uint8Array(await orig.arrayBuffer())),file.sha256);
 assert.equal((await read(await send("signing/"+r.id+"/signed-pdf",{op:"generate"}))).file.sha256,digest);
 const audit=await read(await send("workspace/audits"));assert.equal(audit.events.filter(e=>e.record_id===r.id&&e.action==="signing_pdf_generated").length,1);
 await mf.dispose();mf=new Miniflare(options());
 const again=await send("signing/"+r.id+"/signed-pdf");assert.equal(await sha(new Uint8Array(await again.arrayBuffer())),digest);
 const store=await mf.getR2Bucket("DOCUMENTS");const changed=bytes.slice();changed[100]^=1;
 await store.put(keyPath,changed);
 await read(await send("signing/"+r.id+"/signed-pdf"),503);
 await read(await send("signing/"+r.id+"/signed-pdf",{op:"generate"}),503);
 assert.equal(await sha(new Uint8Array(await (await store.get(keyPath)).arrayBuffer())),await sha(changed));
});
