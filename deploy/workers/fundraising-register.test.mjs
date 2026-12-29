import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare} from "miniflare";
import {generateKeyPair,SignJWT,exportJWK} from "jose";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
const {privateKey,publicKey}=await generateKeyPair("RS256"),key={...(await exportJWK(publicKey)),kid:"fundraising-fixture"};
const issuer="https://fixture.cloudflareaccess.com",host="cap.example.org",origin="https://"+host,email="admin@example.org",company="fundraising-fixture";
const sign=(sub="admin")=>new SignJWT({email}).setProtectedHeader({alg:"RS256",kid:key.kid}).setIssuer(issuer).setAudience("cap").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
const auth=await sign(),foreign=await sign("other-owner");
const opts=path=>({modules:[{type:"ESModule",path:"build/worker.mjs"},{type:"CompiledWasm",path:"build/captable_edge_bg.wasm"}],compatibilityDate:"2026-08-01",bindings:{COMPANY_ID:company,COMPANY_NAME:"Synthetic funding company",CURRENCY:"AUD",COUNTRY:"AU",MODE:"live",CAPTABLE_HOST:host,CAPTABLE_ADMINS:email,ACCESS_AUD:"cap",ACCESS_ISSUER:issuer,ALLOW_COMPANY_CREATION:"true",SECURITIES_REGISTER_WRITES:"true",FUNDRAISING_REGISTER_WRITES:"true"},durableObjects:{BOOKS:{className:"CompanyBook",useSQLite:true}},r2Buckets:["DOCUMENTS"],durableObjectsPersist:join(path,"do"),r2Persist:join(path,"r2"),outboundService:req=>{assert.equal(req.url,issuer+"/cdn-cgi/access/certs");return Response.json({keys:[key]})}});
const d="2026-06-01",later="2026-07-01",evidence={reference:"Synthetic executed document",date:d};
const eq=(op,fields)=>({op,requestId:crypto.randomUUID(),fields:{...fields,evidenceReference:"Synthetic register evidence",evidenceDate:later}});
const sendFor=mf=>(route,input,token=auth,source=origin)=>mf.dispatchFetch(origin+"/api/captable/v1/"+route,{method:input===undefined?"GET":"POST",headers:{"cf-access-jwt-assertion":token,origin:source,"content-type":"application/json"},...(input===undefined?{}:{body:JSON.stringify(input)})});
const result=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());return r.json()};
async function refs(send,prefix=""){
 const holder=await result(await send(prefix+"securities/register",eq("recordStakeholder",{name:"Fixture investor",email:"investor@example.org",stakeholderType:"INDIVIDUAL",currentRelationship:"INVESTOR",country:"AU"})));
 const cls=await result(await send(prefix+"securities/register",eq("recordShareClass",{name:"Ordinary",classType:"COMMON",initialSharesAuthorized:"90071992547419999",boardApprovalDate:"2026-01-01",stockholderApprovalDate:"2026-01-02",votesPerShare:"1",parValue:"0",pricePerShare:"0.000001",seniority:"0",conversionRights:"CONVERTS_TO_FUTURE_ROUND",liquidationPreferenceMultiple:"0",participationCapMultiple:"0"})));
 return {investor:holder.recordId,cls:cls.recordId};
}
const common=(reference,stakeholderId,capital="100")=>({reference,stakeholderId,capital,issueDate:d,boardApprovalDate:"2026-05-01"});
const safeTerms=(id,reference="SAFE-01")=>({...common(reference,id),type:"POST_MONEY",safeTemplate:"POST_MONEY_CAP",valuationCap:"3000000",mfn:"no",proRata:"no"});
const noteTerms=id=>({...common("NOTE-01",id,"1000"),type:"NOTE",conversionCap:"5000000",discountRate:"10",mfn:"no",maturityDate:"2027-06-01",interestRate:"5.5",interestMethod:"SIMPLE",interestAccrual:"ANNUALLY",interestPaymentSchedule:"PAY_AT_MATURITY"});
const action=(record,op,extra={})=>({op,requestId:crypto.randomUUID(),id:record.id,expectedRevision:record.revision,...extra});
test("safe/note/investment real Workerd lifecycle, canonical ledger/R2 evidence, exact cash arithmetic/replay",async()=>{
 const path=await mkdtemp(join(tmpdir(),"captable-funding-"));const config=opts(path);let mf=new Miniflare(config);let send=sendFor(mf);const route="fundraising/register";
 try{
  assert.equal((await send(route,undefined,"")).status,403);
  assert.equal((await send(route,{op:"createDraft",requestId:crypto.randomUUID(),kind:"safe",terms:safeTerms(crypto.randomUUID())})).status,422);
  const {investor,cls}=await refs(send);
  const base=await result(await send(route));assert.equal(base.investors[0].id,investor);assert.equal(base.writeEnabled,true);
  const generic=await result(await send("workspace/stakeholders",{op:"create",fields:{name:"Legacy draft investor",type:"Individual"}}));
  await result(await send("workspace/safes",{op:"create",fields:{investor:generic.record.id,amount:"12"}}));
  assert.equal((await send(route,{op:"createDraft",requestId:crypto.randomUUID(),kind:"safe",terms:safeTerms(generic.record.id)})).status,422);
  const input={op:"createDraft",requestId:crypto.randomUUID(),kind:"safe",terms:safeTerms(investor)};
  const race=await Promise.all([send(route,input),send(route,input)]);const first=await result(race[0]);assert.deepEqual(await result(race[1]),first);
  assert.equal((await send(route,{...input,terms:{...input.terms,capital:"101"}})).status,409);
  assert.equal((await send(route,{...input,requestId:crypto.randomUUID()})).status,409);
  assert.equal((await send(route,{...input,requestId:crypto.randomUUID(),terms:{...input.terms,reference:"BAD",discountRate:"5"}})).status,422);
  const committed=(await result(await send(route,action(first.record,"commit",{effectiveDate:"2026-05-20",evidence:{reference:"Recorded commitment",date:d}})))).record;
  assert.equal(committed.state,"committed");
  const room=(await result(await send("workspace/data-rooms",{op:"create",fields:{name:"Execution evidence"}}))).record.id;
  const file=await result(await mf.dispatchFetch(origin+"/api/captable/v1/workspace/data-rooms/"+room+"/files",{method:"POST",headers:{"cf-access-jwt-assertion":auth,origin,"content-type":"application/octet-stream","x-file-name":"executed.txt","x-request-id":crypto.randomUUID()},body:"synthetic document"}),201);
  const invalid=documentEvidence=>action(committed,"recordExecution",{effectiveDate:d,evidence:documentEvidence,issueEventId:""});
  assert.equal((await send(route,invalid({...evidence,roomId:room,fileId:crypto.randomUUID()}))).status,422);
  const executed=await result(await send(route,invalid({...evidence,roomId:room,fileId:file.id})));assert.equal(executed.record.state,"active");assert.equal(executed.receipt.evidence.document.sha256,file.sha256);
  const amended=await result(await send(route,action(executed.record,"amend",{terms:{...executed.record.terms,valuationCap:"3500000"},effectiveDate:later,evidence:{reference:"Amendment",date:later}})));assert.equal(amended.record.revision,4);
  assert.equal((await send(route,action(executed.record,"amend",{terms:executed.record.terms,effectiveDate:later,evidence:{reference:"Stale",date:later}}))).status,409);
  const issue=await result(await send("securities/register",eq("recordIssue",{certificateId:"SAFE-LOT",stakeholderId:investor,shareClassId:cls,quantity:"100",pricePerShare:"1",effectiveDate:later,boardApprovalDate:d})));
  const settled=await result(await send(route,action(amended.record,"settle",{effectiveDate:later,evidence:{reference:"Conversion recorded externally",date:later},method:"conversion",issueEventId:issue.id,cashAmount:""})));
  assert.equal(settled.record.state,"settled");assert.equal(settled.receipt.settlement.consideration,"100");assert.equal(settled.receipt.settlement.difference,"0");
  const noteBad={op:"createDraft",requestId:crypto.randomUUID(),kind:"note",terms:{...noteTerms(investor),interestMethod:""}};
  assert.equal((await send(route,noteBad)).status,422);
  const note=(await result(await send(route,{...noteBad,requestId:crypto.randomUUID(),terms:noteTerms(investor)}))).record;
  const active=(await result(await send(route,action(note,"recordExecution",{effectiveDate:d,evidence,issueEventId:""})))).record;
  const cash={effectiveDate:later,evidence:{reference:"Settled note",date:later,notes:"Recorded accrued amount; no formula inferred"},method:"cash",issueEventId:"",cashAmount:"1005.500001"};
  assert.equal((await send(route,action(active,"settle",{...cash,evidence:{reference:"No explanation",date:later}}))).status,422);
  const payment=await result(await send(route,action(active,"settle",cash)));assert.equal(payment.receipt.settlement.difference,"5.500001");
  const investmentTerms={...common("INV-01",investor,"9007199254.740993"),shareClassId:cls,shares:"9007199254740993"};
  const investment=(await result(await send(route,{op:"createDraft",requestId:crypto.randomUUID(),kind:"investment",terms:investmentTerms}))).record;
  const invIssue=await result(await send("securities/register",eq("recordIssue",{certificateId:"INV-LOT",stakeholderId:investor,shareClassId:cls,quantity:investmentTerms.shares,pricePerShare:"0.000001",effectiveDate:d,boardApprovalDate:"2026-05-01"})));
  assert.equal((await send(route,action(investment,"recordExecution",{effectiveDate:d,evidence,issueEventId:issue.id}))).status,422);
  const investmentResult=await result(await send(route,action(investment,"recordExecution",{effectiveDate:d,evidence,issueEventId:invIssue.id})));
  assert.equal(investmentResult.receipt.issuanceLink.consideration,"9007199254.740993");
  assert.equal(investmentResult.receipt.issuanceLink.difference,"0");
  assert.equal((await send(route,action(investmentResult.record,"cancel",{effectiveDate:later,evidence:{reference:"Cannot reverse ownership here",date:later}}))).status,409);
  const repeated=(await result(await send(route,{op:"createDraft",requestId:crypto.randomUUID(),kind:"investment",terms:{...investmentTerms,reference:"INV-02"}}))).record;
  assert.equal((await send(route,action(repeated,"recordExecution",{effectiveDate:d,evidence,issueEventId:invIssue.id}))).status,409);
  await result(await send(route,action(repeated,"cancel",{effectiveDate:later,evidence:{reference:"Withdrawn draft",date:later}})));
  const own=(await result(await send("companies",{op:"create",requestId:crypto.randomUUID(),name:"Other",country:"AU",currency:"AUD"}),201)).company.id;
  const prefix="company/"+own+"/";
  assert.equal((await send(prefix+route,undefined,foreign)).status,404);
  assert.equal((await result(await send(prefix+route))).records.length,0);
  assert.equal((await send(prefix+route,{...input,requestId:crypto.randomUUID()})).status,422);
  assert.equal((await send(route,action(first.record,"cancel",{effectiveDate:d,evidence}),auth,"https://other.example")).status,403);
  const before=await result(await send("securities/register"));assert.equal(before.events.filter(e=>e.action==="recordIssue").length,2);
  const funding=await result(await send(route));assert.equal(funding.records.length,4);assert.ok(funding.summary.some(x=>x.kind==="investment"&&x.state==="active"&&x.capital===investmentTerms.capital));
  assert.equal((await result(await send("workspace/safes"))).records.length,1);
  await mf.dispose();mf=new Miniflare(config);send=sendFor(mf);
  assert.equal((await result(await send(route,{op:"history",id:first.record.id}))).history.length,5);
  assert.deepEqual(await result(await send(route,input)),first);
  config.bindings.FUNDRAISING_REGISTER_WRITES="false";await mf.setOptions(config);
  assert.equal((await result(await send(route))).writeEnabled,false);
  assert.equal((await send(route,{...input,requestId:crypto.randomUUID(),terms:{...input.terms,reference:"OFF"}})).status,403);
 }finally{await mf.dispose();await rm(path,{recursive:true,force:true})}
});
test("three fundraising pages render and browser records SAFE draft through real Worker",async()=>{
 const {chromium}=await import("playwright"),path=await mkdtemp(join(tmpdir(),"captable-funding-browser-"));const mf=new Miniflare(opts(path));let browser;
 try{
  const send=sendFor(mf);await refs(send);
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});
  const page=await browser.newPage({viewport:{width:1280,height:900}});const errors=[];let drop=false;page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const r=route.request();if(!r.url().startsWith(origin+"/"))return route.abort();
   const headers={...(await r.allHeaders()),"cf-access-jwt-assertion":auth};
   const body=r.postDataBuffer(),response=await mf.dispatchFetch(r.url(),{method:r.method(),headers,...(body?{body}:{})});
   if(drop&&r.method()==="POST"&&r.url().endsWith("/fundraising/register")&&JSON.parse(body.toString()).op==="createDraft"){drop=false;assert.equal(response.status,200);await response.arrayBuffer();return route.abort("failed");}
   await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  for(const [slug,label] of [["convertible-notes","Convertible notes"],["investments","Investments"],["safes","SAFEs"]]){
   await page.goto(origin+"/company/fundraise/"+slug);await page.getByRole("heading",{name:label,exact:true}).waitFor();
   await page.getByRole("button",{name:"Recorded instruments"}).waitFor();
  }
  await page.getByRole("button",{name:"Create safes draft",exact:true}).click();
  await page.getByLabel("Instrument / commitment reference *",{exact:true}).fill("BROWSER-SAFE");
  await page.getByLabel(/Recorded investor/).selectOption({label:"Fixture investor · INVESTOR"});
  await page.getByLabel("Capital / proposed commitment *",{exact:true}).fill("100");
  await page.getByLabel(/SAFE type/).selectOption("POST_MONEY");
  await page.getByLabel(/Template/).selectOption("POST_MONEY_CAP");
  await page.getByLabel("Valuation cap",{exact:true}).fill("3000000");
  drop=true;await page.getByRole("button",{name:"Save record",exact:true}).click();
  await page.getByRole("alert").waitFor();
  await page.reload();await page.getByRole("cell",{name:"BROWSER-SAFE",exact:true}).waitFor();
  assert.equal(await page.getByRole("cell",{name:"BROWSER-SAFE",exact:true}).count(),1);
  await page.getByRole("button",{name:"Terms and history",exact:true}).click();
  await page.getByRole("heading",{name:"Create draft · revision 1",exact:true}).waitFor();
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await mf.dispose();await rm(path,{recursive:true,force:true})}
});
