// Explicit, revocable, company-scoped access to the private planning workspace.
// The Access JWT is the credential; this is the application permission grant.
// No securities posting, provider calls, member changes, signature or payment
// operations are admitted through these endpoints.
import {uuid} from "./companies.mjs";
import {workspace} from "./workspace.mjs";
import {providerSourceSchema,observationFields} from "./provider-evidence.mjs";

export const workspaceMcpModes={"/mcp/workspace":"read","/mcp/workspace-draft":"draft"};
const fail=(status,error)=>({status,error});
const validId=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));

export function workspaceMcpConfig(env) {
 const read=env.MCP_WORKSPACE_READ_AUD,draft=env.MCP_WORKSPACE_DRAFT_AUD;
 const legacy=[env.ACCESS_AUD,env.MCP_AUD,env.MCP_DRAFT_AUD].filter(Boolean);
 if(env.MODE!=="live"||env.MCP_WORKSPACE_ENABLED!=="true"||typeof read!=="string"||!read||
    !env.ACCESS_AUD||legacy.includes(read)|| (draft&& (typeof draft!=="string"||legacy.includes(draft)||draft===read)))return null;
 return {read,draft:draft||null};
}
function tables(db){
 db.exec("CREATE TABLE IF NOT EXISTS workspace_mcp_grants(subject TEXT PRIMARY KEY,read_enabled INTEGER NOT NULL,draft_enabled INTEGER NOT NULL,revision INTEGER NOT NULL,updated_at TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS workspace_mcp_grant_receipts(subject TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(subject,request_id))");
 db.exec("CREATE TABLE IF NOT EXISTS workspace_mcp_draft_receipts(subject TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,record_id TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(subject,request_id))");
 db.exec("CREATE INDEX IF NOT EXISTS workspace_mcp_draft_records ON workspace_mcp_draft_receipts(subject,record_id)");
 // Shared immutable workspace audit, identical to workspace.mjs
 db.exec("CREATE TABLE IF NOT EXISTS workspace_audit(event TEXT PRIMARY KEY,record_id TEXT NOT NULL,kind TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,revision INTEGER NOT NULL,happened_at TEXT NOT NULL)");
}
const grantRow=(db,actor)=>db.exec("SELECT * FROM workspace_mcp_grants WHERE subject=?",actor).toArray()[0];
const grantView=r=>({read:Boolean(r?.read_enabled),draft:Boolean(r?.draft_enabled),revision:r?.revision||0,updatedAt:r?.updated_at||null});
const audit=(db,actor,action,revision,now)=>db.exec("INSERT INTO workspace_audit VALUES(?,?,?,?,?,?,?)",crypto.randomUUID(),actor,"developer",actor,action,revision,now);
export function workspaceMcpAllowed(store,env,actor,mode){
 const config=workspaceMcpConfig(env);
 if(!config||!config[mode]||!validId(actor)||!["read","draft"].includes(mode))return false;
 const db=store.sql;tables(db);
 const grant=grantView(grantRow(db,actor));
 return grant[mode]===true;
}
export function workspaceMcpGrant(store,env,actor,command=null){
 if(!validId(actor))return fail(403,"Forbidden");
 const db=store.sql;tables(db);
 const config=workspaceMcpConfig(env);
 const state=()=>({companyId:env.COMPANY_ID,configured:{read:Boolean(config?.read),draft:Boolean(config?.draft)},grant:grantView(grantRow(db,actor)),endpoints:{read:"https://"+env.CAPTABLE_HOST+"/mcp/workspace",draft:"https://"+env.CAPTABLE_HOST+"/mcp/workspace-draft"}});
 if(command===null)return state();
 if(!exact(command,["requestId","expectedRevision","read","draft"])||!uuid(command.requestId)||
    !Number.isSafeInteger(command.expectedRevision)||command.expectedRevision<0||
    typeof command.read!=="boolean"||typeof command.draft!=="boolean")return fail(422,"Invalid grant command");
 // Revocation remains possible during maintenance. Config must be valid to
 // enable a capability. No caller-supplied subject or target company.
 if((command.read&&!config?.read)||(command.draft&&!config?.draft))return fail(423,"Scoped Access capability is not configured");
 const fingerprint=JSON.stringify([command.expectedRevision,command.read,command.draft]);
 return store.transactionSync(()=>{
   const receipt=db.exec("SELECT fingerprint,result FROM workspace_mcp_grant_receipts WHERE subject=? AND request_id=?",actor,command.requestId).toArray()[0];
   if(receipt)return receipt.fingerprint===fingerprint?JSON.parse(receipt.result):fail(409,"Request ID was used for another grant");
   const prior=grantView(grantRow(db,actor));
   if(prior.revision!==command.expectedRevision)return fail(409,"Grant changed; reload and retry");
   const revision=prior.revision+1,now=new Date().toISOString();
   db.exec("INSERT INTO workspace_mcp_grants VALUES(?,?,?,?,?) ON CONFLICT(subject) DO UPDATE SET read_enabled=excluded.read_enabled,draft_enabled=excluded.draft_enabled,revision=excluded.revision,updated_at=excluded.updated_at",actor,command.read?1:0,command.draft?1:0,revision,now);
   audit(db,actor,!command.read&&!command.draft?"access_revoked":"access_changed",revision,now);
   const result=state();
   db.exec("INSERT INTO workspace_mcp_grant_receipts VALUES(?,?,?,?)",actor,command.requestId,fingerprint,JSON.stringify(result));
   return result;
 });
}
const draftKinds=["internal","updates"];
// Bound draft writes to only two non-financial planning modules; edits require
// the same verified actor to have originally created the record via this RPC.
// Reuse the existing workspace validator + audit inside one SQLite transaction
// and store the exact idempotent response in that transaction.
export function workspaceMcpDraft(store,env,actor,args){
 if(!workspaceMcpAllowed(store,env,actor,"draft"))return fail(403,"Forbidden");
 if(!object(args)||!draftKinds.includes(args.kind)||!uuid(args.requestId)||
    typeof args.evidence!=="string"||!args.evidence.trim()||args.evidence.length>1024||
    !object(args.fields)||Object.values(args.fields).some(v=>typeof v!=="string"))return fail(422,"Invalid draft arguments");
 const modifying=Object.hasOwn(args,"id");
 if(!exact(args,modifying?["kind","requestId","evidence","fields","id","expectedRevision"]:["kind","requestId","evidence","fields"])||
    (modifying&&(!uuid(args.id)||!Number.isSafeInteger(args.expectedRevision)||args.expectedRevision<1)))return fail(422,"Invalid draft command");
 const db=store.sql;
 const fingerprint=JSON.stringify([args.kind,args.id||null,args.expectedRevision||null,args.evidence,Object.entries(args.fields).sort(([a],[b])=>a.localeCompare(b))]);
 return store.transactionSync(()=>{
   if(!grantView(grantRow(db,actor)).draft)return fail(403,"Forbidden");
   const prior=db.exec("SELECT fingerprint,result FROM workspace_mcp_draft_receipts WHERE subject=? AND request_id=?",actor,args.requestId).toArray()[0];
   if(prior)return prior.fingerprint===fingerprint?JSON.parse(prior.result):fail(409,"Request ID was used for different draft details");
   if(modifying&&!db.exec("SELECT record_id FROM workspace_mcp_draft_receipts WHERE subject=? AND record_id=? LIMIT 1",actor,args.id).toArray().length)
     return fail(404,"Draft not found for this actor");
   // The underlying workspace function owns schema/reference checks and the
   // audit row. Delegate its inner transaction to the already-open transaction.
   const atomicStore={sql:db,transactionSync:fn=>fn()};
   const command=modifying?{op:"update",id:args.id,expectedRevision:args.expectedRevision,fields:args.fields}:{op:"create",fields:args.fields};
   const result=workspace(atomicStore,env,actor,args.kind,command);
   if(result.error)return result;
   if(result.record?.status!=="draft"||!uuid(result.record.id))throw Error("Draft invariant violated");
   const receipt={requestId:args.requestId,actor,evidence:args.evidence,at:new Date().toISOString(),evidenceStatus:"caller_asserted",scope:"private draft only"};
   const value={...result,receipt};
   db.exec("INSERT INTO workspace_mcp_draft_receipts VALUES(?,?,?,?,?)",actor,args.requestId,fingerprint,result.record.id,JSON.stringify(value));
   return value;
 });
}

