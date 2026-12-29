import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Miniflare } from "miniflare";
import { generateKeyPair, SignJWT, exportJWK } from "jose";
import { PDFDocument } from "pdf-lib";
test("browser displays real PDF, places required fields, signs and downloads completed visual PDF",async()=>{
 const issuer="https://fixture.cloudflareaccess.com",origin="https://cap.example.org";
 const {privateKey,publicKey}=await generateKeyPair("RS256"),key={...(await exportJWK(publicKey)),kid:"pdf-browser"};
 const issue=async(email,sub)=>new SignJWT({email}).setProtectedHeader({alg:"RS256",kid:key.kid}).setIssuer(issuer).setAudience("cap").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
 const admin=await issue("admin@example.org","admin-1"),signer=await issue("signer@example.org","signer-1");
 const mf=new Miniflare({modules:[{type:"ESModule",path:"build/worker.mjs"},{type:"CompiledWasm",path:"build/captable_edge_bg.wasm"}],compatibilityDate:"2026-08-01",bindings:{COMPANY_ID:"browser-pdf",COMPANY_NAME:"Synthetic company",CURRENCY:"AUD",COUNTRY:"AU",MODE:"live",CAPTABLE_HOST:"cap.example.org",CAPTABLE_ADMINS:"admin@example.org,signer@example.org",ACCESS_AUD:"cap",ACCESS_ISSUER:issuer},durableObjects:{BOOKS:{className:"CompanyBook",useSQLite:true}},r2Buckets:["DOCUMENTS"],outboundService:req=>{assert.equal(req.url,issuer+"/cdn-cgi/access/certs");return Response.json({keys:[key]})}});
 let browser;try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});
 const create=await mf.dispatchFetch(origin+"/api/captable/v1/workspace/data-rooms",{method:"POST",headers:{"cf-access-jwt-assertion":admin,origin,"content-type":"application/json"},body:JSON.stringify({op:"create",fields:{name:"Signed PDF agreements"}})});
 assert.equal(create.status,200);const room=(await create.json()).record.id;
 const document=await PDFDocument.create();const originalPage=document.addPage([440,600]);originalPage.drawText("Visible original agreement",{x:35,y:550,size:20});
 const original=await document.save({useObjectStreams:false});
 const upload=await mf.dispatchFetch(origin+"/api/captable/v1/workspace/data-rooms/"+room+"/files",{method:"POST",headers:{"cf-access-jwt-assertion":admin,origin,"content-type":"application/octet-stream","x-file-name":"agreement.pdf","x-request-id":crypto.randomUUID()},body:original});
 assert.equal(upload.status,201);const file=await upload.json();
 const page=await browser.newPage({viewport:{width:1280,height:1000}});let token=admin;const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",async route=>{
  const r=route.request();if(!r.url().startsWith(origin+"/"))return route.abort();
  const body=r.postDataBuffer(),response=await mf.dispatchFetch(r.url(),{method:r.method(),headers:{...(await r.allHeaders()),"cf-access-jwt-assertion":token},...(body?{body}:{})});
  await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
 });
 await page.goto(origin+"/company/documents/esign");
 await page.getByLabel("Title",{exact:true}).fill("PDF browser agreement");
 await page.getByLabel("Private committed document").selectOption(file.id);
 await page.getByLabel("Recipient 1 email").fill("signer@example.org");
 await page.getByRole("button",{name:"Add field on this page"}).waitFor({timeout:12000});
 const canvas=page.getByLabel("PDF page 1");await canvas.scrollIntoViewIfNeeded();
 const pixelCount=await canvas.evaluate(c=>{const a=c.getContext("2d").getImageData(0,0,c.width,c.height).data;let dark=0;for(let i=0;i<a.length;i+=4)if(a[i]<120&&a[i+3]>0)dark++;return dark});
 assert.ok(pixelCount>50,"actual PDF rendered dark text pixels");let box=await canvas.boundingBox();
 async function draw(x,y,w,h){await page.mouse.move(box.x+x*box.width,box.y+y*box.height);await page.mouse.down();await page.mouse.move(box.x+(x+w)*box.width,box.y+(y+h)*box.height,{steps:4});await page.mouse.up()}
 await draw(.1,.2,.5,.07);await page.getByRole("group",{name:"Field 1",exact:true}).waitFor();
 await draw(.1,.4,.5,.07);const f2=page.getByRole("group",{name:"Field 2",exact:true});await f2.waitFor();
 await f2.getByLabel("Field type").selectOption("text");await f2.getByLabel("Field label").fill("Required reference");
 await page.getByRole("button",{name:"Create signing request"}).click();await page.waitForURL(/\/company\/documents\/esign\/[0-9a-f-]{36}$/,{timeout:10000});const url=page.url(),id=url.split("/").pop();
 token=signer;await page.goto(url);await page.getByLabel("Your signing name").fill("Example signer");await page.getByLabel("Required reference").fill("Reference 123");
 await page.getByText(/I have reviewed the exact document/).click();await page.getByRole("button",{name:"Accept and sign"}).click();await page.getByText("complete",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Generate completed PDF"}).click();await page.getByRole("link",{name:"Download completed PDF"}).waitFor({timeout:10000});
 const response=await mf.dispatchFetch(origin+"/api/captable/v1/signing/"+id+"/signed-pdf",{headers:{"cf-access-jwt-assertion":signer}});assert.equal(response.status,200);
 const derived=await PDFDocument.load(await response.arrayBuffer());assert.ok(derived.getPageCount()>=2);
 await page.reload();await page.getByRole("link",{name:"Download completed PDF"}).waitFor();
 assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();await mf.dispose()}
});
