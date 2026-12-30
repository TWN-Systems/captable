import test from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {Miniflare} from "miniflare";
import {generateKeyPair,exportJWK,SignJWT} from "jose";

test("Australian option planning is directly usable without changing the recorded register", {timeout:60000}, async()=>{
 const issuer="https://au-draft-fixture.cloudflareaccess.com",host="au-draft.example.org",origin="https://"+host;
 const {privateKey,publicKey}=await generateKeyPair("RS256"),jwk={...(await exportJWK(publicKey)),kid:"au-draft-fixture"};
 const sign=sub=>new SignJWT({email:sub+"@example.org"}).setProtectedHeader({alg:"RS256",kid:jwk.kid}).setIssuer(issuer).setAudience("cap").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
 const owner=await sign("owner"),viewer=await sign("viewer"),editor=await sign("editor");
 const mf=new Miniflare({modules:[{type:"ESModule",path:"build/worker.mjs"},{type:"CompiledWasm",path:"build/captable_edge_bg.wasm"}],
  compatibilityDate:"2026-08-01",bindings:{COMPANY_ID:"base",COMPANY_NAME:"Fixture base",CURRENCY:"AUD",COUNTRY:"AU",MODE:"live",ALLOW_COMPANY_CREATION:"true",SECURITIES_REGISTER_WRITES:"true",CAPTABLE_HOST:host,CAPTABLE_ADMINS:"owner@example.org",ACCESS_AUD:"cap",MCP_AUD:"cap-mcp",ACCESS_ISSUER:issuer},
  durableObjects:{BOOKS:{className:"CompanyBook",useSQLite:true}},r2Buckets:["DOCUMENTS"],outboundService:req=>{assert.equal(req.url,issuer+"/cdn-cgi/access/certs");return Response.json({keys:[jwk]})}});
 const request=(path,body=null,token=owner)=>mf.dispatchFetch(origin+"/api/captable/v1/"+path,{method:body?"POST":"GET",headers:{"cf-access-jwt-assertion":token,origin,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
 const ok=async(res,status=200)=>{assert.equal(res.status,status,await res.clone().text());return res.json()};
 const createCompany=async name=>(await ok(await request("companies",{op:"create",requestId:crypto.randomUUID(),name,country:"AU",currency:"AUD"}),201)).company.id;
 const ledger=async id=>ok(await request("company/"+id+"/securities/register"));
 const drafts=async (id,kind)=>ok(await request("company/"+id+"/workspace/"+kind));
 const createRecord=async(id,kind,fields)=>(await ok(await request("company/"+id+"/workspace/"+kind,{op:"create",fields}))).record;
 async function prepare(id,prefix){
  const recipient=await createRecord(id,"stakeholders",{name:prefix+" recipient",type:"Individual"});
  const cls=await createRecord(id,"share-classes",{name:prefix+" class",code:"ORD",price:"0.01"});
  const plan=await createRecord(id,"equity-plans",{name:prefix+" plan",pool:"2000",shareClass:cls.id});
  return {recipient,plan};
 }
 let browser;
 try{
  const a=await createCompany("Synthetic company A"),b=await createCompany("Synthetic company B");
  const aa=await prepare(a,"Alpha"),bb=await prepare(b,"Beta");
  await createRecord(a,"options",{stakeholder:aa.recipient.id,plan:aa.plan.id,quantity:"44",exercisePrice:"0.11",vesting:"Alpha draft"});
  const aDrafts=await drafts(a,"options"),aLedger=await ledger(a),bLedger=await ledger(b),bAudit=await drafts(b,"audits");
  assert.equal((await drafts(b,"options")).records.length,0);
  // Invite a synthetic read-only actor only into B. No external mail.
  async function inviteRole(sub,role,token){
   const invite=crypto.randomUUID(),secret=crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
   const tokenHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(secret))),n=>n.toString(16).padStart(2,"0")).join("");
   await ok(await request("company/"+b+"/team",{op:"invite",id:invite,email:sub+"@example.org",title:"Fixture "+role,role,tokenHash}));
   await ok(await request("team/accept",{company:b,id:invite,token:secret},token));
  }
  await inviteRole("viewer","viewer",viewer);
  await inviteRole("editor","editor",editor);
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});
  const errors=[],posts=[];
  const pageFor=async token=>{
   const page=await browser.newPage({viewport:{width:1280,height:900}});
   page.setDefaultTimeout(8000);page.on("pageerror",e=>errors.push(e.message));
   await page.route("**/*",async route=>{
    const r=route.request();if(!r.url().startsWith(origin+"/"))return route.abort();
    const headers={...(await r.allHeaders()),"cf-access-jwt-assertion":token},raw=r.postDataBuffer();
    if(r.method()==="POST")posts.push(new URL(r.url()).pathname);
    const res=await mf.dispatchFetch(r.url(),{method:r.method(),headers,redirect:"manual",...(raw?{body:raw}:{})});
    return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
   });return page;
  };
  const page=await pageFor(owner);
  const start=origin+"/company/"+b+"/au-esop";
  await page.goto(start);
  for(const [name,button] of [
    ["Prepare your equity plan","Add equity plan"],
    ["Define the underlying shares","Add share class"],
    ["Identify participants","Add stakeholder"],
    ["Prepare share records","Add share"],
  ]){
   const link=page.getByRole("link").filter({has:page.getByRole("heading",{name,exact:true})});
   await link.click();
   await page.getByRole("button",{name:button,exact:true}).waitFor();
   await page.goto(start);
  }
  const prepareLink=page.getByRole("link",{name:"Prepare grant records",exact:true});
  await prepareLink.waitFor();
  const href=await prepareLink.getAttribute("href");
  await prepareLink.click();
  await page.getByRole("heading",{name:"Options",exact:true,level:1}).waitFor();
  await page.getByRole("button",{name:"Add option",exact:true}).waitFor({timeout:4000});
  assert.match(href,new RegExp("/company/"+b+"/securities/options\\?"));
  assert.equal(await page.getByRole("button",{name:"Record approved option grant"}).count(),0);
  await page.getByRole("button",{name:"Add option",exact:true}).click();
  await page.locator("#field-stakeholder").selectOption(bb.recipient.id);
  await page.locator("#field-plan").selectOption(bb.plan.id);
  await page.locator("#field-quantity").fill("125");
  await page.locator("#field-exercisePrice").fill("0.25");
  await page.locator("#field-grantDate").fill("2027-01-01");
  await page.locator("#field-vesting").fill("Synthetic four-year vesting");
  await page.getByRole("button",{name:"Save record",exact:true}).click();
  await page.getByText("Saved.",{exact:true}).waitFor();
  const saved=(await drafts(b,"options")).records;
  assert.equal(saved.length,1);assert.equal(saved[0].fields.stakeholder,bb.recipient.id);
  assert.deepEqual(saved[0].fields,{stakeholder:bb.recipient.id,plan:bb.plan.id,quantity:"125",exercisePrice:"0.25",grantDate:"2027-01-01",vesting:"Synthetic four-year vesting"});
  await page.reload();
  await page.getByRole("button",{name:"Edit",exact:true}).click();
  assert.equal(await page.locator("#field-vesting").inputValue(),"Synthetic four-year vesting");
  assert.equal(await page.locator("#field-exercisePrice").inputValue(),"0.25");
  await page.getByRole("button",{name:"Cancel",exact:true}).click();
  await page.getByRole("button",{name:"Recorded register",exact:true}).click();
  await page.getByText(/Australian recorded-grant classification is not supported/).waitFor();
  assert.equal(await page.getByRole("button",{name:"Record approved option grant"}).count(),0);
  assert.equal(await page.getByRole("button",{name:"Record completed option exercise"}).count(),0);
  assert.deepEqual(await ledger(b),bLedger);
  assert.deepEqual(await ledger(a),aLedger);
  assert.deepEqual(await drafts(a,"options"),aDrafts);
  const afterAudit=await drafts(b,"audits");
  assert.equal(afterAudit.events.length,bAudit.events.length+1);
  assert.ok(afterAudit.events.some(e=>e.kind==="options"&&e.action==="create"&&e.record_id===saved[0].id));
  assert.deepEqual(posts,["/api/captable/v1/company/"+b+"/workspace/options"]);
  await page.goto(origin+"/company/"+b+"/securities/options");
  await page.getByRole("button",{name:"Record approved option grant",exact:true}).waitFor();
  // Existing generic recorded register remains available for independently
  // supported historical categories; no record is created here.
  assert.equal(await page.getByRole("button",{name:"Record approved option grant",exact:true}).isEnabled(),true);
  const editPage=await pageFor(editor);
  await editPage.goto(start);
  await editPage.getByRole("link",{name:"Prepare grant records",exact:true}).click();
  assert.equal(await editPage.getByRole("button",{name:"Add option",exact:true}).isEnabled(),true);
  await editPage.getByRole("button",{name:"Edit",exact:true}).click();
  assert.equal(await editPage.locator("#field-vesting").inputValue(),"Synthetic four-year vesting");
  const readOnly=await pageFor(viewer);
  await readOnly.goto(start);
  await readOnly.getByRole("heading",{name:"Australian employee equity"}).waitFor();
  assert.equal(await readOnly.getByRole("link",{name:"Prepare grant records",exact:true}).count(),0);
  await readOnly.getByRole("link",{name:"View recorded options",exact:true}).click();
  await readOnly.getByRole("heading",{name:"Options",exact:true}).waitFor();
  assert.equal(await readOnly.getByRole("button",{name:"Planning drafts",exact:true}).count(),0);
  await readOnly.goto(origin+"/company/"+b+"/securities/options?view=planning&context=au-esop");
  await readOnly.getByText(/Australian recorded-grant classification is not supported/).waitFor();
  assert.equal(await readOnly.getByRole("button",{name:"Add option",exact:true}).count(),0);
  const write=await request("company/"+b+"/workspace/options",{op:"create",fields:saved[0].fields},viewer);
  assert.equal(write.status,403);
  assert.equal((await request("company/"+b+"/workspace/options",null,viewer)).status,403);
  assert.equal((await request("company/"+a+"/workspace/options",null,viewer)).status,404);
  assert.deepEqual((await drafts(b,"options")).records,saved);
  assert.deepEqual(await ledger(b),bLedger);
  assert.deepEqual(posts,["/api/captable/v1/company/"+b+"/workspace/options"]);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await mf.dispose();}
});