const kinds=["stakeholders","share-classes","equity-plans","shares","options","transactions","safes","convertible-notes","investments","data-rooms","esign","updates","internal"];
const id={type:"string",pattern:"^[A-Za-z0-9_-]{1,100}$"},uuidSchema={type:"string",format:"uuid"};
const page={type:"integer",minimum:0,maximum:999},size={type:"integer",minimum:1,maximum:100};
const company={companyId:id},pagination={offset:page,limit:size};
const reads={
 workspace_status:["Read the selected company's status",company],
 list_scenarios:["List selected company's saved planning scenario summaries",{...company,...pagination}],
 read_scenario:["Read selected company's exact saved scenario and recent history",{...company,scenarioId:id}],
 read_scenario_revision:["Read selected company's immutable saved planning revision",{...company,scenarioId:id,revision:{type:"integer",minimum:1,maximum:Number.MAX_SAFE_INTEGER}}],
 read_company_records:["Read selected company's register counts and compliance obligation status, excluding officer contact details",company],
 read_ownership_summary:["Read selected company's imported ownership counts by class; not an ownership reconciler",company],
 read_workspace:["Read one company's existing private draft workspace, with direct contact email excluded",{...company,kind:{type:"string",enum:kinds},...pagination}],
 read_document_receipts:["Read committed private document metadata; no document contents",{...company,roomId:uuidSchema,...pagination}],
 read_reports:["Read planning report counts and non-identifying ownership summary",company],
 read_audits:["Read selected company's recent workspace audit receipts",{...company,...pagination}],
 read_esop_summary:["Read actual equity plan and grant draft counts, without determining legal eligibility",company],
 read_provider_evidence:["List provider evidence requests, caller-asserted observations and direct binding readiness; never reads a provider or confers payment authority",{...company,...pagination}],
 read_securities_register:["Read actual securities ledger counts and reconciliation where configured; no recipient or provenance details",company]
};
const writes={
 create_workspace_draft:["Create a private internal task or company update draft; no external delivery",{...company,kind:{type:"string",enum:draftKinds},requestId:uuidSchema,evidence:{type:"string",minLength:1,maxLength:1024},fields:{type:"object"}}],
 request_provider_evidence:["Create a private work referral for an authorised participating agent to retrieve missing company data; no provider call",{...company,source:providerSourceSchema,requestId:uuidSchema}],
 submit_provider_evidence:["Record a typed, private caller-asserted observation for an active company evidence referral; not ledger or entitlement",{...company,...observationFields}],
 update_workspace_draft:["Edit a draft previously created by this verified actor, using immutable receipt + revision CAS",{...company,kind:{type:"string",enum:draftKinds},requestId:uuidSchema,evidence:{type:"string",minLength:1,maxLength:1024},fields:{type:"object"},id:uuidSchema,expectedRevision:{type:"integer",minimum:1,maximum:Number.MAX_SAFE_INTEGER}}]
};
const pageValid=a=>Number.isSafeInteger(a.offset)&&a.offset>=0&&a.offset<=999&&Number.isSafeInteger(a.limit)&&a.limit>=1&&a.limit<=100;
const paginate=(records,a)=>({records:records.slice(a.offset,a.offset+a.limit),offset:a.offset,limit:a.limit,nextOffset:a.offset+a.limit<records.length?a.offset+a.limit:null,availableCount:records.length});
function redact(row){const fields=Object.fromEntries(Object.entries(row.fields||{}).filter(([key])=>!["email","recipient"].includes(key)));return {id:row.id,revision:row.revision,status:row.status,createdAt:row.createdAt,updatedAt:row.updatedAt,fields};}

