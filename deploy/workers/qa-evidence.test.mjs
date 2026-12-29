import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare} from "miniflare";
import {generateKeyPair,SignJWT,exportJWK} from "jose";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const issuer="https://qa-fixture.cloudflareaccess.com",host="qa.example.org",origin="https://"+host;
const {privateKey,publicKey}=await generateKeyPair("RS256"),jwk={...(await exportJWK(publicKey)),kid:"qa-key"};
const sign=(email,sub,aud="qa")=>new SignJWT({email}).setProtectedHeader({alg:"RS256",kid:"qa-key"}).setIssuer(issuer).setAudience(aud).setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
const owner=await sign("owner@example.org","owner"),editor=await sign("editor@example.org","editor"),viewer=await sign("viewer@example.org","viewer"),signer=await sign("signer@example.org","signer"),outside=await sign("outside@example.org","outside"),mcp=await sign("owner@example.org","owner","qa-mcp");
const persist=await mkdtemp(join(tmpdir(),"captable-qa-"));
const config=(enabled="true")=>({
 modules:[{type:"ESModule",path:"build/worker.mjs"},{type:"CompiledWasm",path:"build/captable_edge_bg.wasm"}],compatibilityDate:"2026-08-01",
 bindings:{COMPANY_ID:"base",COMPANY_NAME:"Synthetic base",CURRENCY:"AUD",COUNTRY:"AU",MODE:"live",CAPTABLE_HOST:host,CAPTABLE_ADMINS:"owner@example.org",ACCESS_AUD:"qa",ACCESS_ISSUER:issuer,MCP_AUD:"qa-mcp",ALLOW_COMPANY_CREATION:"true",QA_ENABLED:enabled,QA_WIDGET_ENABLED:"true",QA_RELEASE:"fixture-rev"},
 durableObjects:{BOOKS:{className:"CompanyBook",useSQLite:true}},durableObjectsPersist:join(persist,"do"),r2Buckets:["QA_MEDIA"],r2Persist:join(persist,"r2"),
 outboundService:async req=>{assert.equal(req.url,issuer+"/cdn-cgi/access/certs");return Response.json({keys:[jwk]})}
});
let mf=new Miniflare(config());test.after(async()=>{await mf.dispose();await rm(persist,{recursive:true,force:true})});
const send=(path,token=owner,opts={})=>mf.dispatchFetch(origin+path,{...opts,headers:{...(token?{"cf-access-jwt-assertion":token}:{}),...opts.headers}});
const api=(path,token=owner,data)=>send("/api/captable/v1/"+path,token,data?{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(data)}:{});
const sha=async data=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
const byte=Buffer.from([137,80,78,71,13,10,26,10,5,8,9]);
const video=Buffer.from([26,69,223,163,8,9,10]);
const makeBody=async (company,body=byte,requestId=crypto.randomUUID(),metadata={},type="image/png")=>({method:"POST",headers:{origin,"content-type":type,"x-qa-reviewed":"yes","x-qa-id":requestId,"x-qa-sha256":await sha(body),"x-qa-context":Buffer.from(JSON.stringify({note:"Synthetic QA note",page:origin+"/company"+(company==="base"?"":"/"+company)+"/settings",release:"fixture-rev",...metadata})).toString("base64")},body});
let a,b,receipt,inviteId;
const qa=company=>"/api/captable/v1/"+(company==="base"?"":"company/"+company+"/")+"qa-evidence";
async function invite(company,email,role,token){
 const secret=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join(""),id=crypto.randomUUID();
 const result=await api("company/"+company+"/team",owner,{op:"invite",id,email,title:"Synthetic fixture",role,tokenHash:await sha(new TextEncoder().encode(secret))});
 assert.equal(result.status,200,await result.clone().text());
 const accepted=await api("team/accept",token,{company,id,token:secret});
 assert.equal(accepted.status,200,await accepted.clone().text());return id;
}
test("actual app shell, signed Access and company scoping",async()=>{
 for(const name of ["QA fixture one","QA fixture two"]){const r=await api("companies",owner,{op:"create",requestId:crypto.randomUUID(),name,currency:"AUD",country:"AU"});assert.equal(r.status,201,await r.clone().text());const id=(await r.json()).company.id;if(!a)a=id;else b=id;}
 inviteId=await invite(a,"editor@example.org","editor",editor);
 await invite(a,"viewer@example.org","viewer",viewer);
 await invite(a,"signer@example.org","signer",signer);
 let r=await send("/company/"+a+"/settings/profile",owner);assert.equal(r.status,200);assert.match(await r.text(),/qa-capture\.js/);assert.match(r.headers.get("content-security-policy"),/media-src blob:/);
 r=await send("/qa-capture.js",owner);assert.equal(r.status,200);const widget=await r.text();assert.match(widget,/getDisplayMedia/);assert.match(widget,/Attach Cubicle capture/);
 for(const token of [null,mcp,outside]){r=await send(qa(a),token,await makeBody(a));assert.ok([403,404].includes(r.status),await r.clone().text());}
 assert.equal((await send(qa(a),signer,await makeBody(a))).status,403);
 assert.equal((await send(qa(b),editor,await makeBody(b))).status,404);
 assert.deepEqual(await (await send(qa(a)+"/capability",viewer)).json(),{enabled:true,canReview:false});
});
test("real DO + private R2 upload and exact retry, owner review and issue draft",async()=>{
 const body=await makeBody(a);
 let r=await send(qa(a),editor,body);assert.equal(r.status,201,await r.clone().text());receipt=await r.json();assert.equal(receipt.sha,await sha(byte));
 r=await send(qa(a),editor,body);assert.equal(r.status,200);assert.deepEqual(await r.json(),receipt);
 const changed=await makeBody(a,video,body.headers["x-qa-id"],{},"video/webm");
 assert.equal((await send(qa(a),editor,changed)).status,409);
 let listing=await send(qa(a),owner);assert.equal(listing.status,200);const reports=(await listing.json()).reports;assert.equal(reports.length,1);assert.equal(reports[0].id,receipt.id);
 const draft=new URL(reports[0].issueDraft);assert.equal(draft.hostname,"github.com");assert.equal(draft.pathname,"/TWN-Systems/captable/issues/new");assert.match(draft.searchParams.get("body"),new RegExp(receipt.id));assert(!draft.href.includes("Synthetic%20QA"));assert(!draft.href.includes(a));
 const page=await send(qa(a)+"/review",owner);assert.equal(page.status,200);assert.match(await page.text(),/Open private GitHub issue draft/);
 for(const token of [editor,viewer,signer,outside,mcp])assert.ok([403,404].includes((await send(qa(a)+"/"+receipt.id,token)).status));
 assert.equal((await send(qa(b)+"/"+receipt.id,owner)).status,404);
 r=await send(qa(a)+"/"+receipt.id,owner);assert.equal(r.status,200);assert.match(r.headers.get("content-disposition"),/^attachment/);assert.deepEqual(Buffer.from(await r.arrayBuffer()),byte);
 const bucket=await mf.getR2Bucket("QA_MEDIA");assert.equal((await bucket.list()).objects.length,1);
 await bucket.put("captable/qa/v1/"+a+"/"+receipt.id,Buffer.from([...byte.subarray(0,-1),1]));
 assert.equal((await send(qa(a)+"/"+receipt.id,owner)).status,503);
 await bucket.put("captable/qa/v1/"+a+"/"+receipt.id,byte);
 r=await send(qa(a)+"/"+receipt.id,owner);assert.equal(r.status,200);
});
test("explicit review, origin, digest, metadata and capture-type checks; viewer clip and revoked editor",async()=>{
 let body=await makeBody(a);body.headers.origin="https://foreign.invalid";assert.equal((await send(qa(a),viewer,body)).status,403);
 body=await makeBody(a);body.headers["x-qa-reviewed"]="no";assert.equal((await send(qa(a),viewer,body)).status,403);
 body=await makeBody(a);body.headers["x-qa-sha256"]="0".repeat(64);assert.equal((await send(qa(a),viewer,body)).status,400);
 body=await makeBody(a,byte,crypto.randomUUID(),{page:origin+"/company/"+b+"/settings"});assert.equal((await send(qa(a),viewer,body)).status,400);
 body=await makeBody(a,byte,crypto.randomUUID(),{page:origin+"/company/"+a+"/settings?secret=yes"});assert.equal((await send(qa(a),viewer,body)).status,400);
 body=await makeBody(a,byte,crypto.randomUUID(),{},"video/webm");assert.equal((await send(qa(a),viewer,body)).status,415);
 body=await makeBody(a,video,crypto.randomUUID(),{},"video/webm");assert.equal((await send(qa(a),viewer,body)).status,201);
 assert.equal((await send(qa(a),viewer)).status,403);
 const rev=await api("company/"+a+"/team",owner,{op:"revoke",subject:"editor",expectedRole:"editor",expectedGrantId:inviteId});assert.equal(rev.status,200,await rev.clone().text());
 assert.equal((await send(qa(a),editor,await makeBody(a))).status,404);
});
test("bounded attempt rate, persistent private evidence and intake pause",async()=>{
 for(let i=0;i<13;i++){const body=await makeBody("base");body.headers["x-qa-sha256"]="0".repeat(64);const r=await send(qa("base"),owner,body);assert.equal(r.status,i<12?400:429,await r.clone().text());}
 await mf.dispose();mf=new Miniflare(config("false"));
 assert.equal((await send(qa(a),owner,await makeBody(a))).status,503);
 const value=(await (await send(qa(a),owner)).json()).reports;assert.equal(value.length,2);assert.ok(value.find(x=>x.id===receipt.id));
 assert.deepEqual(Buffer.from(await (await send(qa(a)+"/"+receipt.id,owner)).arrayBuffer()),byte);
});
