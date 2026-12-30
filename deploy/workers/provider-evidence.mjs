// Private agent referrals/observations. These are NOT provider verification,
// billing entitlements, settlement, or ledger entries. No provider call is made.
import {uuid} from "./companies.mjs";
import {billingConfigured,receivingConfigured} from "./billing.mjs";
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fail=(status,error)=>({status,error});
const uint=v=>Number.isSafeInteger(v)&&v>=0;
const digits=v=>typeof v==="string"&&/^(0|[1-9][0-9]{0,29})$/.test(v);
const money=v=>digits(v); // exact minor-unit strings; no floating conversion
const currency=v=>typeof v==="string"&&/^[A-Z]{3}$/.test(v);
const mode=v=>["sandbox","live"].includes(v);
const state=v=>["present","absent"].includes(v);
const blockedReasons=["missing_access","source_unavailable","not_linked","ambiguous_company"];
const n={type:"integer",minimum:0,maximum:Number.MAX_SAFE_INTEGER};
const d={type:"string",pattern:"^(0|[1-9][0-9]{0,29})$"},c={type:"string",pattern:"^[A-Z]{3}$"},m={type:"string",enum:["sandbox","live"]},p={type:"string",enum:["present","absent"]};
export const providerRequirements={
 stripe_billing:{label:"Stripe billing summary",instruction:"Use the authorised Stripe MCP/account for this legal company to retrieve customer presence, subscription count and an unpaid invoice amount in exact minor units. Do not infer a customer mapping from email or report an account-wide amount.",fields:{environment:m,customerState:p,subscriptionCount:n,unpaidInvoiceMinor:d,currency:c},validate:a=>mode(a.environment)&&state(a.customerState)&&uint(a.subscriptionCount)&&money(a.unpaidInvoiceMinor)&&currency(a.currency)&&!(a.customerState==="absent"&&(a.subscriptionCount!==0||a.unpaidInvoiceMinor!=="0"))},
 stripe_receiving:{label:"Stripe receiving-account summary",instruction:"Use the authorised payment provider account for this legal company to inspect linked account presence and count of receiving accounts; do not copy account numbers, personal details or bank credentials.",fields:{environment:m,accountState:p,externalAccountCount:n},validate:a=>mode(a.environment)&&state(a.accountState)&&uint(a.externalAccountCount)&&!(a.accountState==="absent"&&a.externalAccountCount!==0)},
 opsfold_finance:{label:"Opsfold finance-source summary",instruction:"Read the independently authorised Opsfold finance state for this company and capture the exact reported issued shares and valuation in AUD minor units. If source precision or company identity is ambiguous, return blocked; do not treat it as the legal register.",fields:{currency:{type:"string",const:"AUD"},issuedShares:d,valuationMinor:d},validate:a=>a.currency==="AUD"&&digits(a.issuedShares)&&money(a.valuationMinor)},
 opsfold_stakeholders:{label:"Opsfold stakeholder-source count",instruction:"Read the authorised company-scoped stakeholder source; record only observed count and whether the response is partial. Do not include stakeholder identities or contact details.",fields:{recordCount:n,partial:{type:"boolean"}},validate:a=>uint(a.recordCount)&&typeof a.partial==="boolean"}
};
export const sourceNames=Object.keys(providerRequirements);
export const providerSourceSchema={type:"string",enum:sourceNames};
const refSchema={type:"string",pattern:"^(artifact|receipt):[0-9a-f-]{36}$"};
export const observationSchema={type:"object",description:"Exact fields for the request source, or a blocked reason. See read_provider_evidence requirements.",oneOf:[...Object.values(providerRequirements).map(x=>({type:"object",properties:x.fields,required:Object.keys(x.fields),additionalProperties:false})),{type:"object",properties:{reason:{type:"string",enum:blockedReasons}},required:["reason"],additionalProperties:false}]};
export const observationFields={requestRecordId:{type:"string",format:"uuid"},requestId:{type:"string",format:"uuid"},status:{type:"string",enum:["observed","blocked"]},observedAt:{type:"string",format:"date-time"},evidenceRef:refSchema,facts:observationSchema};
const originConfigured=env=>{if(typeof env.OPSFOLD?.fetch==="function")return true;if(!env.OPSFOLD_URL||!env.OPSFOLD_TOKEN)return false;try{const u=new URL(env.OPSFOLD_URL);return u.protocol==="https:"&&!u.username&&!u.password&&u.pathname==="/"&&!u.search&&!u.hash}catch{return false}};
const opsfoldLinked=env=>env.OPSFOLD_LOCAL_COMPANY_ID===env.COMPANY_ID&&typeof env.OPSFOLD_COMPANY_ID==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(env.OPSFOLD_COMPANY_ID);
const status=env=>Object.fromEntries(sourceNames.map(source=>[source,{...Object.fromEntries(Object.entries(providerRequirements[source]).filter(([k])=>k!=="validate")),directBinding:source==="stripe_billing"?(billingConfigured(env)?"configured":"not_configured"):source==="stripe_receiving"?(receivingConfigured(env)?"configured":"not_configured"):!opsfoldLinked(env)?"not_linked":originConfigured(env)?"configured":"not_configured",authority:"not_probed"}]));
function tables(db){db.exec("CREATE TABLE IF NOT EXISTS provider_evidence_records(record_id TEXT PRIMARY KEY,kind TEXT NOT NULL,source TEXT NOT NULL,request_record_id TEXT,actor TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(actor,request_id)); CREATE INDEX IF NOT EXISTS provider_evidence_parent ON provider_evidence_records(request_record_id,created_at,record_id)")}
const validTime=v=>typeof v==="string"&&v.length===24&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v&&Date.parse(v)<=Date.now()+300000;
const validRef=v=>typeof v==="string"&&/^(artifact|receipt):/.test(v)&&uuid(v.slice(v.indexOf(":")+1));
const canonical=o=>Object.fromEntries(Object.entries(o).sort(([a],[b])=>a.localeCompare(b)));
export function providerEvidence(store,env,actor,op,args,allowed,draft){
 const mode=op==="list"?"read":"draft";if(!allowed(store,env,actor,mode))return fail(403,"Forbidden");
 const db=store.sql;tables(db);
 if(op==="list"){
   if(!exact(args,["offset","limit"])||!uint(args.offset)||args.offset>999||!uint(args.limit)||args.limit<1||args.limit>100)return fail(422,"Invalid page");
   const rows=db.exec("SELECT body FROM provider_evidence_records ORDER BY created_at DESC,record_id DESC LIMIT ? OFFSET ?",args.limit+1,args.offset).toArray();
   return {companyId:env.COMPANY_ID,requirements:status(env),records:rows.slice(0,args.limit).map(r=>JSON.parse(r.body)),nextOffset:rows.length>args.limit?args.offset+args.limit:null,scope:"Private caller-asserted provider evidence; not verified source, entitlement or ledger"};
 }
 if(op!=="request"&&op!=="observe")return fail(422,"Invalid operation");
 if(op==="request"&&(!exact(args,["source","requestId"])||!sourceNames.includes(args.source)||!uuid(args.requestId)))return fail(422,"Invalid source referral");
 if(op==="observe"&&(!exact(args,Object.keys(observationFields))||!uuid(args.requestRecordId)||!uuid(args.requestId)||!["observed","blocked"].includes(args.status)||!validTime(args.observedAt)||!validRef(args.evidenceRef)||!object(args.facts)))return fail(422,"Invalid observation");
 const fingerprint=JSON.stringify([op,canonical({...args,...(op==="observe"?{facts:canonical(args.facts)}:{})})]);
 return store.transactionSync(()=>{
   if(!allowed(store,env,actor,"draft"))return fail(403,"Forbidden");
   const prior=db.exec("SELECT fingerprint,body FROM provider_evidence_records WHERE actor=? AND request_id=?",actor,args.requestId).toArray()[0];
   if(prior)return prior.fingerprint===fingerprint?JSON.parse(prior.body):fail(409,"Request ID was used for different provider evidence");
   if(db.exec("SELECT 1 FROM workspace_mcp_draft_receipts WHERE subject=? AND request_id=?",actor,args.requestId).toArray().length)return fail(409,"Request ID was already used by generic draft");
   let source=args.source,parent=null;
   if(op==="observe"){
     parent=db.exec("SELECT source FROM provider_evidence_records WHERE record_id=? AND kind='request'",args.requestRecordId).toArray()[0];
     if(!parent||!db.exec("SELECT 1 FROM workspace_records WHERE id=? AND kind='internal' AND status!='archived'",args.requestRecordId).toArray().length)return fail(404,"Active evidence request not found");
     source=parent.source;
     const schema=providerRequirements[source],valid=args.status==="observed"?exact(args.facts,Object.keys(schema.fields))&&schema.validate(args.facts):exact(args.facts,["reason"])&&blockedReasons.includes(args.facts.reason);
     if(!valid)return fail(422,"Invalid facts for requested provider source");
   }
   const requirement=providerRequirements[source],evidence=op==="request"?"Provider evidence referral: "+source:args.evidenceRef;
   const notes=op==="request"?requirement.instruction+" This is a private referral, not a provider connection.":JSON.stringify({requestRecordId:args.requestRecordId,source,status:args.status,observedAt:args.observedAt,evidenceRef:args.evidenceRef,facts:canonical(args.facts),verification:"caller_asserted"});
   const atomic={sql:db,transactionSync:fn=>fn()};
   const result=draft(atomic,env,actor,{kind:"internal",requestId:args.requestId,evidence,fields:{title:op==="request"?"Evidence needed: "+requirement.label:"Unverified observation: "+requirement.label,state:"Open",notes}});
   if(result.error)return result;
   // Prevent generic draft receipts from being reclassified into evidence.
   if(!result.record||result.record.status!=="draft"||!uuid(result.record.id))throw Error("Provider draft invariant");
   const record={kind:op==="request"?"request":"observation",recordId:result.record.id,companyId:env.COMPANY_ID,source,actor,requestId:args.requestId,createdAt:result.receipt.at,...(op==="observe"?{requestRecordId:args.requestRecordId,status:args.status,observedAt:args.observedAt,evidenceRef:args.evidenceRef,facts:canonical(args.facts)}:{}),verification:"caller_asserted",authority:"none"};
   db.exec("INSERT INTO provider_evidence_records VALUES(?,?,?,?,?,?,?,?,?)",record.recordId,record.kind,source,args.requestRecordId??null,actor,args.requestId,fingerprint,JSON.stringify(record),record.createdAt);
   return record;
 });
}
