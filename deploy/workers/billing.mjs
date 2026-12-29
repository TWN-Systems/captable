// CapTable billing is a separate, opt-in commercial plane. Company identifiers
// originate at the authenticated Worker membership boundary, not at the client or
// Stripe metadata. The shared DO is an additive billing ledger, never a book.
const STRIPE_VERSION = "2026-12-16.endive";
const MAX_ATTEMPT_AGE = 20 * 60 * 60 * 1000; // shorter than Stripe's 24h minimum key retention
const WEBHOOK_TOLERANCE = 300;
const MAX_BODY = 256 * 1024;
const id = (value, prefix) => typeof value === "string" && new RegExp("^" + prefix + "_[A-Za-z0-9_]{1,180}$").test(value);
const companyId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const requestId = value => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const exact = (obj, names) => Boolean(obj && typeof obj === "object" && !Array.isArray(obj) && Object.keys(obj).length === names.length && names.every(k => Object.hasOwn(obj,k)));
const reply = (body, status=200) => Response.json(body,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
const fail = (status,error) => reply({error},status);
const error = (status,error) => ({status,error});
const utf8 = value => new TextEncoder().encode(value);
const hex = bytes => Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
const digest = async value => hex(await crypto.subtle.digest("SHA-256",typeof value==="string"?utf8(value):value));
const fromHex = value => Uint8Array.from(value.match(/../g),v=>parseInt(v,16));
const valueId = value => typeof value === "object" && value !== null ? value.id : value;
const money = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const unix = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const list = value => Array.isArray(value?.data) ? value.data : null;
const now = () => Date.now();

function config(env) {
  if(env.BILLING_ENABLED !== "true" || !["sandbox","live"].includes(env.BILLING_MODE)
      || (env.BILLING_MODE === "live" && env.BILLING_LIVE_ENABLED !== "true")
      || typeof env.CAPTABLE_HOST !== "string" || !/^[a-z0-9][a-z0-9.-]+[a-z0-9]$/.test(env.CAPTABLE_HOST)) return null;
  const live=env.BILLING_MODE==="live";
  const key=env.STRIPE_API_KEY;
  if(typeof key!=="string" || !key.startsWith("rk_"+(live?"live":"test")+"_") || key.length<20
      || typeof env.STRIPE_WEBHOOK_SECRET!=="string" || !env.STRIPE_WEBHOOK_SECRET.startsWith("whsec_")
      || env.STRIPE_WEBHOOK_SECRET.length<15) return null;
  const prices=(env.STRIPE_PRICE_IDS||"").split(",").map(x=>x.trim()).filter(Boolean);
  if(prices.length===0||prices.length>20||prices.some(x=>!id(x,"price"))||new Set(prices).size!==prices.length)return null;
  return {mode:env.BILLING_MODE,live,key,secret:env.STRIPE_WEBHOOK_SECRET,prices,origin:"https://"+env.CAPTABLE_HOST};
}
export const billingConfigured=env=>Boolean(config(env));

function schema(db) {
  db.exec("CREATE TABLE IF NOT EXISTS billing_customers(company TEXT NOT NULL, mode TEXT NOT NULL, intent TEXT NOT NULL UNIQUE, started INTEGER NOT NULL, customer TEXT UNIQUE, PRIMARY KEY(company,mode))");
  db.exec("CREATE TABLE IF NOT EXISTS billing_checkouts(company TEXT NOT NULL, mode TEXT NOT NULL, request TEXT NOT NULL, price TEXT NOT NULL, idem TEXT NOT NULL UNIQUE, tag TEXT NOT NULL, started INTEGER NOT NULL, session TEXT UNIQUE, state TEXT NOT NULL, PRIMARY KEY(company,mode,request))");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS billing_checkouts_pending ON billing_checkouts(company,mode) WHERE state='pending'");
  db.exec("CREATE TABLE IF NOT EXISTS billing_events(event TEXT NOT NULL, mode TEXT NOT NULL, fingerprint TEXT NOT NULL, company TEXT NOT NULL, customer TEXT NOT NULL, type TEXT NOT NULL, resource TEXT NOT NULL, occurred INTEGER NOT NULL, received INTEGER NOT NULL, PRIMARY KEY(event,mode))");
  db.exec("CREATE INDEX IF NOT EXISTS billing_events_company ON billing_events(company,mode,received)");
}
const tokenTag=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>String.fromCharCode(97+(x%26))).join("");
// This RPC is called only inside the Worker with a trusted mode and company
// selected by verified membership. Provider IDs are never supplied by a browser.
export function billingStore(storage,command) {
  const db=storage.sql;schema(db);
  if(!command||!["sandbox","live"].includes(command.mode)) return error(422,"Invalid billing mode");
  const {op,company,mode}=command;
  const one=(sql,...args)=>db.exec(sql,...args).toArray()[0]||null;
  if(op==="event") {
    if(!id(command.event,"evt")||!id(command.customer,"cus")||typeof command.fingerprint!=="string"||!/^([0-9a-f]{64})$/.test(command.fingerprint)||!unix(command.occurred)||typeof command.type!=="string"||command.type.length>100||typeof command.resource!=="string"||command.resource.length>200)return error(422,"Invalid billing event");
    return storage.transactionSync(()=>{
      const prior=one("SELECT fingerprint FROM billing_events WHERE event=? AND mode=?",command.event,mode);
      if(prior)return prior.fingerprint===command.fingerprint?{duplicate:true}:error(409,"Event identity conflict");
      const target=one("SELECT company FROM billing_customers WHERE customer=? AND mode=?",command.customer,mode);
      if(!target)return {ignored:true};
      db.exec("INSERT INTO billing_events VALUES(?,?,?,?,?,?,?,?,?)",command.event,mode,command.fingerprint,target.company,command.customer,command.type,command.resource,command.occurred,now());
      return {recorded:true};
    });
  }
  if(!companyId(company))return error(422,"Invalid company");
  const customer=()=>one("SELECT * FROM billing_customers WHERE company=? AND mode=?",company,mode);
  const findCheckout=request=>one("SELECT * FROM billing_checkouts WHERE company=? AND mode=? AND request=?",company,mode,request);
  const pending=()=>one("SELECT * FROM billing_checkouts WHERE company=? AND mode=? AND state='pending'",company,mode);
  if(op==="read")return {customer:customer()?.customer||null,pending:pending(),events:db.exec("SELECT type,resource,occurred,received FROM billing_events WHERE company=? AND mode=? ORDER BY received DESC,event DESC LIMIT 20",company,mode).toArray()};
  if(op==="reserve_customer")return storage.transactionSync(()=>{
    let row=customer();
    if(!row){db.exec("INSERT INTO billing_customers VALUES(?,?,?,?,NULL)",company,mode,crypto.randomUUID(),now());row=customer();}
    if(!row.customer&&now()-row.started>MAX_ATTEMPT_AGE)return error(409,"Customer setup requires operator reconciliation before retry");
    return row;
  });
  if(op==="bind_customer")return storage.transactionSync(()=>{
    const row=customer();
    if(!row||row.intent!==command.intent||!id(command.customer,"cus"))return error(409,"Customer reservation mismatch");
    if(row.customer&&row.customer!==command.customer)return error(409,"Customer mapping conflict");
    const other=one("SELECT company,mode FROM billing_customers WHERE customer=?",command.customer);
    if(other&&(other.company!==company||other.mode!==mode))return error(409,"Customer already mapped");
    db.exec("UPDATE billing_customers SET customer=? WHERE company=? AND mode=?",command.customer,company,mode);
    return {customer:command.customer};
  });
  if(op==="reserve_checkout")return storage.transactionSync(()=>{
    if(!customer()?.customer||!requestId(command.request)||!id(command.price,"price"))return error(422,"Invalid checkout reservation");
    const prior=findCheckout(command.request);
    if(prior) {
      if(prior.price!==command.price)return error(409,"Checkout request identity conflict");
      if(prior.state!=="pending")return error(409,"This checkout is already closed; refresh billing");
      if(!prior.session&&now()-prior.started>MAX_ATTEMPT_AGE)return error(409,"Checkout requires operator reconciliation before retry");
      return prior;
    }
    if(pending())return error(409,"Another checkout is still pending; resume it first");
    db.exec("INSERT INTO billing_checkouts VALUES(?,?,?,?,?,?,?,NULL,'pending')",company,mode,command.request,command.price,crypto.randomUUID(),"captable-"+tokenTag(),now());
    return findCheckout(command.request);
  });
  if(op==="bind_checkout")return storage.transactionSync(()=>{
    const row=findCheckout(command.request);
    if(!row||row.idem!==command.idem||row.state!=="pending"||!id(command.session,"cs"))return error(409,"Checkout reservation mismatch");
    if(row.session&&row.session!==command.session)return error(409,"Checkout mapping conflict");
    const other=one("SELECT company,mode,request FROM billing_checkouts WHERE session=?",command.session);
    if(other&&(other.company!==company||other.mode!==mode||other.request!==command.request))return error(409,"Checkout already mapped");
    db.exec("UPDATE billing_checkouts SET session=? WHERE company=? AND mode=? AND request=?",command.session,company,mode,command.request);
    return {session:command.session};
  });
  if(op==="close_checkout")return storage.transactionSync(()=>{
    const row=findCheckout(command.request);
    if(!row||row.session!==command.session||!["expired","complete"].includes(command.state))return error(409,"Checkout closure mismatch");
    if(row.state!=="pending"&&row.state!==command.state)return error(409,"Checkout state conflict");
    db.exec("UPDATE billing_checkouts SET state=? WHERE company=? AND mode=? AND request=?",command.state,company,mode,command.request);
    return {closed:true};
  });
  return error(422,"Unknown billing operation");
}
class BillingFailure extends Error {
  constructor(status,message){super(message);this.status=status;}
}
function check(value){
  if(value?.error)throw new BillingFailure(value.status||503,value.error);
  return value;
}
async function bounded(req,max=MAX_BODY){
  const read=req.body?.getReader();if(!read)return new Uint8Array();
  const chunks=[];let size=0;
  for(;;){const {done,value}=await read.read();if(done)break;size+=value.byteLength;if(size>max){await read.cancel();throw new BillingFailure(413,"Payload too large");}chunks.push(value);}
  const result=new Uint8Array(size);let pos=0;for(const chunk of chunks){result.set(chunk,pos);pos+=chunk.byteLength;}return result;
}
async function parse(req,max=16384){
  try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await bounded(req,max)));}
  catch(e){if(e instanceof BillingFailure)throw e;throw new BillingFailure(400,"Invalid JSON");}
}
// Direct Stripe REST client: no server SDK dependency or unsupported Node crypto
// needed in Workers. API key is always confined to this instance.
class StripeClient {
  constructor(cfg){this.cfg=cfg;}
  async call(path,{form,idem,query}={}){
    const url=new URL("https://api.stripe.com/v1/"+path);
    for(const [k,v] of Object.entries(query||{}))url.searchParams.set(k,String(v));
    const headers={Authorization:"Bearer "+this.cfg.key,"Stripe-Version":STRIPE_VERSION};
    if(idem)headers["Idempotency-Key"]=idem;
    if(form)headers["Content-Type"]="application/x-www-form-urlencoded";
    let result;
    try {
      const res=await fetch(url,{method:form?"POST":"GET",headers,body:form?new URLSearchParams(form):undefined,redirect:"manual",signal:AbortSignal.timeout(15000)});
      if(!res.ok)throw Error("provider failure");
      result=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await bounded(res,1024*1024)));
    }catch{throw new BillingFailure(503,"Stripe is unavailable; retry without creating a new billing intent");}
    if(!result||typeof result!=="object")throw new BillingFailure(503,"Invalid Stripe response");
    return result;
  }
  assertMode(object){if(object?.livemode!==this.cfg.live)throw new BillingFailure(503,"Stripe environment mismatch");return object;}
}
const hosted=(value,host)=>{
  try { const u=new URL(value);return u.protocol==="https:"&&u.hostname===host&&!u.username&&!u.password&&!u.port?u.href:null; }
  catch{return null;}
};
async function catalog(stripe,cfg,currency){
  const records=await Promise.all(cfg.prices.map(async priceId=>{
    const p=stripe.assertMode(await stripe.call("prices/"+priceId,{query:{"expand[]":"product"}}));
    if(p.id!==priceId||p.object!=="price"||!p.active||p.type!=="recurring"||p.billing_scheme!=="per_unit"||p.currency!==currency||money(p.unit_amount)===null||p.recurring?.usage_type!=="licensed"||!["day","week","month","year"].includes(p.recurring?.interval)||!Number.isSafeInteger(p.recurring.interval_count)||p.recurring.interval_count<1||typeof p.product!=="object"||!p.product?.active||typeof p.product.name!=="string")return null;
    return {id:p.id,name:p.product.name.slice(0,180),description:typeof p.product.description==="string"?p.product.description.slice(0,400):null,currency:p.currency,amount:p.unit_amount,interval:p.recurring.interval,intervalCount:p.recurring.interval_count};
  }));
  return records.filter(Boolean);
}
async function subscriptions(stripe,customer){
  const response=await stripe.call("subscriptions",{query:{customer,status:"all",limit:100}});
  if(!list(response)||response.has_more!==false)throw new BillingFailure(503,"Subscription reconciliation required");
  return response.data.map(s=>{
    stripe.assertMode(s);
    if(!id(s.id,"sub")||valueId(s.customer)!==customer||typeof s.status!=="string")throw new BillingFailure(503,"Subscription ownership mismatch");
    const item=s.items?.data?.[0],price=item?.price;
    return {id:s.id,status:s.status,priceId:price?.id||null,currency:price?.currency||null,amount:money(price?.unit_amount),interval:price?.recurring?.interval||null,quantity:money(item?.quantity),cancelAtPeriodEnd:Boolean(s.cancel_at_period_end),periodEnd:unix(item?.current_period_end??s.current_period_end)};
  });
}
const canStart=subs=>subs.every(s=>["canceled","incomplete_expired"].includes(s.status));
async function invoices(stripe,customer){
  const response=await stripe.call("invoices",{query:{customer,limit:10}});
  if(!list(response))throw new BillingFailure(503,"Invalid invoice list");
  return {items:response.data.map(i=>{
    stripe.assertMode(i);
    if(!id(i.id,"in")||valueId(i.customer)!==customer)throw new BillingFailure(503,"Invoice ownership mismatch");
    return {id:i.id,number:typeof i.number==="string"?i.number.slice(0,100):null,status:typeof i.status==="string"?i.status:null,currency:i.currency,amountDue:money(i.amount_due),amountPaid:money(i.amount_paid),created:unix(i.created),hostedUrl:hosted(i.hosted_invoice_url,"invoice.stripe.com")||hosted(i.hosted_invoice_url,"pay.stripe.com")};
  }),more:Boolean(response.has_more)};
}
async function session(stripe,sessionId,customer){
  const result=stripe.assertMode(await stripe.call("checkout/sessions/"+sessionId));
  if(result.id!==sessionId||valueId(result.customer)!==customer||result.mode!=="subscription"||!["open","complete","expired"].includes(result.status))throw new BillingFailure(503,"Checkout ownership mismatch");
  return result;
}
const privilege=role=>["administrator","owner"].includes(role);
export async function serveBilling(req,env,{actor,role,ledger,route,companyPrefix}) {
  try{
    if(!actor||!privilege(role)||!companyId(env.COMPANY_ID)||env.MODE!=="live")return fail(403,"Billing requires a verified company administrator");
    const cfg=config(env);
    if(!cfg)return req.method==="GET"&&route==="billing"?reply({configured:false,mode:null}):fail(503,"Billing is not configured");
    if(new URL(req.url).origin!==cfg.origin||!/^\/company(?:\/[0-9a-f-]{36})?$/.test(companyPrefix))return fail(403,"Invalid billing origin");
    const stripe=new StripeClient(cfg),company=env.COMPANY_ID,currency=String(env.CURRENCY||"").toLowerCase();
    const rpc=async(op,fields={})=>check(await ledger().billing({op,mode:cfg.mode,company,...fields}));
    const read=()=>rpc("read");
    const reconcile=async (state,subs)=>{
      const p=state.pending;if(!p?.session)return p;
      const checkout=await session(stripe,p.session,state.customer);
      if(checkout.status==="expired"||(checkout.status==="complete"&&subs.some(s=>s.id===valueId(checkout.subscription)))){
        await rpc("close_checkout",{request:p.request,session:p.session,state:checkout.status});
        return null;
      }
      return {...p,providerStatus:checkout.status};
    };
    if(route==="billing"&&req.method==="GET"){
      const state=await read();
      const [prices,subs,inv]=await Promise.all([catalog(stripe,cfg,currency),state.customer?subscriptions(stripe,state.customer):[],state.customer?invoices(stripe,state.customer):{items:[],more:false}]);
      const pending=await reconcile(state,subs);
      return reply({configured:true,mode:cfg.mode,prices,customerRegistered:Boolean(state.customer),subscriptions:subs,invoices:inv.items,moreInvoices:inv.more,events:state.events,pendingCheckout:pending?{requestId:pending.request,priceId:pending.price,status:pending.providerStatus||"pending",retryAllowed:Boolean(pending.session)||now()-pending.started<=MAX_ATTEMPT_AGE}:null,canCheckout:canStart(subs)&&!pending});
    }
    if(!["billing/checkout","billing/portal"].includes(route))return fail(405,"Method not allowed");
    if(req.method!=="POST")return fail(405,"Method not allowed");
    if(req.headers.get("origin")!==cfg.origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return fail(403,"Invalid billing origin or content type");
    const input=await parse(req);
    const returnUrl=cfg.origin+companyPrefix+"/settings/billing";
    if(route==="billing/portal"){
      if(!exact(input,["requestId"])||!requestId(input.requestId))return fail(422,"Invalid portal request");
      const state=await read();if(!state.customer)return fail(409,"No Stripe customer has been registered for this company");
      const key="captable-portal-"+await digest(cfg.mode+":"+company+":"+input.requestId);
      const portal=await stripe.call("billing_portal/sessions",{idem:key,form:{customer:state.customer,return_url:returnUrl}});
      if(valueId(portal.customer)!==state.customer)throw new BillingFailure(503,"Portal ownership mismatch");
      const url=hosted(portal.url,"billing.stripe.com");if(!url)throw new BillingFailure(503,"Invalid Stripe portal URL");
      return reply({url});
    }
    if(!exact(input,["requestId","priceId"])||!requestId(input.requestId)||!cfg.prices.includes(input.priceId))return fail(422,"Invalid checkout request");
    let state=await read();
    if(state.pending?.session) {
      const subs=await subscriptions(stripe,state.customer);
      await reconcile(state,subs);state=await read();
    }
    // An existing open reservation is retried using its original Price even if
    // catalog availability later changes; only new checkout intents validate.
    if(state.pending&&state.pending.request!==input.requestId)return fail(409,"Another checkout is pending; resume it first");
    if(!state.pending){
      const prices=await catalog(stripe,cfg,currency);
      if(!prices.some(p=>p.id===input.priceId))return fail(422,"This plan is unavailable for the company currency");
    }
    let customer=state.customer;
    if(!customer){
      const reservation=await rpc("reserve_customer");
      customer=reservation.customer;
      if(!customer){
        // Metadata is only an operator reconciliation hint. Mapping authority is
        // the successful Stripe result bound to this existing DO reservation.
        const created=stripe.assertMode(await stripe.call("customers",{idem:"captable-customer-"+reservation.intent,form:{"metadata[captable_workspace_id]":company}}));
        if(!id(created.id,"cus")||created.object!=="customer")throw new BillingFailure(503,"Invalid Stripe customer response");
        customer=(await rpc("bind_customer",{intent:reservation.intent,customer:created.id})).customer;
      }
    }
    const subs=await subscriptions(stripe,customer);
    if(!canStart(subs))return fail(409,"A subscription already exists; use the billing portal");
    const pending=await rpc("reserve_checkout",{request:input.requestId,price:input.priceId});
    let checkout;
    if(pending.session){
      checkout=await session(stripe,pending.session,customer);
    }else{
      checkout=stripe.assertMode(await stripe.call("checkout/sessions",{idem:"captable-checkout-"+pending.idem,form:{
        customer,mode:"subscription","line_items[0][price]":pending.price,"line_items[0][quantity]":"1",
        billing_address_collection:"required",allow_promotion_codes:"true",success_url:returnUrl,cancel_url:returnUrl,
        integration_identifier:pending.tag,
      }}));
      if(!id(checkout.id,"cs")||valueId(checkout.customer)!==customer||checkout.mode!=="subscription")throw new BillingFailure(503,"Checkout ownership mismatch");
      await rpc("bind_checkout",{request:pending.request,idem:pending.idem,session:checkout.id});
    }
    if(checkout.status!=="open")return fail(409,"This checkout is no longer open; refresh billing");
    const url=hosted(checkout.url,"checkout.stripe.com");if(!url)throw new BillingFailure(503,"Invalid Stripe checkout URL");
    return reply({url,requestId:pending.request});
  }catch(e){return e instanceof BillingFailure?fail(e.status,e.message):fail(503,"Billing service is temporarily unavailable");}
}

const EVENTS=new Set(["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed","checkout.session.expired","customer.subscription.created","customer.subscription.updated","customer.subscription.deleted","customer.subscription.paused","customer.subscription.resumed","invoice.paid","invoice.payment_failed","charge.dispute.created","charge.refunded","radar.early_fraud_warning.created"]);
async function verifySignature(buffer,header,secret){
  if(typeof header!=="string"||header.length>4096)return false;
  const fields=header.split(",").map(x=>x.split("=")),times=fields.filter(x=>x[0]==="t").map(x=>x[1]),signatures=fields.filter(x=>x[0]==="v1"&&/^[0-9a-f]{64}$/i.test(x[1]||"")).map(x=>x[1]);
  if(times.length!==1||!/^\d{1,12}$/.test(times[0])||signatures.length<1||signatures.length>10)return false;
  const t=Number(times[0]);
  if(Math.abs(Math.floor(now()/1000)-t)>WEBHOOK_TOLERANCE)return false;
  const prefix=utf8(times[0]+"."),message=new Uint8Array(prefix.length+buffer.length);message.set(prefix);message.set(buffer,prefix.length);
  const key=await crypto.subtle.importKey("raw",utf8(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  for(const signature of signatures)if(await crypto.subtle.verify("HMAC",key,fromHex(signature),message))return true;
  return false;
}
async function eventCustomer(stripe,event){
  const obj=event.data?.object;
  // Stripe authenticates the envelope, but every relevant event also has a
  // documented resource type, ID namespace and livemode. Do not journal a
  // syntactically valid signed envelope carrying a mismatched resource.
  const shape=event.type.startsWith("checkout.session.")?["checkout.session","cs"]:
    event.type.startsWith("customer.subscription.")?["subscription","sub"]:
    event.type.startsWith("invoice.")?["invoice","in"]:
    event.type==="charge.dispute.created"?["dispute","du"]:
    event.type==="radar.early_fraud_warning.created"?["radar.early_fraud_warning","issfr"]:
    event.type==="charge.refunded"?["charge","ch"]:null;
  if(!shape||!obj||obj.object!==shape[0]||!id(obj.id,shape[1])||obj.livemode!==event.livemode)throw new BillingFailure(400,"Invalid Stripe event resource");
  if(event.type==="charge.dispute.created"||event.type==="radar.early_fraud_warning.created"){
    const chargeId=valueId(obj.charge);
    if(!id(chargeId,"ch"))throw new BillingFailure(400,"Missing Stripe charge reference");
    const charge=stripe.assertMode(await stripe.call("charges/"+chargeId));
    if(charge.id!==chargeId||charge.object!=="charge")throw new BillingFailure(503,"Charge resolution mismatch");
    return {customer:valueId(charge.customer),resource:obj.id};
  }
  return {customer:valueId(obj.customer),resource:obj.id};
}
export async function serveBillingWebhook(req,env,ledger){
  try{
    const cfg=config(env);
    if(!cfg||env.MODE!=="live")return fail(503,"Billing webhook disabled");
    if(req.method!=="POST")return fail(405,"Method not allowed");
    if(new URL(req.url).origin!==cfg.origin)return fail(403,"Invalid billing origin");
    if(req.headers.get("content-type")?.split(";")[0]!=="application/json")return fail(415,"JSON required");
    const raw=await bounded(req);
    if(!await verifySignature(raw,req.headers.get("stripe-signature"),cfg.secret))return fail(400,"Invalid Stripe signature");
    let event;try{event=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}catch{return fail(400,"Invalid Stripe event");}
    if(!id(event?.id,"evt")||event.object!=="event"||event.livemode!==cfg.live||event.api_version!==STRIPE_VERSION||unix(event.created)===null||typeof event.type!=="string")return fail(400,"Invalid Stripe event environment or version");
    if(!EVENTS.has(event.type))return reply({received:true,ignored:true});
    const {customer,resource}=await eventCustomer(new StripeClient(cfg),event);
    // Unmapped customer events may belong to unrelated products in the Stripe
    // account. No metadata, email lookup or client-provided ID can link a tenant.
    if(!id(customer,"cus"))return reply({received:true,ignored:true});
    const result=check(await ledger().billing({op:"event",mode:cfg.mode,event:event.id,customer,resource,type:event.type,occurred:event.created,fingerprint:await digest(raw)}));
    return reply({received:true,...result});
  }catch(e){return e instanceof BillingFailure?fail(e.status,e.message):fail(503,"Billing receipt unavailable; retry webhook");}
}

// Payout/receiving accounts are not subscription payment methods. Only an
// independently provisioned, operator-verified Stripe Connect account can be
// viewed here. This Worker never receives credentials, creates a Connect
// account, collects KYC, sets a destination or initiates a payout.
function receivingConfig(env){
  if(env.BANK_ACCOUNTS_ENABLED!=="true"||!["sandbox","live"].includes(env.BILLING_MODE)
    ||(env.BILLING_MODE==="live"&&env.BANK_ACCOUNTS_LIVE_ENABLED!=="true")
    ||typeof env.CAPTABLE_HOST!=="string"||!/^[a-z0-9][a-z0-9.-]+[a-z0-9]$/.test(env.CAPTABLE_HOST))return null;
  const key=env.STRIPE_RECEIVING_API_KEY,live=env.BILLING_MODE==="live";
  if(typeof key!=="string"||!key.startsWith("rk_"+(live?"live":"test")+"_")||key.length<20)return null;
  let mapping;try{mapping=JSON.parse(env.STRIPE_RECEIVING_ACCOUNTS||"{}");}catch{return null;}
  if(!mapping||typeof mapping!=="object"||Array.isArray(mapping))return null;
  const entries=Object.entries(mapping);
  if(entries.length>1000||entries.some(([company,account])=>!companyId(company)||!id(account,"acct"))||new Set(entries.map(([,account])=>account)).size!==entries.length)return null;
  const account=Object.hasOwn(mapping,env.COMPANY_ID)?mapping[env.COMPANY_ID]:null;
  if(!account)return null;
  return {account,key,live,mode:env.BILLING_MODE,origin:"https://"+env.CAPTABLE_HOST};
}
export const receivingConfigured=env=>Boolean(receivingConfig(env));
export async function serveBankAccounts(req,env,{actor,role,route}){
  try{
    if(!actor||!privilege(role)||!companyId(env.COMPANY_ID)||env.MODE!=="live")return fail(403,"Bank accounts require a verified company administrator");
    const cfg=receivingConfig(env);
    if(!cfg)return req.method==="GET"&&route==="bank-accounts"?reply({configured:false,mode:null,accounts:[],canManage:false}):fail(503,"Receiving account provider is not configured");
    if(new URL(req.url).origin!==cfg.origin)return fail(403,"Invalid receiving account origin");
    if(!((req.method==="GET"&&route==="bank-accounts")||(req.method==="POST"&&route==="bank-accounts/manage")))return fail(405,"Method not allowed");
    if(req.method==="POST"&&(req.headers.get("origin")!==cfg.origin||req.headers.get("content-type")?.split(";")[0]!=="application/json"))return fail(403,"Invalid receiving account origin or content type");
    const stripe=new StripeClient(cfg);
    const account=await stripe.call("accounts/"+cfg.account);
    // Accounts and external bank accounts do not universally carry a livemode
    // property. The restricted mode-scoped API key and explicit mapping are
    // the authority; never accept a conflicting flag if provided.
    if(account.id!==cfg.account||account.object!=="account"||account.country!==env.COUNTRY||(typeof account.livemode==="boolean"&&account.livemode!==cfg.live))throw new BillingFailure(503,"Receiving account ownership mismatch");
    const dashboard=account.controller?.stripe_dashboard?.type??(account.type==="express"?"express":null);
    const canManage=dashboard==="express";
    if(req.method==="GET"&&route==="bank-accounts"){
      const external=await stripe.call("accounts/"+cfg.account+"/external_accounts",{query:{object:"bank_account",limit:100}});
      if(!list(external))throw new BillingFailure(503,"Invalid receiving account list");
      const accounts=external.data.map(a=>{
        if(!id(a?.id,"ba")||a.object!=="bank_account"||valueId(a.account)!==cfg.account||typeof a.last4!=="string"||!/^\d{4}$/.test(a.last4)||(typeof a.livemode==="boolean"&&a.livemode!==cfg.live))throw new BillingFailure(503,"External account ownership mismatch");
        return {id:a.id,last4:a.last4,bankName:typeof a.bank_name==="string"?a.bank_name.slice(0,150):null,country:a.country,currency:a.currency,status:a.status,primary:Boolean(a.default_for_currency)};
      });
      return reply({configured:true,mode:cfg.mode,accounts,canManage,payoutsEnabled:Boolean(account.payouts_enabled),more:Boolean(external.has_more)});
    }
    const input=await parse(req);
    if(!exact(input,["requestId"])||!requestId(input.requestId))return fail(422,"Invalid management request");
    if(!canManage)return fail(409,"This receiving account is not configured for the Stripe Express Dashboard");
    const link=await stripe.call("accounts/"+cfg.account+"/login_links",{form:{},idem:"captable-bank-"+await digest(cfg.mode+":"+env.COMPANY_ID+":"+input.requestId)});
    const url=hosted(link.url,"connect.stripe.com");
    if(!url||link.object!=="login_link")throw new BillingFailure(503,"Invalid Stripe management link");
    return reply({url});
  }catch(e){return e instanceof BillingFailure?fail(e.status,e.message):fail(503,"Receiving account service is temporarily unavailable");}
}
