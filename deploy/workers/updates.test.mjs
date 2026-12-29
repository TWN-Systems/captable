import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare} from "miniflare";
import {generateKeyPair,exportJWK,SignJWT} from "jose";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";
const issuer="https://updates-fixture.cloudflareaccess.com",host="updates.example.org",origin="https://"+host;
const {privateKey,publicKey}=await generateKeyPair("RS256"),jwk={...(await exportJWK(publicKey)),kid:"update-key"};
const sign=(sub)=>new SignJWT({email:sub+"@example.org"}).setProtectedHeader({alg:"RS256",kid:jwk.kid}).setIssuer(issuer).setAudience("cap").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
const owner=await sign("owner"),viewer=await sign("viewer"),editor=await sign("editor"),signer=await sign("signer"),outside=await sign("outsider");
const cfg=persist=>({modules:[{type:"ESModule",path:"build/worker.mjs"},{type:"CompiledWasm",path:"build/captable_edge_bg.wasm"}],compatibilityDate:"2026-08-01",bindings:{COMPANY_ID:"base",COMPANY_NAME:"Synthetic company",CURRENCY:"AUD",COUNTRY:"AU",MODE:"live",ALLOW_COMPANY_CREATION:"true",CAPTABLE_HOST:host,CAPTABLE_ADMINS:"owner@example.org",ACCESS_AUD:"cap",MCP_AUD:"cap-mcp",ACCESS_ISSUER:issuer},durableObjects:{BOOKS:{className:"CompanyBook",useSQLite:true}},...(persist?{durableObjectsPersist:persist}:{}),outboundService:req=>{assert.equal(req.url,issuer+"/cdn-cgi/access/certs");return Response.json({keys:[jwk]})}});
const request=(mf,path,token=owner,body=null,src=origin)=>mf.dispatchFetch(origin+"/api/captable/v1/"+path,{method:body?"POST":"GET",headers:{"cf-access-jwt-assertion":token,origin:src,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
const ok=async res=>{assert.equal(res.status,200,await res.clone().text());return res.json()};
const hash=async str=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(str))),x=>x.toString(16).padStart(2,"0")).join("");
async function invite(mf,company,subject,role,token){
 const id=crypto.randomUUID(),inviteToken=crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
 await ok(await request(mf,"company/"+company+"/team",owner,{op:"invite",id,email:subject+"@example.org",title:"Synthetic",role,tokenHash:await hash(inviteToken)}));
 await ok(await request(mf,"team/accept",token,{company,id,token:inviteToken}));
 return {subject,grantId:id};
}
const command=(op,fields={})=>({op,requestId:crypto.randomUUID(),...fields});
const fields={title:"Fixture update",body:"First private content",date:"2026-12-01"};
async function newCompany(mf){const res=await request(mf,"companies",owner,command("create",{name:"Synthetic other company",country:"AU",currency:"AUD"}));assert.equal(res.status,201,await res.clone().text());return (await res.json()).company.id;}
test("Workerd: actual member grants and immutable publications, targeted inbox, retry, revocation and restart",async()=>{
 const persist=await mkdtemp(join(tmpdir(),"cap-update-"));let mf=new Miniflare(cfg(persist));try{
  const company=await newCompany(mf),prefix="company/"+company+"/",updates=prefix+"updates";
  const v=await invite(mf,company,"viewer","viewer",viewer),e=await invite(mf,company,"editor","editor",editor);const s=await invite(mf,company,"signer","signer",signer);
  assert.equal((await request(mf,updates,outside)).status,404);assert.equal((await request(mf,updates,signer)).status,403);
  assert.equal((await request(mf,updates,viewer,command("create",{fields}))).status,403);assert.equal((await request(mf,prefix+"workspace/updates",editor)).status,403);
  assert.equal((await request(mf,updates,owner,command("create",{fields}),"https://wrong.example")).status,403);
  const legacy=(await ok(await request(mf,prefix+"workspace/updates",owner,{op:"create",fields:{title:"Existing legacy",body:"Prior draft"}}))).record;
  assert.ok((await ok(await request(mf,updates))).records.some(r=>r.id===legacy.id));
  const create=command("create",{fields});
  const saved=await ok(await request(mf,updates,owner,create));assert.equal(saved.record.revision,1);assert.deepEqual(await ok(await request(mf,updates,owner,create)),saved);
  assert.equal((await request(mf,updates,owner,{...create,fields:{...fields,title:"Other"}})).status,409);
  const id=saved.record.id;
  assert.equal((await request(mf,updates+"/"+id,viewer)).status,404);
  assert.deepEqual((await ok(await request(mf,updates,viewer))).publications,[]);
  const clone=await ok(await request(mf,updates,owner,command("clone",{id,expectedRevision:1})));assert.equal(clone.record.fields.title,"Copy of Fixture update");assert.notEqual(clone.record.id,id);
  assert.equal((await request(mf,updates,owner,command("publish",{id,expectedRevision:1,recipients:[s]}))).status,422);
  assert.equal((await request(mf,updates,owner,command("publish",{id,expectedRevision:1,recipients:[{...v,grantId:crypto.randomUUID()}]}))).status,422);
  const publish=command("publish",{id,expectedRevision:1,recipients:[v]});
  const first=await ok(await request(mf,updates,owner,publish)),pid=first.publication.id;assert.equal(first.publication.fields.body,fields.body);
  assert.deepEqual(await ok(await request(mf,updates,owner,publish)),first);
  const received=await ok(await request(mf,updates+"/"+pid,viewer));assert.equal(received.publication.fields.body,fields.body);assert.equal(received.publication.shares,undefined);
  assert.equal((await request(mf,updates+"/"+pid,editor)).status,404);
  const notifications=await ok(await request(mf,prefix+"notifications",viewer));assert.equal(notifications.events.filter(x=>x.type==="update.published").length,1);assert.equal(JSON.stringify(notifications).includes(fields.body),false);
  assert.equal((await ok(await request(mf,prefix+"notifications",editor))).events.filter(x=>x.type==="update.published").length,0);
  const edited=await ok(await request(mf,updates,owner,command("edit",{id,expectedRevision:1,fields:{...fields,body:"Revised private draft"}})));assert.equal(edited.record.revision,2);
  assert.equal((await request(mf,updates,owner,command("edit",{id,expectedRevision:1,fields}))).status,409);
  assert.equal((await ok(await request(mf,updates+"/"+pid,viewer))).publication.fields.body,fields.body);
  assert.equal((await request(mf,updates,owner,command("archive",{id,expectedRevision:2}))).status,409);
  const shared=await ok(await request(mf,updates,owner,command("share",{publicationId:pid,recipients:[e]})));assert.equal(shared.publication.shares.length,2);
  assert.equal((await ok(await request(mf,updates+"/"+pid,editor))).publication.fields.body,fields.body);
  const editorShare=shared.publication.shares.find(x=>x.subject==="editor").id;
  await ok(await request(mf,updates,owner,command("revoke",{publicationId:pid,shareId:editorShare})));
  assert.equal((await request(mf,updates+"/"+pid,editor)).status,404);
  await ok(await request(mf,prefix+"team",owner,{op:"revoke",subject:"viewer",expectedRole:"viewer",expectedGrantId:v.grantId}));
  assert.equal((await request(mf,updates+"/"+pid,viewer)).status,404);
  const next=await invite(mf,company,"viewer","viewer",viewer);
  assert.notEqual(next.grantId,v.grantId);assert.equal((await request(mf,updates+"/"+pid,viewer)).status,404);
  assert.equal((await ok(await request(mf,prefix+"notifications",viewer))).events.filter(x=>x.type==="update.published").length,0);
  // Same old publication explicitly granted to the new membership generation.
  await ok(await request(mf,updates,owner,command("share",{publicationId:pid,recipients:[next]})));
  assert.equal((await ok(await request(mf,updates+"/"+pid,viewer))).publication.fields.body,fields.body);
  const audit=await ok(await request(mf,prefix+"workspace/audits"));
  assert.equal(audit.events.filter(x=>x.kind==="updates"&&x.action==="published").length,1);
  await mf.dispose();mf=new Miniflare(cfg(persist));
  assert.equal((await ok(await request(mf,updates+"/"+pid,viewer))).publication.fields.body,fields.body);
  assert.equal((await ok(await request(mf,updates+"/"+id))).record.fields.body,"Revised private draft");
  assert.equal((await request(mf,"updates/"+pid,owner)).status,404);
  await ok(await request(mf,updates,owner,command("unpublish",{publicationId:pid})));assert.equal((await request(mf,updates+"/"+pid,viewer)).status,404);
  const archived=await ok(await request(mf,updates,owner,command("archive",{id,expectedRevision:2})));assert.equal(archived.record.status,"archived");
  const retained=await ok(await request(mf,updates+"/"+id));assert.equal(retained.publications[0].fields.body,fields.body);assert.ok(retained.publications[0].revokedAt);
 }finally{await mf.dispose();await rm(persist,{recursive:true,force:true});}
});
test("Chromium: owner creates/publishes update and verified member reads actual snapshot",async()=>{
 const mf=new Miniflare(cfg());let browser;
 try{
  const company=await newCompany(mf);await invite(mf,company,"viewer","viewer",viewer);
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});
  const page=await browser.newPage({viewport:{width:1280,height:900}});let principal=owner;let errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{const r=route.request();if(!r.url().startsWith(origin+"/"))return route.abort();const headers={...(await r.allHeaders()),"cf-access-jwt-assertion":principal},raw=r.postDataBuffer(),reply=await mf.dispatchFetch(r.url(),{method:r.method(),headers,...(raw?{body:raw}:{})});await route.fulfill({status:reply.status,headers:Object.fromEntries(reply.headers),body:Buffer.from(await reply.arrayBuffer())});});
  const base=origin+"/company/"+company+"/updates";await page.goto(base);await page.getByRole("button",{name:"New update"}).click();await page.getByLabel("Title",{exact:true}).fill("Browser investor update");await page.getByLabel("Update",{exact:true}).fill("Private verified snapshot");await page.getByRole("button",{name:"Save draft"}).click();
  await page.waitForURL(/\/updates\/[0-9a-f-]{36}$/,{timeout:7000});await page.getByLabel("viewer@example.org · viewer").check();await page.getByRole("button",{name:"Publish privately"}).click();await page.getByRole("heading",{name:"Published snapshots"}).waitFor();
  principal=viewer;await page.goto(base);await page.getByRole("heading",{name:"Browser investor update"}).click();await page.getByText("Private verified snapshot",{exact:true}).waitFor();assert.equal(await page.getByRole("button",{name:"Save draft"}).count(),0);
  await page.reload();await page.getByText("Private verified snapshot",{exact:true}).waitFor();assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();await mf.dispose();}
});
