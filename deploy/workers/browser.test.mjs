import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Miniflare } from "miniflare";
import { generateKeyPair, SignJWT, exportJWK } from "jose";

test("all identified dashboard routes render with a signed browser session and actual durable save", async ()=>{
 const issuer="https://fixture.cloudflareaccess.com",origin="https://cap.example.org",email="admin@example.org";
 const {privateKey,publicKey}=await generateKeyPair("RS256");
 const key={...(await exportJWK(publicKey)),kid:"browser-fixture"};
 const token=await new SignJWT({email}).setProtectedHeader({alg:"RS256",kid:key.kid}).setIssuer(issuer).setAudience("cap").setSubject("qa-admin").setIssuedAt().setExpirationTime("5m").sign(privateKey);
 const mf=new Miniflare({modules:[{type:"ESModule",path:"build/worker.mjs"},{type:"CompiledWasm",path:"build/captable_edge_bg.wasm"}],compatibilityDate:"2026-08-01",bindings:{COMPANY_ID:"browser-qa",COMPANY_NAME:"Synthetic company",CURRENCY:"AUD",COUNTRY:"AU",MODE:"live",ALLOW_COMPANY_CREATION:"true",CAPTABLE_HOST:"cap.example.org",CAPTABLE_ADMINS:email,ACCESS_AUD:"cap",MCP_AUD:"cap-mcp",ACCESS_ISSUER:issuer},durableObjects:{BOOKS:{className:"CompanyBook",useSQLite:true}},r2Buckets:["DOCUMENTS"],outboundService:req=>{assert.equal(req.url,issuer+"/cdn-cgi/access/certs");return Response.json({keys:[key]})}});
 let browser; try{browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});}catch(e){await mf.dispose();throw e;}
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 let dropCreate=false,dropFile=false;const companyIds=[],fileIds=[];
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",async route=>{
   const r=route.request();if(!r.url().startsWith(origin+"/"))return route.abort();
   const headers={...(await r.allHeaders()),"cf-access-jwt-assertion":token};
   const body=r.postDataBuffer();
   const res=await mf.dispatchFetch(r.url(),{method:r.method(),headers,...(body?{body}:{})});
   if(r.method()==="POST"&&r.url().endsWith("/companies")){
    companyIds.push(JSON.parse(body.toString()).requestId);
    if(dropCreate){dropCreate=false;assert.equal(res.status,201);await res.arrayBuffer();return route.abort("failed");}
   }
   if(r.method()==="POST"&&r.url().endsWith("/files")){
    fileIds.push(headers["x-request-id"]);
    if(dropFile){dropFile=false;assert.equal(res.status,201);await res.arrayBuffer();return route.abort("failed");}
   }
   await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
 });
 const routes=[
 ["stakeholders","Stakeholders"],["share-classes","Share classes"],["equity-plans","Equity plans"],
 ["securities/shares","Shares"],["securities/options","Options"],["securities/transactions","Transactions"],
 ["fundraise/safes","SAFEs"],["fundraise/convertible-notes","Convertible notes"],["fundraise/investments","Investments"],
 ["documents/data-rooms","Data rooms"],["documents/esign","E-sign"],["updates","Company updates"],["reports","Reports"],["audits","Audits"],["internal","Internal work"],
 ["settings/team","Team"],["settings/company","Company settings"],["settings/notifications","Notifications"],["settings/billing","Billing"],["settings/profile","Profile"],["new","New company workspace"],["au-esop","Australian employee equity"]];
 try {
  for(const [path,heading] of routes){
   const unauth=await mf.dispatchFetch(origin+"/company/"+path);
   assert.equal(unauth.status,403);
   await page.goto(origin+"/company/"+path);
   await page.getByRole("heading",{name:heading,exact:true}).waitFor({timeout:7000});
   assert.equal(await page.getByText("This module is not connected to the Worker yet.",{exact:true}).count(),0);
   console.log("rendered",path);
  }
  await page.goto(origin+"/company/stakeholders");
  await page.getByRole("button",{name:"Add stakeholder",exact:true}).click();
  await page.locator("#field-name").fill("Synthetic UI recipient");
  await page.locator("#field-type").selectOption("Individual");
  await page.getByRole("button",{name:"Save record",exact:true}).click();
  await page.getByText("Synthetic UI recipient",{exact:true}).waitFor({timeout:7000});
  await page.reload();
  await page.getByText("Synthetic UI recipient",{exact:true}).waitFor({timeout:7000});
  await page.goto(origin+"/company/audits");
  await page.getByRole("cell",{name:"Stakeholders",exact:true}).waitFor({timeout:7000});
  await page.goto(origin+"/company/new");
  await page.getByLabel("Legal company name").fill("Browser-created private company");
  dropCreate=true;
  await page.getByRole("button",{name:"Create private company workspace"}).click();
  await page.getByRole("alert").waitFor({timeout:7000});
  await page.reload();
  await page.getByRole("button",{name:"Retry company request"}).click();
  await page.waitForURL(/\/company\/[0-9a-f-]{36}$/,{timeout:7000});
  const created=page.url().split("/").pop();
  assert.equal(companyIds.length,2);assert.equal(companyIds[0],companyIds[1]);
  const directory=await mf.dispatchFetch(origin+"/api/captable/v1/companies",{headers:{"cf-access-jwt-assertion":token}});
  assert.equal((await directory.json()).companies.length,1);
  await page.goto(origin+"/company/"+created+"/stakeholders");
  await page.getByRole("heading",{name:"Stakeholders",exact:true}).waitFor();
  assert.equal(await page.getByText("Synthetic UI recipient",{exact:true}).count(),0);
  await page.getByRole("combobox",{name:"Choose company"}).selectOption("company");
  await page.waitForURL(origin+"/company/stakeholders",{timeout:7000});
  await page.getByText("Synthetic UI recipient",{exact:true}).waitFor({timeout:7000});
  await page.getByRole("combobox",{name:"Choose company"}).selectOption("company/"+created);
  await page.waitForURL(origin+"/company/"+created+"/stakeholders",{timeout:7000});
  await page.getByRole("heading",{name:"Stakeholders",exact:true}).waitFor();
  assert.equal(await page.getByText("Synthetic UI recipient",{exact:true}).count(),0);
  await page.goto(origin+"/company/"+created+"/documents/data-rooms");
  await page.getByRole("button",{name:"Add data room"}).click();
  await page.locator("#field-name").fill("Browser retry room");
  await page.getByRole("button",{name:"Save record"}).click();
  const fixture={name:"retry.txt",mimeType:"text/plain",buffer:Buffer.from("recoverable upload")};
  await page.locator('input[type="file"]').setInputFiles(fixture);
  dropFile=true;
  await page.getByRole("button",{name:"Upload privately"}).click();
  await page.getByRole("alert").waitFor({timeout:7000});
  await page.reload();
  await page.getByText("Pending upload: retry.txt. Re-select the exact file to retry.").waitFor({timeout:7000});
  await page.locator('input[type="file"]').setInputFiles(fixture);
  await page.getByRole("button",{name:"Retry private upload"}).click();
  await page.getByRole("link",{name:"retry.txt",exact:true}).waitFor({timeout:7000});
  assert.equal(await page.getByRole("link",{name:"retry.txt",exact:true}).count(),1);
  assert.equal(fileIds.length,2);assert.equal(fileIds[0],fileIds[1]);
  await page.goto(origin+"/company/"+created+"/settings/team");
  await page.getByText(/Verified owner/).waitFor({timeout:7000});
  await page.goto(origin+"/company/"+created+"/au-esop");
  assert.ok((await page.getByRole("link",{name:"Open equity plans"}).getAttribute("href")).includes(created));
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+"/company/au-esop");
  await page.getByRole("heading",{name:"Australian employee equity",exact:true}).waitFor();
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await mf.dispose()}
});