// resolve verifies the selected company AND active membership, and returns
// {book,env}; it receives only the verified subject and validated company ID.
export async function serveWorkspaceMcp(req,body,mode,identity,resolve,securitiesConnected=false){
 if(req.method!=="POST")return new Response(null,{status:405,headers:{Allow:"POST"}});
 if(req.headers.get("origin")!==null&&req.headers.get("origin")!==new URL(req.url).origin)return new Response(null,{status:403});
 if(req.headers.get("content-type")?.split(";")[0]!=="application/json")return new Response(null,{status:415});
 let call;try{call=await body(req)}catch{return new Response(null,{status:400})}
 if(!object(call)||call.jsonrpc!=="2.0"||typeof call.method!=="string")return new Response(null,{status:400});
 if(call.id===undefined)return new Response(null,{status:202});
 const reply=(result,error)=>Response.json({jsonrpc:"2.0",id:call.id,result,error},{headers:{"Cache-Control":"private, no-store"}});
 const catalog=mode==="draft"?writes:Object.fromEntries(Object.entries(reads).filter(([k])=>k!=="read_securities_register"||securitiesConnected));
 if(call.method==="initialize")return reply({protocolVersion:["2025-03-26","2025-06-18","2025-11-25"].includes(call.params?.protocolVersion)?call.params.protocolVersion:"2025-11-25",serverInfo:{name:"captable-workspace-"+mode,version:"1.0.0"},capabilities:{tools:{}}});
 if(call.method==="ping")return reply({});
 if(call.method==="tools/list")return reply({tools:Object.entries(catalog).map(([name,[description,properties]])=>({name,description,inputSchema:{type:"object",properties,required:Object.keys(properties),additionalProperties:false},annotations:{readOnlyHint:mode==="read",destructiveHint:false,openWorldHint:false,idempotentHint:mode==="draft"}}))});
 if(call.method!=="tools/call")return reply(undefined,{code:-32601,message:"Method not found"});
 const {name,arguments:a={}}=call.params||{};
 if(typeof name!=="string"||!Object.hasOwn(catalog,name)||!exact(a,Object.keys(catalog[name][1]))||!validId(a.companyId)||
   (Object.hasOwn(a,"offset")&&!pageValid(a))||(name==="read_workspace"&&!kinds.includes(a.kind))||
   (name==="read_document_receipts"&&!uuid(a.roomId))||
   (["read_scenario","read_scenario_revision"].includes(name)&&!validId(a.scenarioId))||
   (name==="read_scenario_revision"&&(!Number.isSafeInteger(a.revision)||a.revision<1)))
   return reply(undefined,{code:-32602,message:"Invalid tool or arguments"});
 const respond=(value,isError=Boolean(value?.error))=>reply({content:[{type:"text",text:JSON.stringify(value)}],isError});
 const scoped=await resolve(a.companyId,identity.actor);
 if(!scoped||!await scoped.book.workspaceMcpAllowed(identity.actor,mode))return respond({error:"Company or capability unavailable",status:404},true);
 const {book,env}=scoped;
 if(mode==="draft"){
   const {companyId,...args}=a;
   if(name==="request_provider_evidence"||name==="submit_provider_evidence")return respond(await book.providerEvidence(identity.actor,name==="request_provider_evidence"?"request":"observe",args));
   return respond(await book.workspaceMcpDraft(identity.actor,args));
 }
 if(name==="read_provider_evidence")return respond(await book.providerEvidence(identity.actor,"list",{offset:a.offset,limit:a.limit}));
 if(name==="workspace_status")return respond({companyId:env.COMPANY_ID,name:env.COMPANY_NAME,country:env.COUNTRY,currency:env.CURRENCY,mode:env.MODE});
 if(name==="list_scenarios"){
   const r=await book.list(); return r.error?respond(r):respond({...paginate(r.scenarios,a),comparisonCompatible:r.comparison_compatible});
 }
 if(name==="read_scenario")return respond(await book.scenario(a.scenarioId,null));
 if(name==="read_scenario_revision")return respond(await book.revision(a.scenarioId,a.revision));
 if(name==="read_company_records"){
   const r=await book.register(identity.actor,null);
   return respond({officers:r.officers.length,identifiers:r.identifiers.length,obligations:r.obligations.map(({title,dueAt,status})=>({title,dueAt,status}))});
 }
 if(name==="read_ownership_summary"){
   const source=await book.snapshot();if(!source)return respond({available:false});
   const totals=new Map();for(const row of source.projection.holdings)totals.set(row.shareClassId,(totals.get(row.shareClassId)||0n)+BigInt(row.quantity));
   return respond({available:true,scope:"imported snapshot",activeShares:source.projection.activeShares,classes:Array.from(totals,([id,n])=>({id,quantity:String(n)}))});
 }
 if(name==="read_workspace"){
   const r=await book.workspace(identity.actor,a.kind,null);
   return r.error?respond(r):respond({kind:a.kind,scope:"draft workspace",...paginate(r.records.map(redact),a)});
 }
 if(name==="read_document_receipts"){
   const r=await book.documentRecords(identity.actor,a.roomId,{op:"list"});
   return r.error?respond(r):respond({roomId:a.roomId,...paginate(r.files,a),storageTruncated:r.truncated});
 }
 if(name==="read_audits"){
   const r=await book.workspace(identity.actor,"audits",null);return r.error?respond(r):respond(paginate(r.events,a));
 }
 if(name==="read_reports"){
   const r=await book.workspace(identity.actor,"reports",null);
   if(r.error)return respond(r);
   const snapshot=r.ownershipSnapshot;
   return respond({counts:r.counts,asOf:r.asOf,ownershipReconciliation:r.ownershipReconciliation,ownershipSnapshot:snapshot?.available?{available:true,activeShares:snapshot.projection?.activeShares,scope:snapshot.scope}:{available:false}});
 }
 if(name==="read_esop_summary"){
   const [plans,options]=await Promise.all([book.workspace(identity.actor,"equity-plans",null),book.workspace(identity.actor,"options",null)]);
   if(plans.error||options.error)return respond(plans.error?plans:options);
   const recorded=scoped.readSecuritiesRegister?await scoped.readSecuritiesRegister(identity.actor):null;
   return respond({draftPlans:plans.records.length,draftOptions:options.records.length,recordedPlans:recorded?.plans?.length??null,recordedGrants:recorded?.grants?.length??null,scope:"Recorded and draft counts separated; no legal eligibility determination"});
 }
 // This callback is supplied only when the actual ledger is integrated.
 if(!scoped.readSecuritiesRegister)return respond({error:"Actual securities register is not connected",status:503});
 const r=await scoped.readSecuritiesRegister(identity.actor);
 if(r.error)return respond(r);
 return respond({companyId:r.companyId,counts:Object.fromEntries(["stakeholders","classes","plans","grants","lots","events","holdings"].map(k=>[k,Array.isArray(r[k])?r[k].length:null])),reconciliation:{internalConsistent:r.reconciliation?.internalConsistent,activeShares:r.reconciliation?.activeShares,journalEntries:r.reconciliation?.journalEntries,scope:r.reconciliation?.scope,errorCount:r.reconciliation?.errors?.length??null}});
}
