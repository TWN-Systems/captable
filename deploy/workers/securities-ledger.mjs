// Company-local record of already authorized historical equity events.
// Not a trade, filing, payment, issuance service or external source verification.
// Field names/enums follow prisma/schema.prisma and original TRPC schemas.
// Decimal and whole-number values use exact strings (no JS float coercion).
import {uuid} from "./companies.mjs";
const field=(name,label,type="text",required=true,extra={})=>({name,label,type,required,...extra});
const select=(n,l,choices)=>field(n,l,"select",true,{choices});
const ref=(n,l,kind,required=true)=>field(n,l,"ref",required,{kind});
const date=(n,l,required=true)=>field(n,l,"date",required);
const units=(n,l,positive=true)=>field(n,l,positive?"positive":"units");
const money=(n,l,required=true)=>field(n,l,"decimal",required);
const evidence=()=>[field("evidenceReference","Approval / source reference"),date("evidenceDate","Source date"),field("evidenceNotes","Supporting evidence notes","textarea",false)];
const relationships=["ADVISOR","BOARD_MEMBER","CONSULTANT","EMPLOYEE","EX_ADVISOR","EX_CONSULTANT","EX_EMPLOYEE","EXECUTIVE","FOUNDER","INVESTOR","NON_US_EMPLOYEE","OFFICER","OTHER"];
const cancelBehaviors=["RETIRE","RETURN_TO_POOL","HOLD_AS_CAPITAL_STOCK","DEFINED_PER_PLAN_SECURITY"];
const op=(label,type,fields)=>({label,type,fields:[...fields,...evidence()]});
export const REGISTER_ACTIONS={
 recordStakeholder:op("Record stakeholder","stakeholder",[field("name","Legal name"),field("email","Email","email"),select("stakeholderType","Stakeholder type",["INDIVIDUAL","INSTITUTION"]),select("currentRelationship","Relationship",relationships),field("institutionName","Institution name","text",false),field("country","Country code","country"),field("streetAddress","Street address","text",false),field("city","City","text",false),field("state","State","text",false),field("zipcode","Postcode","text",false)]),
 recordShareClass:op("Record authorized share class","class",[field("name","Class name"),select("classType","Class type",["COMMON","PREFERRED"]),units("initialSharesAuthorized","Authorized shares"),date("boardApprovalDate","Board approval date"),date("stockholderApprovalDate","Stockholder approval date"),units("votesPerShare","Votes per share",false),money("parValue","Par value"),money("pricePerShare","Price per share"),units("seniority","Seniority",false),select("conversionRights","Conversion rights",["CONVERTS_TO_FUTURE_ROUND","CONVERTS_TO_SHARE_CLASS_ID"]),ref("convertsToShareClassId","Conversion target","classes",false),money("liquidationPreferenceMultiple","Liquidation preference multiple"),money("participationCapMultiple","Participation cap multiple")]),
 recordPlan:op("Record approved equity plan","plan",[field("name","Plan name"),ref("shareClassId","Share class","classes"),date("boardApprovalDate","Board approval date"),date("planEffectiveDate","Plan effective date"),units("initialSharesReserved","Shares reserved"),select("defaultCancellationBehavior","Cancellation behavior",cancelBehaviors),field("comments","Comments","textarea",false)]),
 recordGrant:op("Record approved option grant","grant",[field("grantId","Grant reference"),ref("stakeholderId","Stakeholder","stakeholders"),ref("equityPlanId","Equity plan","plans"),select("type","Grant type",["ISO","NSO","RSU"]),units("quantity","Granted units"),money("exercisePrice","Exercise price"),units("cliffYears","Cliff years",false),units("vestingYears","Vesting years",false),date("issueDate","Grant date"),date("expirationDate","Expiration date"),date("vestingStartDate","Vesting start date"),date("boardApprovalDate","Board approval date"),date("rule144Date","Restriction date",false)]),
 recordIssue:op("Record completed share issue","transaction",[field("certificateId","Certificate reference"),ref("stakeholderId","Stakeholder","stakeholders"),ref("shareClassId","Share class","classes"),units("quantity","Issued shares"),money("pricePerShare","Price per share"),date("effectiveDate","Issue date"),date("boardApprovalDate","Board approval date"),money("capitalContribution","Capital contribution",false),money("ipContribution","IP contribution",false),money("debtCancelled","Debt cancelled",false),money("otherContributions","Other contributions",false)]),
 recordTransfer:op("Record completed share transfer","transaction",[ref("sourceLotId","Source certificate","lots"),ref("stakeholderId","Recipient stakeholder","stakeholders"),field("certificateId","New certificate reference"),units("quantity","Transferred shares"),date("effectiveDate","Transfer date")]),
 recordCancellation:op("Record completed share cancellation","transaction",[ref("sourceLotId","Source certificate","lots"),units("quantity","Cancelled shares"),date("effectiveDate","Cancellation date")]),
 recordExercise:op("Record completed option exercise","transaction",[ref("grantRecordId","Grant","grants"),field("certificateId","New certificate reference"),units("quantity","Exercised options"),units("vestedApprovedQuantity","Total vested and approved units"),date("effectiveDate","Exercise date")]),
};
const MAX=10n**18n-1n, LIMIT=5000;
const fail=(status,error)=>({status,error});
const today=()=>new Date().toISOString().slice(0,10);
const isDate=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
function validate(action,input){
 if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>!action.fields.some(f=>f.name===k)))return fail(422,"Unexpected register field");
 const out={};
 for(const f of action.fields){
  const v=input[f.name];
  if(v===undefined||v===""){if(f.required)return fail(422,"Required: "+f.label);continue}
  if(typeof v!=="string"||v.length>(f.type==="textarea"?4000:256))return fail(422,"Invalid "+f.label);
  let ok;
  switch(f.type){
   case "select":ok=f.choices.includes(v);break;
   case "ref":ok=uuid(v);break;
   case "date":ok=isDate(v);break;
   case "country":ok=/^[A-Z]{2}$/.test(v);break;
   case "email":ok=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);break;
   case "positive":ok=/^[1-9][0-9]{0,17}$/.test(v);break;
   case "units":ok=/^(0|[1-9][0-9]{0,17})$/.test(v);break;
   case "decimal":ok=/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,6})?$/.test(v);break;
   default:ok=Boolean(v.trim());
  }
  if(!ok)return fail(422,"Invalid "+f.label);
  out[f.name]=f.type==="email"?v.toLowerCase():v.trim();
 }
 if(out.evidenceDate>today())return fail(422,"Evidence date cannot be in the future");
 return {data:out};
}
function ensure(db){
 db.exec("CREATE TABLE IF NOT EXISTS securities_entities(id TEXT PRIMARY KEY,kind TEXT NOT NULL,data TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS securities_lots(id TEXT PRIMARY KEY,certificate TEXT NOT NULL UNIQUE,holder TEXT NOT NULL,class_id TEXT NOT NULL,issued TEXT NOT NULL,remaining TEXT NOT NULL,issue_date TEXT NOT NULL,last_date TEXT NOT NULL,data TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS securities_grants(id TEXT PRIMARY KEY,grant_ref TEXT NOT NULL UNIQUE,plan_id TEXT NOT NULL,holder TEXT NOT NULL,quantity TEXT NOT NULL,remaining TEXT NOT NULL,last_date TEXT NOT NULL,data TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS securities_supply(class_id TEXT PRIMARY KEY,gross_issued TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS securities_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,actor TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,action TEXT NOT NULL,effective_date TEXT NOT NULL,recorded_at TEXT NOT NULL,payload TEXT NOT NULL,receipt TEXT NOT NULL,UNIQUE(actor,request_id))");
 db.exec("CREATE TABLE IF NOT EXISTS workspace_audit(event TEXT PRIMARY KEY,record_id TEXT NOT NULL,kind TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,revision INTEGER NOT NULL,happened_at TEXT NOT NULL)");
}
const decodeEntity=r=>r?{id:r.id,...JSON.parse(r.data),actor:r.actor,recordedAt:r.created_at}:null;
const decodeLot=r=>r?{id:r.id,certificateId:r.certificate,stakeholderId:r.holder,shareClassId:r.class_id,quantity:r.issued,remaining:r.remaining,issueDate:r.issue_date,lastDate:r.last_date,...JSON.parse(r.data)}:null;
const decodeGrant=r=>r?{id:r.id,grantId:r.grant_ref,equityPlanId:r.plan_id,stakeholderId:r.holder,quantity:r.quantity,remaining:r.remaining,lastDate:r.last_date,...JSON.parse(r.data)}:null;
const sum=(rows,fn)=>rows.reduce((a,r)=>a+BigInt(fn(r)),0n);
const effective=(d)=>d.effectiveDate||d.issueDate||d.planEffectiveDate||d.stockholderApprovalDate||d.evidenceDate;
function reconcile(db,lots,grants,events,classes){
 const lotMap=new Map(),grantMap=new Map(),gross=new Map(),errors=[];
 for(const event of events){
  for(const delta of event.receipt.lots||[]){
   if((lotMap.get(delta.id)||"0")!==delta.before)errors.push("lot chain mismatch "+delta.id);
   lotMap.set(delta.id,delta.after);
  }
  for(const delta of event.receipt.grants||[]){
   if((grantMap.get(delta.id)||"0")!==delta.before)errors.push("grant chain mismatch "+delta.id);
   grantMap.set(delta.id,delta.after);
  }
  if(event.receipt.issued){const {classId,quantity}=event.receipt.issued;gross.set(classId,(gross.get(classId)||0n)+BigInt(quantity))}
 }
 for(const lot of lots){if(lotMap.get(lot.id)!==lot.remaining)errors.push("lot projection mismatch "+lot.id);lotMap.delete(lot.id)}
 for(const grant of grants){if(grantMap.get(grant.id)!==grant.remaining)errors.push("grant projection mismatch "+grant.id);grantMap.delete(grant.id)}
 if(lotMap.size||grantMap.size)errors.push("journal references missing current records");
 for(const cls of classes){
   const stored=db.exec("SELECT gross_issued FROM securities_supply WHERE class_id=?",cls.id).toArray()[0]?.gross_issued||"0";
   if(BigInt(stored)!==(gross.get(cls.id)||0n)||BigInt(stored)>BigInt(cls.initialSharesAuthorized))errors.push("authorized supply mismatch "+cls.id);
   gross.delete(cls.id);
 }
 if(gross.size)errors.push("journal references missing classes");
 const by=new Map();for(const l of lots)if(BigInt(l.remaining)>0n){const key=l.stakeholderId+":"+l.shareClassId;let v=by.get(key)||{stakeholderId:l.stakeholderId,shareClassId:l.shareClassId,quantity:"0"};v.quantity=(BigInt(v.quantity)+BigInt(l.remaining)).toString();by.set(key,v)}
 return {holdings:[...by.values()],reconciliation:{internalConsistent:errors.length===0,errors,activeShares:sum(lots,l=>l.remaining).toString(),journalEntries:events.length,scope:"Recorded internal events only; external source completeness and legal authorization not verified"}};
}
export function securitiesLedger(store,env,actor,command,snapshot=null){
 const db=store.sql;ensure(db);
 const writeEnabled=env.MODE==="live"&&env.SECURITIES_REGISTER_WRITES==="true";
 const blockedReason=snapshot?.receipt?.shares>0?"Imported ownership snapshot must be reconciled separately before recording new register events":null;
 const entity=(id,kind)=>decodeEntity(db.exec("SELECT * FROM securities_entities WHERE id=? AND kind=?",id,kind).toArray()[0]);
 const entities=kind=>db.exec("SELECT * FROM securities_entities WHERE kind=? ORDER BY created_at,id",kind).toArray().map(decodeEntity);
 const lot=id=>db.exec("SELECT * FROM securities_lots WHERE id=?",id).toArray()[0];
 const grant=id=>db.exec("SELECT * FROM securities_grants WHERE id=?",id).toArray()[0];
 const lots=()=>db.exec("SELECT * FROM securities_lots ORDER BY issue_date,id").toArray().map(decodeLot);
 const grants=()=>db.exec("SELECT * FROM securities_grants ORDER BY id").toArray().map(decodeGrant);
 if(!command){
  const classes=entities("class"),ls=lots(),gs=grants();
  const events=db.exec("SELECT * FROM securities_events ORDER BY seq").toArray().map(r=>({id:r.id,sequence:r.seq,action:r.action,actor:r.actor,effectiveDate:r.effective_date,recordedAt:r.recorded_at,data:JSON.parse(r.payload),receipt:JSON.parse(r.receipt)}));
  return {companyId:env.COMPANY_ID,writeEnabled,blockedReason,stakeholders:entities("stakeholder"),classes,plans:entities("plan"),grants:gs,lots:ls,events,...reconcile(db,ls,gs,events,classes)};
 }
 if(command?.op==="requestStatus"&&uuid(command.requestId)){
  const row=db.exec("SELECT receipt FROM securities_events WHERE actor=? AND request_id=?",actor,command.requestId).toArray()[0];
  return {recorded:Boolean(row),receipt:row?JSON.parse(row.receipt):null};
 }
 if(!writeEnabled)return fail(403,"Register writing is not enabled");
 if(blockedReason)return fail(409,blockedReason);
 if(!command||Object.keys(command).length!==3||!Object.hasOwn(REGISTER_ACTIONS,command.op)||!uuid(command.requestId))return fail(422,"Invalid register command or request ID");
 const action=REGISTER_ACTIONS[command.op],parsed=validate(action,command.fields);
 if(parsed.error)return parsed;
 const d=parsed.data,day=effective(d),fingerprint=JSON.stringify([command.op,d]);
 if(day>today())return fail(422,"Only already completed historical events may be recorded");
 return store.transactionSync(()=>{
  const prior=db.exec("SELECT fingerprint,receipt FROM securities_events WHERE actor=? AND request_id=?",actor,command.requestId).toArray()[0];
  if(prior)return prior.fingerprint===fingerprint?JSON.parse(prior.receipt):fail(409,"Request ID was used for a different register command");
  if(db.exec("SELECT COUNT(*) AS n FROM securities_events").one().n>=LIMIT)return fail(422,"Register event limit reached");
  const now=new Date().toISOString(),id=crypto.randomUUID(),receipt={id,action:command.op,actor,effectiveDate:day,recordedAt:now,lots:[],grants:[]};
  const duplicate=(kind,field,value)=>entities(kind).some(e=>e[field]===value);
  const addEntity=(kind,data)=>db.exec("INSERT INTO securities_entities VALUES(?,?,?,?,?)",id,kind,JSON.stringify(data),actor,now);
  const gross=cid=>BigInt(db.exec("SELECT gross_issued FROM securities_supply WHERE class_id=?",cid).toArray()[0]?.gross_issued||"0");
  const planOutstanding=cid=>entities("plan").filter(p=>p.shareClassId===cid).reduce((n,p)=>{
    const exercised=sum(db.exec("SELECT quantity,remaining FROM securities_grants WHERE plan_id=?",p.id).toArray(),g=>BigInt(g.quantity)-BigInt(g.remaining));
    return n+BigInt(p.initialSharesReserved)-exercised;
  },0n);
  const supply=(cid,qty)=>{const next=gross(cid)+qty;db.exec("INSERT INTO securities_supply VALUES(?,?) ON CONFLICT(class_id) DO UPDATE SET gross_issued=excluded.gross_issued",cid,next.toString());receipt.issued={classId:cid,quantity:qty.toString()}};
  const certificateFree=cert=>!db.exec("SELECT id FROM securities_lots WHERE certificate=?",cert).toArray().length;
  const newLot=(holder,cid,qty,meta)=>{const lid=crypto.randomUUID();db.exec("INSERT INTO securities_lots VALUES(?,?,?,?,?,?,?,?,?)",lid,d.certificateId,holder,cid,qty.toString(),qty.toString(),day,day,JSON.stringify(meta));receipt.lots.push({id:lid,before:"0",after:qty.toString()});return lid};
  const debitLot=(l,qty)=>{const remain=BigInt(l.remaining)-qty;db.exec("UPDATE securities_lots SET remaining=?,last_date=? WHERE id=?",remain.toString(),day,l.id);receipt.lots.push({id:l.id,before:l.remaining,after:remain.toString()})};
  switch(command.op){
   case "recordStakeholder":
    if(d.stakeholderType==="INSTITUTION"&&!d.institutionName)return fail(422,"Institution name required");
    if(duplicate("stakeholder","email",d.email))return fail(409,"Email already registered in this company");
    addEntity("stakeholder",d);receipt.recordId=id;break;
   case "recordShareClass":
    if(d.boardApprovalDate>today()||d.stockholderApprovalDate>today())return fail(422,"Approval dates must be historical");
    if(duplicate("class","name",d.name))return fail(409,"Share class name already recorded");
    if(d.conversionRights==="CONVERTS_TO_SHARE_CLASS_ID"&&!entity(d.convertsToShareClassId,"class"))return fail(422,"Conversion target missing");
    if(d.conversionRights==="CONVERTS_TO_FUTURE_ROUND"&&d.convertsToShareClassId)return fail(422,"Unexpected conversion target");
    addEntity("class",{...d,prefix:d.classType==="COMMON"?"CS":"PS"});receipt.recordId=id;break;
   case "recordPlan":{
    const cls=entity(d.shareClassId,"class");if(!cls)return fail(422,"Share class not recorded");
    if(d.boardApprovalDate>d.planEffectiveDate||d.planEffectiveDate<cls.stockholderApprovalDate||d.planEffectiveDate<cls.boardApprovalDate)return fail(422,"Plan dates conflict with approvals");
    if(gross(cls.id)+planOutstanding(cls.id)+BigInt(d.initialSharesReserved)>BigInt(cls.initialSharesAuthorized))return fail(422,"Insufficient authorized unreserved shares");
    addEntity("plan",d);receipt.recordId=id;break;
   }
   case "recordGrant":{
    const p=entity(d.equityPlanId,"plan");if(!p||!entity(d.stakeholderId,"stakeholder"))return fail(422,"Plan or stakeholder not recorded");
    if(d.issueDate<p.planEffectiveDate||d.boardApprovalDate>d.issueDate||d.vestingStartDate<d.issueDate||d.expirationDate<d.vestingStartDate||BigInt(d.cliffYears)>BigInt(d.vestingYears)||BigInt(d.vestingYears)>100n)return fail(422,"Invalid grant dates or vesting");
    if(db.exec("SELECT id FROM securities_grants WHERE grant_ref=?",d.grantId).toArray().length)return fail(409,"Grant reference already recorded");
    if(sum(db.exec("SELECT quantity FROM securities_grants WHERE plan_id=?",p.id).toArray(),g=>g.quantity)+BigInt(d.quantity)>BigInt(p.initialSharesReserved))return fail(422,"Grant exceeds reserved plan pool");
    db.exec("INSERT INTO securities_grants VALUES(?,?,?,?,?,?,?,?)",id,d.grantId,p.id,d.stakeholderId,d.quantity,d.quantity,d.issueDate,JSON.stringify(Object.fromEntries(Object.entries(d).filter(([k])=>!["grantId","equityPlanId","stakeholderId","quantity"].includes(k)))));
    receipt.recordId=id;receipt.grants.push({id,before:"0",after:d.quantity});break;
   }
   case "recordIssue":{
    const cls=entity(d.shareClassId,"class"),holder=entity(d.stakeholderId,"stakeholder"),qty=BigInt(d.quantity);
    if(!cls||!holder)return fail(422,"Share class or stakeholder not recorded");
    if(day<cls.boardApprovalDate||day<cls.stockholderApprovalDate||d.boardApprovalDate>day)return fail(422,"Issue date conflicts with approvals");
    if(!certificateFree(d.certificateId))return fail(409,"Certificate already recorded");
    if(gross(cls.id)+planOutstanding(cls.id)+qty>BigInt(cls.initialSharesAuthorized))return fail(422,"Issue exceeds authorized unreserved shares");
    supply(cls.id,qty);receipt.recordId=newLot(holder.id,cls.id,qty,{pricePerShare:d.pricePerShare,evidenceReference:d.evidenceReference,origin:"issue"});break;
   }
   case "recordTransfer":
   case "recordCancellation":{
    const l=lot(d.sourceLotId),qty=BigInt(d.quantity);
    if(!l||day<l.last_date||qty>BigInt(l.remaining))return fail(422,"Source certificate/date or available shares invalid");
    if(command.op==="recordTransfer"){
     if(!entity(d.stakeholderId,"stakeholder")||d.stakeholderId===l.holder)return fail(422,"Distinct recorded recipient required");
     if(!certificateFree(d.certificateId))return fail(409,"Certificate already recorded");
     receipt.recordId=newLot(d.stakeholderId,l.class_id,qty,{origin:"transfer",sourceLotId:l.id,evidenceReference:d.evidenceReference});
    }else receipt.recordId=l.id;
    debitLot(l,qty);break;
   }
   case "recordExercise":{
    const g=grant(d.grantRecordId),qty=BigInt(d.quantity);
    if(!g)return fail(422,"Grant not recorded");
    const details=JSON.parse(g.data),p=entity(g.plan_id,"plan"),cls=p&&entity(p.shareClassId,"class");
    if(!p||!cls||details.type==="RSU")return fail(422,"Only recorded option grants may be exercised here");
    const approved=BigInt(d.vestedApprovedQuantity),already=BigInt(g.quantity)-BigInt(g.remaining);
    const cliff=new Date(details.vestingStartDate);cliff.setUTCFullYear(cliff.getUTCFullYear()+Number(details.cliffYears));
    if(day<g.last_date||day<cliff.toISOString().slice(0,10)||day>details.expirationDate||qty>BigInt(g.remaining)||approved>BigInt(g.quantity)||already+qty>approved)return fail(422,"Exercise exceeds approved vested units or grant date range");
    if(!certificateFree(d.certificateId))return fail(409,"Certificate already recorded");
    if(gross(cls.id)+qty>BigInt(cls.initialSharesAuthorized))return fail(422,"Exercise exceeds authorized shares");
    const remain=BigInt(g.remaining)-qty;
    db.exec("UPDATE securities_grants SET remaining=?,last_date=? WHERE id=?",remain.toString(),day,g.id);
    receipt.grants.push({id:g.id,before:g.remaining,after:remain.toString()});
    supply(cls.id,qty);receipt.recordId=newLot(g.holder,cls.id,qty,{origin:"exercise",grantRecordId:g.id,pricePerShare:details.exercisePrice,evidenceReference:d.evidenceReference});break;
   }
   default:return fail(422,"Unsupported register action");
  }
  db.exec("INSERT INTO securities_events(id,actor,request_id,fingerprint,action,effective_date,recorded_at,payload,receipt) VALUES(?,?,?,?,?,?,?,?,?)",id,actor,command.requestId,fingerprint,command.op,day,now,JSON.stringify(d),JSON.stringify(receipt));
  db.exec("INSERT INTO workspace_audit VALUES(?,?,?,?,?,?,?)",id,receipt.recordId||id,"securities-register",actor,command.op,1,now);
  return receipt;
 });
}
