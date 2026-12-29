import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare} from "miniflare";
import {buildSync} from "esbuild";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID,createHmac} from "node:crypto";
const base=join(import.meta.dirname,"billing-test-worker.mjs");
const built=buildSync({entryPoints:[base],bundle:true,write:false,platform:"browser",format:"esm",external:["cloudflare:workers"]}).outputFiles[0].text;
const origin="https://cap.example.org";
const secret="whsec_"+randomUUID();
const restricted="rk_"+"test_"+randomUUID();
const bankKey="rk_"+"test_"+randomUUID();
const version="2026-12-16.endive";
const bindings={BILLING_ENABLED:"true",BILLING_MODE:"sandbox",STRIPE_API_KEY:restricted,STRIPE_WEBHOOK_SECRET:secret,STRIPE_PRICE_IDS:"price_month,price_wrong,price_archived",CAPTABLE_HOST:"cap.example.org",MODE:"live",CURRENCY:"AUD",COUNTRY:"AU",BANK_ACCOUNTS_ENABLED:"true",STRIPE_RECEIVING_API_KEY:bankKey,STRIPE_RECEIVING_ACCOUNTS:JSON.stringify({one:"acct_A",two:"acct_B"})};
const customers=new Map(),checkoutSessions=new Map(),createdByIdem=new Map(),subs=new Map(),invoices=new Map(),calls=[];
let failAfterCustomer=false,failAfterCheckout=false,bankMismatch=false,riskUnavailable=false,priceModeMismatch=false,portalMismatch=false;
const provider=async req=>{
 const url=new URL(req.url),path=url.pathname.slice(4),key=req.headers.get("Authorization"),idem=req.headers.get("Idempotency-Key");
 assert.equal(url.origin,"https://api.stripe.com");assert.equal(req.headers.get("Stripe-Version"),version);
 const bank=path.startsWith("accounts/");assert.equal(key,"Bearer "+(bank?bankKey:restricted));
 const form=req.method==="POST"?Object.fromEntries(new URLSearchParams(await req.text())):null;
 calls.push({path,form,idem,query:Object.fromEntries(url.searchParams)});
 if(path.startsWith("prices/")) {
  const price=path.split("/")[1];return Response.json({id:price,object:"price",livemode:priceModeMismatch,active:price!=="price_archived",type:"recurring",billing_scheme:"per_unit",currency:price==="price_wrong"?"usd":"aud",unit_amount:2900,recurring:{usage_type:"licensed",interval:"month",interval_count:1},product:{id:"prod_fixture",active:true,name:"Synthetic approved price",description:"Fixture only"}});
 }
 if(path==="customers"){
  assert.ok(idem);assert.equal(Object.keys(form).length,1);assert.ok(form["metadata[captable_workspace_id]"]);assert.ok(!form.email);
  if(!createdByIdem.has(idem)){const customer={object:"customer",id:"cus_"+(customers.size+1),livemode:false};createdByIdem.set(idem,customer);customers.set(customer.id,customer);}
  if(failAfterCustomer){failAfterCustomer=false;return new Response("interrupted",{status:503});}
  return Response.json(createdByIdem.get(idem));
 }
 if(path==="subscriptions")return Response.json({data:subs.get(url.searchParams.get("customer"))||[],has_more:false});
 if(path==="invoices")return Response.json({data:invoices.get(url.searchParams.get("customer"))||[],has_more:false});
 if(path==="checkout/sessions"){
  assert.ok(idem);assert.equal(form.mode,"subscription");assert.equal(form["line_items[0][quantity]"],"1");assert.ok(!Object.hasOwn(form,"payment_method_types"));
  assert.match(form.integration_identifier,/^captable-[a-z]{8}$/);assert.ok(form.success_url.startsWith(origin+"/company"));assert.equal(form.cancel_url,form.success_url);
  assert.ok(customers.has(form.customer));
  if(!createdByIdem.has(idem)){const id="cs_test_"+(checkoutSessions.size+1);const s={id,object:"checkout.session",livemode:false,customer:form.customer,mode:"subscription",status:"open",url:"https://checkout.stripe.com/c/pay/"+id};createdByIdem.set(idem,s);checkoutSessions.set(id,s);}
  if(failAfterCheckout){failAfterCheckout=false;return new Response("interrupted",{status:503});}
  return Response.json(createdByIdem.get(idem));
 }
 if(path.startsWith("checkout/sessions/")){const session=checkoutSessions.get(path.split("/")[2]);return session?Response.json(session):new Response("missing",{status:404});}
 if(path==="billing_portal/sessions"){
  assert.ok(customers.has(form.customer));assert.ok(idem);assert.ok(form.return_url.startsWith(origin+"/company"));
  return Response.json({object:"billing_portal.session",customer:portalMismatch?"cus_other":form.customer,url:"https://billing.stripe.com/p/session/synthetic"});
 }
 if(path==="charges/ch_fixture"){
  if(riskUnavailable)return new Response("provider unavailable",{status:503});
  return Response.json({id:"ch_fixture",object:"charge",customer:"cus_1",livemode:false});
 }
 if(path==="accounts/acct_A"||path==="accounts/acct_B"){return Response.json({id:path.split("/")[1],object:"account",country:"AU",controller:{stripe_dashboard:{type:path.endsWith("A")?"express":"full"}},payouts_enabled:true});}
 if(path.match(/^accounts\/acct_[AB]\/external_accounts$/)){
  assert.equal(url.searchParams.get("object"),"bank_account");const account=path.split("/")[1];
  return Response.json({object:"list",has_more:false,data:[{id:account==="acct_A"?"ba_A":"ba_B",object:"bank_account",account:bankMismatch?"acct_other":account,bank_name:"Fixture AU bank",country:"AU",currency:"aud",last4:"1234",status:"verified",default_for_currency:true,routing_number:"private-fixture-routing",account_holder_name:"Private fixture"}]});
 }
 if(path==="accounts/acct_A/login_links"){assert.ok(idem);return Response.json({object:"login_link",url:"https://connect.stripe.com/express/acct_A/synthetic"});}
 throw Error("Unexpected provider endpoint: "+path);
};
const persist=await mkdtemp(join(tmpdir(),"captable-billing-"));
const runtime=(overrides={})=>new Miniflare({modules:[{type:"ESModule",path:"billing-test.mjs",contents:built}],compatibilityDate:"2026-08-01",bindings:{...bindings,...overrides},durableObjects:{BOOKS:{className:"BillingTestBook",useSQLite:true}},durableObjectsPersist:persist,outboundService:provider});
let mf=runtime();
test.after(async()=>{await mf.dispose();await rm(persist,{force:true,recursive:true});});
async function send(route,data,actor="fixture-a",source=origin){
 const headers={"fixture-identity":actor,origin:source,"content-type":"application/json"};
 return mf.dispatchFetch(origin+"/"+route,{method:data?"POST":"GET",headers,body:data?JSON.stringify(data):undefined});
}
const json=async(res,status)=>{assert.equal(res.status,status,await res.clone().text());return res.json();};
const fresh=()=>({requestId:randomUUID(),priceId:"price_month"});
const event=(type,obj,overrides={})=>({id:"evt_"+randomUUID().replaceAll("-",""),object:"event",type,livemode:false,api_version:version,created:Math.floor(Date.now()/1000),data:{object:obj},...overrides});
const webhook=async(e,{time=Math.floor(Date.now()/1000),sign=true}={})=>{
 const raw=JSON.stringify(e),signature=createHmac("sha256",secret).update(time+"."+raw).digest("hex");
 return mf.dispatchFetch(origin+"/billing/webhook",{method:"POST",headers:{"Content-Type":"application/json","Stripe-Signature":"t="+time+",v1="+(sign?signature:"0".repeat(64))},body:raw});
};
let intent;
test("disabled-by-default requires explicit billing config and separate bank mapping",async()=>{
 const m=runtime({BILLING_ENABLED:"false",BANK_ACCOUNTS_ENABLED:"false"});
 const a=await m.dispatchFetch(origin+"/billing",{headers:{"fixture-identity":"fixture-a"}});assert.equal((await json(a,200)).configured,false);
 const b=await m.dispatchFetch(origin+"/bank-accounts",{headers:{"fixture-identity":"fixture-a"}});assert.equal((await json(b,200)).configured,false);
 await m.dispose();
});
test("catalog is provider-derived, recurring, currency scoped, non-mutating; viewer denied",async()=>{
 const result=await json(await send("billing"),200);
 assert.equal(result.configured,true);assert.equal(result.mode,"sandbox");assert.equal(result.customerRegistered,false);assert.equal(result.prices.length,1);assert.equal(result.prices[0].id,"price_month");assert.equal(result.prices[0].amount,2900);assert.equal(customers.size,0);
 assert.equal((await send("billing",null,"fixture-viewer")).status,403);assert.equal((await send("billing",null,"unknown")).status,403);
 priceModeMismatch=true;assert.equal((await send("billing")).status,503);priceModeMismatch=false;
});
test("reject arbitrary price/customer injection and wrong-origin writes before provider calls",async()=>{
 const before=calls.length;
 assert.equal((await send("billing/checkout",{...fresh(),priceId:"price_other"})).status,422);
 assert.equal((await send("billing/checkout",{...fresh(),customer:"cus_other"})).status,422);
 assert.equal((await send("billing/checkout",fresh(),"fixture-a","https://evil.example")).status,403);
 assert.equal((await send("billing/checkout",fresh(),"fixture-viewer")).status,403);
 assert.equal(calls.length,before);
 assert.equal((await send("billing/checkout",{...fresh(),priceId:"price_wrong"})).status,422);assert.equal(customers.size,0);
});
test("customer create interrupted after provider commit; exact retry preserves one customer",async()=>{
 intent=fresh();failAfterCustomer=true;
 assert.equal((await send("billing/checkout",intent)).status,503);assert.equal(customers.size,1);assert.equal(checkoutSessions.size,0);
 failAfterCheckout=true;
 assert.equal((await send("billing/checkout",intent)).status,503);assert.equal(customers.size,1);assert.equal(checkoutSessions.size,1);
});
test("restart, concurrent exact checkout retry, stable IDs and conflict refusal",async()=>{
 await mf.dispose();mf=runtime();
 const [a,b]=await Promise.all([send("billing/checkout",intent),send("billing/checkout",intent)]);
 const r1=await json(a,200),r2=await json(b,200);assert.equal(r1.url,r2.url);assert.equal(customers.size,1);assert.equal(checkoutSessions.size,1);
 assert.equal((await send("billing/checkout",fresh())).status,409);
 assert.equal((await send("billing/checkout",{...intent,priceId:"price_wrong"})).status,409);
 const snapshot=await json(await send("billing"),200);assert.equal(snapshot.pendingCheckout.requestId,intent.requestId);assert.equal(snapshot.canCheckout,false);
});
test("company isolation: distinct Stripe customer; scoped hosted success URL",async()=>{
 const i=fresh();await json(await send("billing/checkout",i,"fixture-b"),200);
 assert.equal(customers.size,2);assert.equal(checkoutSessions.size,2);
 const latest=calls.filter(x=>x.path==="checkout/sessions").at(-1);
 assert.equal(latest.form.success_url,origin+"/company/12345678-1234-4123-a123-123456789000/settings/billing");
 const first=await json(await send("billing"),200),second=await json(await send("billing",null,"fixture-b"),200);
 assert.equal(first.pendingCheckout.requestId,intent.requestId);assert.equal(second.pendingCheckout.requestId,i.requestId);
});
test("completion is reconciled to current subscription; invoices show paid and due separately",async()=>{
 const s=checkoutSessions.get("cs_test_1");s.status="complete";s.subscription="sub_1";
 assert.equal((await send("billing/checkout",fresh())).status,409); // no current subscription yet
 const sub={id:"sub_1",customer:"cus_1",livemode:false,status:"active",cancel_at_period_end:false,items:{data:[{price:{id:"price_month",currency:"aud",unit_amount:2900,recurring:{interval:"month"}},quantity:1,current_period_end:2000000000}]}};
 subs.set("cus_1",[sub]);invoices.set("cus_1",[{id:"in_1",customer:"cus_1",livemode:false,number:"TEST-1",status:"paid",currency:"aud",amount_paid:2900,amount_due:2900,created:1900000000,hosted_invoice_url:"https://invoice.stripe.com/i/test"}]);
 const result=await json(await send("billing"),200);assert.equal(result.pendingCheckout,null);assert.equal(result.subscriptions[0].status,"active");assert.equal(result.invoices[0].amountPaid,2900);
 assert.equal((await send("billing/checkout",fresh())).status,409);
 assert.equal((await json(await send("billing",null,"fixture-b"),200)).invoices.length,0);
});
test("portal uses mapped customer, fixed return URL, refuses caller supplied subscription/customer",async()=>{
 const p=await json(await send("billing/portal",{requestId:randomUUID()}),200);assert.equal(p.url,"https://billing.stripe.com/p/session/synthetic");
 assert.equal((await send("billing/portal",{requestId:randomUUID(),customer:"cus_2"})).status,422);
 portalMismatch=true;assert.equal((await send("billing/portal",{requestId:randomUUID()})).status,503);portalMismatch=false;
});
test("verify raw signed webhooks: stale, wrong mode/version and invalid signatures refused",async()=>{
 const e=event("invoice.paid",{id:"in_1",object:"invoice",livemode:false,customer:"cus_1"});
 assert.equal((await webhook(e,{sign:false})).status,400);
 assert.equal((await webhook(e,{time:Math.floor(Date.now()/1000)-301})).status,400);
 assert.equal((await webhook({...e,livemode:true})).status,400);
 assert.equal((await webhook({...e,api_version:"old"})).status,400);
 assert.equal((await webhook(e)).status,200);
 assert.equal((await json(await webhook(e),200)).duplicate,true);
 assert.equal((await webhook({...e,type:"invoice.payment_failed"})).status,409);
});
test("unmapped customer metadata cannot attach events to another company",async()=>{
 const e=event("customer.subscription.created",{id:"sub_unknown",object:"subscription",livemode:false,customer:"cus_unmapped",metadata:{captable_workspace_id:"one"}});
 assert.equal((await json(await webhook(e),200)).ignored,true);
 const one=await json(await send("billing"),200),two=await json(await send("billing",null,"fixture-b"),200);
 assert.equal(one.events.length,1);assert.equal(two.events.length,0);
});
test("risk events resolve through Stripe charge, retry on provider failure and keep one durable receipt",async()=>{
 const e=event("charge.dispute.created",{id:"du_1",object:"dispute",livemode:false,charge:"ch_fixture"});
 riskUnavailable=true;assert.equal((await webhook(e)).status,503);riskUnavailable=false;
 assert.equal((await json(await webhook(e),200)).recorded,true);
 assert.equal((await json(await webhook(e),200)).duplicate,true);
 const refund=event("charge.refunded",{id:"ch_fixture",object:"charge",livemode:false,customer:"cus_1"});assert.equal((await json(await webhook(refund),200)).recorded,true);
 const fraud=event("radar.early_fraud_warning.created",{id:"issfr_1",object:"radar.early_fraud_warning",livemode:false,charge:"ch_fixture"});assert.equal((await json(await webhook(fraud),200)).recorded,true);
 await mf.dispose();mf=runtime();
 const one=await json(await send("billing"),200),two=await json(await send("billing",null,"fixture-b"),200);
 assert.equal(one.events.length,4);assert.equal(two.events.length,0);assert.equal(one.subscriptions[0].status,"active");
});
test("masked receiving accounts provider scoped to exact private mapping; no credential exposure",async()=>{
 const a=await json(await send("bank-accounts"),200),b=await json(await send("bank-accounts",null,"fixture-b"),200);
 assert.equal(a.accounts[0].id,"ba_A");assert.equal(b.accounts[0].id,"ba_B");assert.equal(a.accounts[0].last4,"1234");
 assert.equal(a.accounts[0].routing_number,undefined);assert.equal(a.accounts[0].account_holder_name,undefined);assert.equal(a.canManage,true);assert.equal(b.canManage,false);
 assert.equal((await json(await send("bank-accounts",null,"fixture-unmapped"),200)).configured,false);
 assert.equal((await send("bank-accounts",null,"fixture-viewer")).status,403);
 bankMismatch=true;assert.equal((await send("bank-accounts")).status,503);bankMismatch=false;
});
test("Express dashboard link only for mapped Express account, no destination or payout operation",async()=>{
 const a=await json(await send("bank-accounts/manage",{requestId:randomUUID()}),200);assert.equal(a.url,"https://connect.stripe.com/express/acct_A/synthetic");
 assert.equal((await send("bank-accounts/manage",{requestId:randomUUID()},"fixture-b")).status,409);
 assert.equal((await send("bank-accounts/manage",{requestId:randomUUID(),account:"acct_B"})).status,422);
 assert.equal((await send("bank-accounts/manage",{requestId:randomUUID()},"fixture-a","https://evil.example")).status,403);
 assert.ok(calls.every(c=>!c.path.includes("payouts")&&!c.path.includes("transfers")));
});

