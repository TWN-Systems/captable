import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Miniflare } from "miniflare";
import { generateKeyPair, SignJWT, exportJWK } from "jose";
test("browser creates, recovers, reviews and signs actual private document",async()=>{
 const issuer="https://fixture.cloudflareaccess.com",origin="https://cap.example.org";
 const {privateKey,publicKey}=await generateKeyPair("RS256"),key={...(await exportJWK(publicKey)),kid:"esign-browser"};
 const issue=async(email,sub)=>new SignJWT({email}).setProtectedHeader({alg:"RS256",kid:key.kid}).setIssuer(issuer).setAudience("cap").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
 const admin=await issue("admin@example.org","admin-1"),signer=await issue("signer@example.org","signer-1");
 const mf=new Miniflare({modules:[{type:"ESModule",path:"build/worker.mjs"},{type:"CompiledWasm",path:"build/captable_edge_bg.wasm"}],compatibilityDate:"2026-08-01",bindings:{COMPANY_ID:"browser-esign",COMPANY_NAME:"Synthetic company",CURRENCY:"AUD",COUNTRY:"AU",MODE:"live",CAPTABLE_HOST:"cap.example.org",CAPTABLE_ADMINS:"admin@example.org,signer@example.org",ACCESS_AUD:"cap",ACCESS_ISSUER:issuer},durableObjects:{BOOKS:{className:"CompanyBook",useSQLite:true}},r2Buckets:["DOCUMENTS"],outboundService:req=>{assert.equal(req.url,issuer+"/cdn-cgi/access/certs");return Response.json({keys:[key]})}});
 let browser;try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});
 const create=await mf.dispatchFetch(origin+"/api/captable/v1/workspace/data-rooms",{method:"POST",headers:{"cf-access-jwt-assertion":admin,origin,"content-type":"application/json"},body:JSON.stringify({op:"create",fields:{name:"Signed agreements"}})});
 assert.equal(create.status,200);const room=(await create.json()).record.id;
 const upload=await mf.dispatchFetch(origin+"/api/captable/v1/workspace/data-rooms/"+room+"/files",{method:"POST",headers:{"cf-access-jwt-assertion":admin,origin,"content-type":"application/octet-stream","x-file-name":"agreement.txt","x-request-id":crypto.randomUUID()},body:"Private agreement"});
 assert.equal(upload.status,201);const file=await upload.json();
 const page=await browser.newPage({viewport:{width:1280,height:900}});let token=admin,drop=false;const sent=[],errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",async route=>{
 const r=route.request();if(!r.url().startsWith(origin+"/"))return route.abort();
 const body=r.postDataBuffer(),response=await mf.dispatchFetch(r.url(),{method:r.method(),headers:{...(await r.allHeaders()),"cf-access-jwt-assertion":token},...(body?{body}:{})});
 if(r.method()==="POST"&&r.url().endsWith("/signing")&&JSON.parse(body.toString()).op==="create"){
  sent.push(JSON.parse(body.toString()).requestId);
  if(drop){drop=false;assert.equal(response.status,201);await response.arrayBuffer();return route.abort("failed")}
 }
 await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
 });
 await page.goto(origin+"/company/documents");await page.getByRole("link",{name:"agreement.txt",exact:true}).waitFor();
 await page.goto(origin+"/company/documents/data-rooms/"+room);await page.getByRole("heading",{name:"Data room",exact:true}).waitFor();await page.getByRole("link",{name:"agreement.txt",exact:true}).waitFor();
 await page.goto(origin+"/company/documents/"+file.id);await page.getByText(file.sha256,{exact:true}).waitFor();
 await page.goto(origin+"/company/documents/esign");
 await page.getByLabel("Title",{exact:true}).fill("Browser agreement");
 await page.getByLabel("Private committed document").selectOption(file.id);
 await page.getByLabel("Recipient 1 email").fill("signer@example.org");
 await page.getByLabel("Recipient 1 name").fill("Example signer");
 drop=true;await page.getByRole("button",{name:"Create signing request"}).click();await page.getByRole("alert").waitFor();
 await page.reload();await page.getByRole("button",{name:"Retry same request"}).click();
 await page.waitForURL(/\/company\/documents\/esign\/[0-9a-f-]{36}$/);const url=page.url();
 assert.equal(sent.length,2);assert.equal(sent[0],sent[1]);
 token=signer;await page.goto(url);
 await page.getByRole("link",{name:"Download exact document: agreement.txt"}).waitFor();
 await page.getByLabel("Your signing name").fill("Example signer");
 await page.getByText(/I have reviewed the exact document/).click();
 await page.getByRole("button",{name:"Accept and sign"}).click();
 await page.getByText("complete",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Export evidence JSON"}).waitFor();
 await page.reload();await page.getByText("complete",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Accept and sign"}).count(),0);
 assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();await mf.dispose()}
});
