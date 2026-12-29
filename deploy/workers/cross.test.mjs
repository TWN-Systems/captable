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
const cfg=persist=>({modules:[{type:"ESModule",path:"build/worker.mjs"},{type:"CompiledWasm",path:"build/captable_edge_bg.wasm"}],compatibilityDate:"2026-08-01",bindings:{COMPANY_ID:"base",COMPANY_NAME:"Synthetic company",CURRENCY:"AUD",COUNTRY:"AU",MODE:"live",ALLOW_COMPANY_CREATION:"true",CAPTABLE_HOST:host,CAPTABLE_ADMINS:"owner@example.org",ACCESS_AUD:"cap",MCP_AUD:"cap-mcp",ACCESS_ISSUER:issuer},durableObjects:{BOOKS:{className:"CompanyBook",useSQLite:true}},r2Buckets:["DOCUMENTS"],...(persist?{durableObjectsPersist:persist}:{}),outboundService:req=>{assert.equal(req.url,issuer+"/cdn-cgi/access/certs");return Response.json({keys:[jwk]})}});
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
const settings=(rev,fields)=>({op:"save",requestId:crypto.randomUUID(),expectedRevision:rev,fields});
test("integrated actual Worker and Chrome: cross-tenant profile switching, role boundaries and recipient ABA",async()=>{
 const mf=new Miniflare(cfg());let browser;
 try{
  const a=await newCompany(mf),b=await newCompany(mf),pa="company/"+a+"/",pb="company/"+b+"/";
  const va=await invite(mf,a,"viewer","viewer",viewer),vb=await invite(mf,b,"viewer","viewer",viewer),ea=await invite(mf,a,"editor","editor",editor),sa=await invite(mf,a,"signer","signer",signer);
  const oA=await ok(await request(mf,pa+"settings/company")),oB=await ok(await request(mf,pb+"settings/company"));
  const changedA={...oA.fields,displayName:"Alpha private display",contactEmail:"alpha@example.org"},changedB={...oB.fields,displayName:"Beta private display",contactEmail:"beta@example.org"};
  await ok(await request(mf,pa+"settings/company",owner,settings(0,changedA)));await ok(await request(mf,pb+"settings/company",owner,settings(0,changedB)));
  for(const who of [viewer,editor]){
   const data=await ok(await request(mf,pa+"settings/company",who));assert.equal(data.canWrite,false);assert.equal(data.fields.displayName,changedA.displayName);
   assert.equal((await request(mf,pa+"settings/company",who,settings(1,{...changedA,displayName:"Unauthorized"}))).status,403);
  }
  assert.equal((await request(mf,pa+"settings/company",signer)).status,403);
  assert.equal((await request(mf,pb+"settings/company",editor)).status,404);
  assert.equal((await request(mf,pa+"settings/profile",outside)).status,404);
  assert.equal((await request(mf,"settings/profile",viewer)).status,403);
  for(const [who,prefix,name,email] of [[viewer,pa,"Viewer in Alpha","viewer"],[viewer,pb,"Viewer in Beta","viewer"],[editor,pa,"Editor in Alpha","editor"],[signer,pa,"Signer in Alpha","signer"]]){
   const current=await ok(await request(mf,prefix+"settings/profile",who));assert.equal(current.canWrite,true);assert.equal(current.identity.loginEmail,email+"@example.org");assert.equal(current.revision,0);
   await ok(await request(mf,prefix+"settings/profile",who,settings(0,{...current.fields,fullName:name})));
  }
  assert.equal((await ok(await request(mf,pa+"settings/profile",viewer))).fields.fullName,"Viewer in Alpha");
  assert.equal((await ok(await request(mf,pb+"settings/profile",viewer))).fields.fullName,"Viewer in Beta");
  assert.equal((await ok(await request(mf,pa+"settings/profile",editor))).fields.fullName,"Editor in Alpha");
  assert.equal((await ok(await request(mf,pa+"settings/profile",signer))).fields.fullName,"Signer in Alpha");
  const draftA=await ok(await request(mf,pa+"updates",owner,command("create",{fields:{...fields,title:"Alpha update",body:"Alpha secret draft"}})));
  const draftB=await ok(await request(mf,pb+"updates",owner,command("create",{fields:{...fields,title:"Beta update",body:"Beta secret draft"}})));
  for(const who of [viewer,editor,signer]){
   assert.equal((await request(mf,pa+"workspace/updates",who)).status,403);
   assert.equal((await request(mf,pa+"updates/"+draftA.record.id,who)).status,who===signer?403:404);
   assert.equal((await request(mf,pa+"updates",who,command("create",{fields}))).status,403);
  }
  const pubA=await ok(await request(mf,pa+"updates",owner,command("publish",{id:draftA.record.id,expectedRevision:1,recipients:[va]})));
  const pubB=await ok(await request(mf,pb+"updates",owner,command("publish",{id:draftB.record.id,expectedRevision:1,recipients:[vb]})));
  assert.equal((await ok(await request(mf,pa+"updates",viewer))).publications[0].fields.title,"Alpha update");
  assert.equal((await ok(await request(mf,pb+"updates",viewer))).publications[0].fields.title,"Beta update");
  assert.equal((await request(mf,pa+"updates/"+pubB.publication.id,viewer)).status,404);
  assert.equal((await request(mf,pb+"updates/"+pubA.publication.id,viewer)).status,404);
  assert.deepEqual((await ok(await request(mf,pa+"updates",editor))).publications,[]);
  assert.equal((await request(mf,pa+"updates/"+pubA.publication.id,signer)).status,403);
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP438EAAAQhAYhCHa7zAAAAAElFTkSuQmCC","base64");
  // Company profile write guarding must apply to binary uploads too.
  async function upload(prefix,path,who){return mf.dispatchFetch(origin+"/api/captable/v1/"+prefix+path+"/image",{method:"POST",headers:{"cf-access-jwt-assertion":who,origin,"Content-Type":"image/png","X-Request-Id":crypto.randomUUID(),"X-Expected-Revision":"1"},body:png})}
  assert.equal((await upload(pa,"settings/company",viewer)).status,403);
  assert.equal((await upload(pa,"settings/company",editor)).status,403);
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});
  const page=await browser.newPage({viewport:{width:1280,height:900}});let principal=viewer,errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{const r=route.request();if(!r.url().startsWith(origin+"/"))return route.abort();const headers={...(await r.allHeaders()),"cf-access-jwt-assertion":principal},raw=r.postDataBuffer(),reply=await mf.dispatchFetch(r.url(),{method:r.method(),headers,...(raw?{body:raw}:{})});await route.fulfill({status:reply.status,headers:Object.fromEntries(reply.headers),body:Buffer.from(await reply.arrayBuffer())});});
  await page.goto(origin+"/company/"+a+"/settings/company");await page.getByText("You have read-only access to these company settings.").waitFor();assert.equal(await page.getByRole("button",{name:"Save settings"}).isDisabled(),true);
  await page.goto(origin+"/company/"+a+"/settings/profile");await page.getByLabel("Full name").waitFor();assert.equal(await page.getByLabel("Full name").inputValue(),"Viewer in Alpha");
  await page.getByRole("combobox",{name:"Choose company"}).selectOption("company/"+b);await page.waitForURL(origin+"/company/"+b+"/settings/profile");await page.getByLabel("Full name").waitFor();assert.equal(await page.getByLabel("Full name").inputValue(),"Viewer in Beta");
  await page.goto(origin+"/company/"+a+"/updates");await page.getByRole("heading",{name:"Alpha update"}).waitFor();assert.equal(await page.getByRole("heading",{name:"Beta update"}).count(),0);
  await page.getByRole("combobox",{name:"Choose company"}).selectOption("company/"+b);await page.waitForURL(origin+"/company/"+b+"/updates");await page.getByRole("heading",{name:"Beta update"}).waitFor();assert.equal(await page.getByRole("heading",{name:"Alpha update"}).count(),0);
  await ok(await request(mf,pa+"team",owner,{op:"revoke",subject:"viewer",expectedRole:"viewer",expectedGrantId:va.grantId}));
  assert.equal((await request(mf,pa+"updates/"+pubA.publication.id,viewer)).status,404);
  const reincarnated=await invite(mf,a,"viewer","viewer",viewer);assert.notEqual(reincarnated.grantId,va.grantId);
  assert.equal((await request(mf,pa+"updates/"+pubA.publication.id,viewer)).status,404);assert.equal((await ok(await request(mf,pa+"updates",viewer))).publications.length,0);
  assert.equal((await ok(await request(mf,pb+"updates",viewer))).publications[0].fields.title,"Beta update");
  await page.goto(origin+"/company/"+a+"/updates");await page.getByText("No private updates have been shared with you.").waitFor();
  await page.goto(origin+"/company/"+a+"/updates/"+pubA.publication.id);await page.getByRole("alert").filter({hasText:"Update not found"}).waitFor();assert.equal(await page.getByText("Alpha secret draft").count(),0);
  principal=signer;await page.goto(origin+"/company/"+a+"/updates");await page.getByRole("heading",{name:"E-sign documents",exact:true}).waitFor();await page.getByText("Alpha secret draft").count().then(n=>assert.equal(n,0));
  assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();await mf.dispose();}
});
