// Separate internal, evidence-backed instrument register. This never issues
// securities, sends a contract, transfers cash, determines legal eligibility,
// or independently verifies an external approval. Terms follow the repository's
// Safe, ConvertibleNote and Investment models. No auto conversion pricing:
/// the upstream repository stores cap/discount/interest terms but supplies no
// executable settlement formula or day-count convention.
import {uuid} from "./companies.mjs";
const bad=(status,error)=>({status,error});
const own=(o,k)=>Object.hasOwn(o,k);
const object=o=>o!==null&&typeof o==="object"&&!Array.isArray(o);
const exact=(o,keys)=>object(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));
const today=()=>new Date().toISOString().slice(0,10);
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const str=(v,n=256)=>typeof v==="string"&&v.trim().length>0&&v.length<=n;
const decimal=v=>typeof v==="string"&&/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,6})?$/.test(v);
const units=v=>typeof v==="string"&&/^[1-9][0-9]{0,17}$/.test(v);
const fixed=v=>{const [a,b=""]=v.split(".");return BigInt(a)*1000000n+BigInt(b.padEnd(6,"0"));};
const format=n=>{const neg=n<0n;if(neg)n=-n;const a=n/1000000n,b=(n%1000000n).toString().padStart(6,"0").replace(/0+$/,"");return (neg?"-":"")+a.toString()+(b?"."+b:"");};
const positive=v=>decimal(v)&&fixed(v)>0n;
const kinds=["safe","note","investment"];
const f=(name,label,type="text",required=true,extra={})=>({name,label,type,required,...extra});
const sel=(n,l,choices,required=true)=>f(n,l,"select",required,{choices});
const money=(n,l,required=true)=>f(n,l,"money",required);
const day=(n,l,required=true)=>f(n,l,"date",required);
const flag=(n,l)=>sel(n,l,["yes","no"]);
const common=[f("reference","Instrument / commitment reference"),f("stakeholderId","Recorded investor","investor"),money("capital","Capital / proposed commitment"),day("issueDate","Proposed or actual issue date"),day("boardApprovalDate","Board approval date"),f("additionalTerms","Additional terms / context","textarea",false)];
const templates=["POST_MONEY_CAP","POST_MONEY_DISCOUNT","POST_MONEY_MFN","POST_MONEY_CAP_WITH_PRO_RATA","POST_MONEY_DISCOUNT_WITH_PRO_RATA","POST_MONEY_MFN_WITH_PRO_RATA","CUSTOM"];
export const FUNDRAISING_FIELDS={
 safe:[...common,sel("type","SAFE type",["PRE_MONEY","POST_MONEY"]),sel("safeTemplate","Template",templates),money("valuationCap","Valuation cap",false),money("discountRate","Discount percent",false),flag("mfn","Most favoured nation"),flag("proRata","Pro rata rights")],
 note:[...common,sel("type","Note type",["NOTE","CCD","OCD"]),money("conversionCap","Conversion cap",false),money("discountRate","Discount percent",false),flag("mfn","Most favoured nation"),day("maturityDate","Recorded maturity date",false),money("interestRate","Annual rate percent",false),sel("interestMethod","Interest method",["SIMPLE","COMPOUND"],false),sel("interestAccrual","Interest accrual",["DAILY","MONTHLY","SEMI_ANNUALLY","ANNUALLY","YEARLY","CONTINUOUSLY"],false),sel("interestPaymentSchedule","Interest schedule",["DEFERRED","PAY_AT_MATURITY"],false)],
 investment:[...common,f("shareClassId","Proposed or recorded share class","class"),f("shares","Proposed or recorded whole shares","units")]
};
const canonicalTerms=(kind,raw)=>{
 const spec=FUNDRAISING_FIELDS[kind];
 if(!object(raw)||!spec||Object.keys(raw).some(k=>!spec.some(x=>x.name===k)))return bad(422,"Unknown term field");
 const out={};
 for(const field of spec){
  const v=raw[field.name];
  if(v===undefined||v===""){if(field.required)return bad(422,"Required: "+field.label);continue}
  const ok=field.type==="select"?field.choices.includes(v):field.type==="money"?decimal(v):field.type==="date"?date(v):field.type==="units"?units(v):["investor","class"].includes(field.type)?uuid(v):str(v,field.type==="textarea"?4000:256);
  if(!ok)return bad(422,"Invalid "+field.label);
  out[field.name]=field.type==="money"?format(fixed(v)):v.trim();
 }
 if(!positive(out.capital))return bad(422,"Capital must be positive");
 for(const cap of ["valuationCap","conversionCap"])if(out[cap]!==undefined&&!positive(out[cap]))return bad(422,"Cap must be positive when recorded");
 if(out.discountRate!==undefined&&fixed(out.discountRate)>100000000n)return bad(422,"Discount percent must be at most 100");
 if(out.boardApprovalDate>out.issueDate)return bad(422,"Approval date cannot follow issue date");
 if(kind==="safe"&&out.safeTemplate!=="CUSTOM"){
   if(out.type!=="POST_MONEY")return bad(422,"Repository standard SAFE templates are post-money");
   const cap=out.safeTemplate.startsWith("POST_MONEY_CAP"),discount=out.safeTemplate.startsWith("POST_MONEY_DISCOUNT"),mfn=out.safeTemplate.startsWith("POST_MONEY_MFN"),pro=out.safeTemplate.endsWith("_WITH_PRO_RATA");
   if(cap!==own(out,"valuationCap")||discount!==own(out,"discountRate")||(out.mfn==="yes")!==mfn||(out.proRata==="yes")!==pro)return bad(422,"Terms do not match the selected standard template");
 }
 if(kind==="note"){
   if(out.maturityDate&&out.maturityDate<out.issueDate)return bad(422,"Maturity cannot precede issue");
   const schedule=["interestMethod","interestAccrual","interestPaymentSchedule"];
   if(out.interestRate!==undefined&&fixed(out.interestRate)>0n&&schedule.some(k=>!own(out,k)))return bad(422,"Record interest method, accrual and payment schedule together");
   if(out.interestRate===undefined&&schedule.some(k=>own(out,k)))return bad(422,"Interest rate is missing");
 }
 return {terms:out};
};
function schema(db){
 db.exec("CREATE TABLE IF NOT EXISTS fundraising_records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,reference TEXT NOT NULL,stakeholder TEXT NOT NULL,state TEXT NOT NULL,revision INTEGER NOT NULL,terms TEXT NOT NULL,effective_date TEXT,recorded_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(kind,reference))");
 db.exec("CREATE TABLE IF NOT EXISTS fundraising_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,record_id TEXT NOT NULL,actor TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,action TEXT NOT NULL,revision INTEGER NOT NULL,event TEXT NOT NULL,result TEXT NOT NULL,recorded_at TEXT NOT NULL,UNIQUE(actor,request_id))");
 db.exec("CREATE INDEX IF NOT EXISTS fundraising_events_record ON fundraising_events(record_id,revision)");
 db.exec("CREATE TABLE IF NOT EXISTS fundraising_issue_links(event_id TEXT PRIMARY KEY,record_id TEXT NOT NULL,action TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS workspace_audit(event TEXT PRIMARY KEY,record_id TEXT NOT NULL,kind TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,revision INTEGER NOT NULL,happened_at TEXT NOT NULL)");
}
const readRows=(db,sql,...args)=>{try{return db.exec(sql,...args).toArray()}catch(e){if(/no such table/i.test(String(e)))return [];throw e}};
const refRows=(db,kind)=>readRows(db,"SELECT id,data FROM securities_entities WHERE kind=? ORDER BY created_at,id",kind).map(r=>({id:r.id,...JSON.parse(r.data)}));
const ref=(db,kind,id)=>{const row=readRows(db,"SELECT id,data FROM securities_entities WHERE id=? AND kind=?",id,kind)[0];return row?{id:row.id,...JSON.parse(row.data)}:null;};
const decode=r=>r?{id:r.id,kind:r.kind,reference:r.reference,stakeholderId:r.stakeholder,state:r.state,revision:r.revision,terms:JSON.parse(r.terms),effectiveDate:r.effective_date,recordedAt:r.recorded_at,updatedAt:r.updated_at}:null;
const list=(db)=>db.exec("SELECT * FROM fundraising_records ORDER BY recorded_at DESC,id LIMIT 2000").toArray().map(decode);
const history=(db,id)=>db.exec("SELECT seq,id,actor,action,revision,event,recorded_at FROM fundraising_events WHERE record_id=? ORDER BY revision",id).toArray().map(r=>({sequence:r.seq,id:r.id,actor:r.actor,action:r.action,revision:r.revision,...JSON.parse(r.event),recordedAt:r.recorded_at}));
function evidence(db,raw,effectiveDate){
 if(!object(raw)||Object.keys(raw).some(k=>!["reference","date","notes","roomId","fileId"].includes(k))||!str(raw.reference,256)||!date(raw.date)||raw.date>today()||!date(effectiveDate)||effectiveDate>today()||raw.date<effectiveDate||(raw.notes!==undefined&&!str(raw.notes,4000)))return bad(422,"Historical effective date and dated evidence are required");
 const result={reference:raw.reference.trim(),date:raw.date,status:"caller_asserted"};
 if(raw.notes!==undefined)result.notes=raw.notes.trim();
 if(raw.roomId!==undefined||raw.fileId!==undefined){
   if(!uuid(raw.roomId)||!uuid(raw.fileId))return bad(422,"Supply both data room and committed file ID");
   const row=readRows(db,"SELECT d.id,d.name,d.digest,d.size,d.committed_at FROM room_documents d JOIN workspace_audit a ON a.event=d.audit_event AND a.record_id=d.id AND a.actor=d.actor AND a.kind='data-rooms' AND a.action='file_uploaded' AND a.revision=1 JOIN workspace_records r ON r.id=d.room AND r.kind='data-rooms' AND r.status!='archived' WHERE d.room=? AND d.id=? AND d.state='committed'",raw.roomId,raw.fileId)[0];
   if(!row)return bad(422,"Committed evidence document not found in this company");
   result.document={roomId:raw.roomId,fileId:raw.fileId,name:row.name,sha256:row.digest,size:row.size,committedAt:row.committed_at};
   result.status="committed_document_receipt"; // does not verify legal contents or signature
 }
 return {evidence:result};
}
function issues(db){
 return readRows(db,"SELECT e.id,e.effective_date,e.payload,e.receipt,l.event_id AS linked_id FROM securities_events e LEFT JOIN fundraising_issue_links l ON l.event_id=e.id WHERE e.action='recordIssue' ORDER BY e.seq LIMIT 5000").map(r=>{
   const p=JSON.parse(r.payload),rr=JSON.parse(r.receipt);
   return {id:r.id,lotId:rr.recordId,certificateId:p.certificateId,stakeholderId:p.stakeholderId,shareClassId:p.shareClassId,quantity:p.quantity,pricePerShare:p.pricePerShare,effectiveDate:r.effective_date,linked:Boolean(r.linked_id)};
 });
}
function issueLink(db,eventId,record,effectiveDate,{investment=false}={}){
 if(!uuid(eventId))return bad(422,"Recorded share issuance event required");
 const row=readRows(db,"SELECT id,effective_date,payload,receipt FROM securities_events WHERE id=? AND action='recordIssue'",eventId)[0];
 if(!row)return bad(422,"Company-local recorded issuance not found");
 const p=JSON.parse(row.payload),rr=JSON.parse(row.receipt);
 if(p.stakeholderId!==record.stakeholderId||row.effective_date!==effectiveDate||!units(p.quantity)||!decimal(p.pricePerShare)||!ref(db,"class",p.shareClassId))return bad(422,"Recorded issuance does not match investor, date or class");
 if(investment&&(p.shareClassId!==record.terms.shareClassId||p.quantity!==record.terms.shares))return bad(422,"Recorded issuance does not match investment terms");
 if(readRows(db,"SELECT event_id FROM fundraising_issue_links WHERE event_id=?",eventId).length)return bad(409,"Issuance event already linked to another recorded instrument");
 const consideration=BigInt(p.quantity)*fixed(p.pricePerShare),difference=consideration-fixed(record.terms.capital);
 return {link:{eventId,lotId:rr.recordId,certificateId:p.certificateId,stakeholderId:p.stakeholderId,shareClassId:p.shareClassId,quantity:p.quantity,pricePerShare:p.pricePerShare,consideration:format(consideration),capital:record.terms.capital,difference:format(difference),scope:"Recorded price × quantity, not a valuation or conversion forecast"}};
}
function summary(records){
 const totals=new Map;
 for(const r of records){
  const key=r.kind+":"+r.state,prior=totals.get(key)||{kind:r.kind,state:r.state,count:0,capital:0n};
  prior.count++;prior.capital+=fixed(r.terms.capital);totals.set(key,prior);
 }
 return [...totals.values()].map(r=>({...r,capital:format(r.capital)}));
}
export function fundraisingRegister(store,env,actor,command=null){
 const db=store.sql;schema(db);
 const writeEnabled=env.MODE==="live"&&env.FUNDRAISING_REGISTER_WRITES==="true";
 const load=id=>decode(db.exec("SELECT * FROM fundraising_records WHERE id=?",id).toArray()[0]);
 if(command===null){
   const records=list(db);
   return {companyId:env.COMPANY_ID,currency:env.CURRENCY,writeEnabled,records,summary:summary(records),investors:refRows(db,"stakeholder").map(({id,name,currentRelationship,stakeholderType})=>({id,name,currentRelationship,stakeholderType})),classes:refRows(db,"class").map(({id,name,classType})=>({id,name,classType})),issues:issues(db),scope:"Internal recorded evidence; no contract execution, transfer, issuance or independently verified legal status"};
 }
 if(command?.op==="history"&&exact(command,["op","id"])&&uuid(command.id))return load(command.id)?{history:history(db,command.id)}:bad(404,"Instrument not found");
 if(command?.op==="requestStatus"&&exact(command,["op","requestId"])&&uuid(command.requestId)){
   const row=db.exec("SELECT result FROM fundraising_events WHERE actor=? AND request_id=?",actor,command.requestId).toArray()[0];
   return {recorded:Boolean(row),result:row?JSON.parse(row.result):null};
 }
 if(!writeEnabled)return bad(403,"Fundraising register writing is not enabled");
 if(!object(command)||!uuid(command.requestId))return bad(422,"Stable request ID required");
 const op=command.op,create=op==="createDraft",change=op==="editDraft"||op==="amend",recordedOps=["commit","recordExecution","amend","cancel","expire","settle"];
 if(!create&&!change&&!recordedOps.includes(op))return bad(422,"Unsupported fundraising action");
 const keys=create?["op","requestId","kind","terms"]:["op","requestId","id","expectedRevision"];
 if(!create){
   if(change)keys.push("terms");
   if(recordedOps.includes(op))keys.push("effectiveDate","evidence");
   if(op==="recordExecution")keys.push("issueEventId");
   if(op==="settle")keys.push("method","issueEventId","cashAmount");
 }
 if(!exact(command,keys)||(!create&&(!uuid(command.id)||!Number.isSafeInteger(command.expectedRevision)||command.expectedRevision<1)))return bad(422,"Invalid action fields or revision");
 // Canonical request identity independent of JSON field order.
 const stable=x=>Array.isArray(x)?x.map(stable):object(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
 const fingerprint=JSON.stringify(stable(command));
 return store.transactionSync(()=>{
   const prior=db.exec("SELECT fingerprint,result FROM fundraising_events WHERE actor=? AND request_id=?",actor,command.requestId).toArray()[0];
   if(prior)return prior.fingerprint===fingerprint?JSON.parse(prior.result):bad(409,"Request ID was used for a different action");
   if(db.exec("SELECT COUNT(*) AS n FROM fundraising_events").one().n>=10000)return bad(422,"Fundraising event capacity reached");
   let existing=create?null:load(command.id),kind=create?command.kind:existing?.kind;
   if(!kinds.includes(kind))return bad(create?422:404,"Instrument not found");
   if(existing&&existing.revision!==command.expectedRevision)return bad(409,"Instrument changed; reload and retry");
   let terms=existing?.terms,state=existing?.state,effectiveDate=existing?.effectiveDate||null,source=null,settlement=null,link=null;
   if(create||change){
     const parsed=canonicalTerms(kind,command.terms);if(parsed.error)return parsed;
     terms=parsed.terms;
     if(!ref(db,"stakeholder",terms.stakeholderId))return bad(422,"Record investor in the company securities register first");
     if(kind==="investment"&&!ref(db,"class",terms.shareClassId))return bad(422,"Recorded share class required");
     if(create&&db.exec("SELECT id FROM fundraising_records WHERE kind=? AND reference=?",kind,terms.reference).toArray().length)return bad(409,"Instrument reference already recorded");
     if(create&&db.exec("SELECT COUNT(*) AS n FROM fundraising_records").one().n>=2000)return bad(422,"Fundraising record capacity reached");
     if(existing&&(existing.reference!==terms.reference||existing.stakeholderId!==terms.stakeholderId))return bad(422,"Instrument reference and investor are immutable; create a separate record");
   }
   if(recordedOps.includes(op)){
     if(effectiveDate&&command.effectiveDate<effectiveDate)return bad(422,"Historical event cannot precede prior recorded event");
     const e=evidence(db,command.evidence,command.effectiveDate);if(e.error)return e;
     source=e.evidence;effectiveDate=command.effectiveDate;
     if(!ref(db,"stakeholder",terms.stakeholderId))return bad(422,"Canonical investor unavailable");
   }
   switch(op){
     case "createDraft":state="draft";break;
     case "editDraft":if(state!=="draft")return bad(409,"Only draft terms can be edited; use evidenced amendment");break;
     case "commit":if(state!=="draft")return bad(409,"Only a draft can record an evidenced commitment");state="committed";break;
     case "recordExecution":
       if(!["draft","committed"].includes(state)||terms.issueDate!==effectiveDate||terms.boardApprovalDate>effectiveDate)return bad(409,"Documented execution must match the recorded issue date and approval");
       if(kind==="investment"){
         const result=issueLink(db,command.issueEventId,existing,effectiveDate,{investment:true});if(result.error)return result;link=result.link;
         if(link.difference!=="0"&&!source.notes)return bad(422,"Explain the consideration difference in the evidence notes");
       }else if(command.issueEventId!=="")return bad(422,"A SAFE or note execution does not itself record share issuance");
       state="active";break;
     case "amend":
       if(state!=="committed"&&(state!=="active"||kind==="investment"))return bad(409,"Only committed terms or active SAFE/note terms can be amended");
       if(state==="active"&&(terms.issueDate!==existing.terms.issueDate||terms.boardApprovalDate!==existing.terms.boardApprovalDate))return bad(422,"Original issue and approval dates remain immutable");
       break;
     case "cancel":
       if(!["draft","committed","active"].includes(state)||(kind==="investment"&&state==="active"))return bad(409,"Cannot cancel this recorded state; ownership changes belong in the securities register");
       state="cancelled";break;
     case "expire":
       if(state!=="active"||kind==="investment")return bad(409,"Only an active SAFE or note may record an evidenced expiry");
       state="expired";break;
     case "settle":
       if(state!=="active"||kind==="investment")return bad(409,"Only active SAFE/note settlement evidence may be recorded");
       if(command.method==="conversion"){
         if(command.cashAmount!=="")return bad(422,"Mixed settlement not supported; do not invent allocation");
         const result=issueLink(db,command.issueEventId,existing,effectiveDate);if(result.error)return result;link=result.link;
         if(link.difference!=="0"&&!source.notes)return bad(422,"Explain the consideration difference in evidence notes");
         settlement={method:"conversion",...link};
       }else if(command.method==="cash"){
         if(command.issueEventId!==""||!positive(command.cashAmount))return bad(422,"Record exact evidenced cash settlement amount; no issuance link");
         settlement={method:"cash",cashAmount:format(fixed(command.cashAmount)),capital:terms.capital,difference:format(fixed(command.cashAmount)-fixed(terms.capital)),scope:"Recorded settlement, no transfer initiated"};
         if(settlement.difference!=="0"&&!source.notes)return bad(422,"Explain the payment difference in evidence notes");
       }else return bad(422,"Unknown settlement method");
       state="settled";break;
   }
   const now=new Date().toISOString(),id=existing?.id||crypto.randomUUID(),revision=(existing?.revision||0)+1,eventId=crypto.randomUUID();
   if(link)db.exec("INSERT INTO fundraising_issue_links VALUES(?,?,?)",link.eventId,id,op);
   if(existing)db.exec("UPDATE fundraising_records SET state=?,revision=?,terms=?,effective_date=?,updated_at=? WHERE id=?",state,revision,JSON.stringify(terms),effectiveDate,now,id);
   else db.exec("INSERT INTO fundraising_records VALUES(?,?,?,?,?,?,?,?,?,?)",id,kind,terms.reference,terms.stakeholderId,state,revision,JSON.stringify(terms),effectiveDate,now,now);
   const event={before:existing?{state:existing.state,terms:existing.terms}:null,after:{state,terms},effectiveDate,evidence:source,issuanceLink:link,settlement};
   const result={record:load(id),receipt:{id:eventId,requestId:command.requestId,actor,action:op,revision,recordedAt:now,...event}};
   db.exec("INSERT INTO fundraising_events(id,record_id,actor,request_id,fingerprint,action,revision,event,result,recorded_at) VALUES(?,?,?,?,?,?,?,?,?,?)",eventId,id,actor,command.requestId,fingerprint,op,revision,JSON.stringify(event),JSON.stringify(result),now);
   db.exec("INSERT INTO workspace_audit VALUES(?,?,?,?,?,?,?)",eventId,id,"fundraise-"+kind,actor,op,revision,now);
   return result;
 });
}