test("expired checkout releases slot, only a deliberate fresh request creates next session",async()=>{
 const old=checkoutSessions.get("cs_test_2");old.status="expired";
 const before=checkoutSessions.size;
 const current=await json(await send("billing",null,"fixture-b"),200);assert.equal(current.pendingCheckout,null);
 const newIntent=fresh();await json(await send("billing/checkout",newIntent,"fixture-b"),200);
 assert.equal(checkoutSessions.size,before+1);assert.equal(customers.size,2);
 assert.equal((await json(await send("billing",null,"fixture-b"),200)).pendingCheckout.requestId,newIntent.requestId);
});
test("old ambiguous customer reservation stops before Stripe idempotency retention expires",async()=>{
 failAfterCustomer=true;const i=fresh();
 assert.equal((await send("billing/checkout",i,"fixture-unmapped")).status,503);
 assert.equal(customers.size,3);
 const ns=await mf.getDurableObjectNamespace("BOOKS");
 assert.equal(await ns.getByName("captable:billing:v1:test").ageFixtureCustomer("unmapped"),true);
 const before=calls.filter(c=>c.path==="customers").length;
 assert.equal((await send("billing/checkout",i,"fixture-unmapped")).status,409);
 assert.equal(calls.filter(c=>c.path==="customers").length,before);
 assert.equal(customers.size,3);
});

test("signed malformed event resource type, prefix or livemode never creates a receipt",async()=>{
 const malformed=[
  {id:"sub_not_invoice",object:"subscription",livemode:false,customer:"cus_1"},
  {id:"sub_not_invoice",object:"invoice",livemode:false,customer:"cus_1"},
  {id:"in_wrong_mode",object:"invoice",livemode:true,customer:"cus_1"},
  {id:"in_no_mode",object:"invoice",customer:"cus_1"},
  {id:"in_no_type",livemode:false,customer:"cus_1"}
 ];
 const before=(await json(await send("billing"),200)).events.length;
 for(const obj of malformed)assert.equal((await webhook(event("invoice.paid",obj))).status,400);
 assert.equal((await webhook(event("charge.dispute.created",{id:"dp_bad_prefix",object:"dispute",livemode:false,charge:"ch_fixture"}))).status,400);
 assert.equal((await json(await send("billing"),200)).events.length,before);
});
