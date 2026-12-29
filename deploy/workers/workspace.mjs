// Durable company workspace. These are private planning/evidence records, not
// the statutory ownership register or commands to issue/transfer securities.
const f = (name,label,type="text",required=true,extra={}) => ({name,label,type,required,...extra});
const ref = (name,label,kind,required=true) => f(name,label,"reference",required,{kind});
const amount=(name,label,required=true)=>f(name,label,"decimal",required);
const text=(name,label,required=true)=>f(name,label,"textarea",required);
const date=(name,label,required=true)=>f(name,label,"date",required);
const choose=(name,label,choices)=>f(name,label,"select",true,{choices});
const mod=(title,description,fields,extra={})=>({title,description,fields,...extra});
export const MODULES = {
  stakeholders:mod("Stakeholders","Maintain your private stakeholder directory.",[f("name","Name"),choose("type","Type",["Individual","Organisation"]),f("email","Email","email",false),text("notes","Notes",false)]),
  "share-classes":mod("Share classes","Record proposed share class terms. This does not issue shares.",[f("name","Class name"),f("code","Class code"),amount("price","Proposed issue price",false),text("rights","Rights and restrictions",false)]),
  "equity-plans":mod("Equity plans","Prepare incentive plans for review; no grant is issued here.",[f("name","Plan name"),f("pool","Proposed pool size","integer"),ref("shareClass","Share class","share-classes"),date("start","Proposed start",false),text("terms","Plan terms",false)]),
  shares:mod("Shares","Prepare share issue or holding evidence. The verified ownership projection remains separate.",[ref("stakeholder","Stakeholder","stakeholders"),ref("shareClass","Class","share-classes"),f("quantity","Number of shares","integer"),amount("price","Proposed price per share",false),date("effective","Proposed effective date",false),f("certificate","Evidence / certificate reference", "text",false)]),
  options:mod("Options","Prepare grant details against a specific plan.",[ref("stakeholder","Recipient","stakeholders"),ref("plan","Equity plan","equity-plans"),f("quantity","Options","integer"),amount("exercisePrice","Exercise price"),date("grantDate","Proposed grant date",false),text("vesting","Vesting terms",false)]),
  transactions:mod("Transactions","Capture proposed or historical transaction evidence; recording does not transfer shares.",[choose("type","Type",["Issue","Transfer","Cancellation","Exercise","Other"]),ref("stakeholder","Stakeholder","stakeholders"),ref("shareClass","Share class","share-classes",false),f("quantity","Quantity","integer",false),date("effective","Date"),text("evidence","Evidence / terms")]),
  safes:mod("SAFEs","Maintain proposed investment instrument terms.",[ref("investor","Investor","stakeholders"),amount("amount","Amount"),amount("valuationCap","Valuation cap",false),amount("discount","Discount %",false),date("date","Proposed date",false),text("terms","Terms / evidence",false)]),
  "convertible-notes":mod("Convertible notes","Capture proposed note terms without issuing a note.",[ref("investor","Investor","stakeholders"),amount("principal","Principal"),amount("interest","Interest %",false),date("maturity","Maturity date",false),text("terms","Conversion terms",false)]),
  investments:mod("Investments","Maintain potential or evidenced investments separately from share issuance.",[ref("investor","Investor","stakeholders"),amount("amount","Amount"),choose("stage","Stage",["Proposed","Committed","Evidence recorded"]),date("date","Date",false),text("evidence","Source or terms",false)]),
  "data-rooms":mod("Data rooms","Create private data-room records and organise documents; no external sharing is enabled.",[f("name","Room name"),text("description","Description",false)]),
  esign:mod("E-sign","Prepare signature requests; drafts are not electronic signatures and are not sent.",[f("title","Request title"),ref("room","Data room","data-rooms",false),f("recipient","Recipient email","email"),text("instructions","Signing instructions",false)]),
  updates:mod("Company updates","Draft investor and stakeholder updates privately; nothing is emailed.",[f("title","Title"),text("body","Update"),date("date","Date",false)]),
  internal:mod("Internal work","Track company tasks and supporting evidence.",[f("title","Task"),choose("state","State",["Open","In progress","Done"]),date("dueDate","Due date",false),text("notes","Notes",false)]),
  notifications:mod("Notifications","Save personal notification preferences. Delivery is not configured by this Worker.",[choose("frequency","Digest preference",["Off","Daily","Weekly"]),choose("dueDates","Due date reminders",["Off","On"])],{personal:true,singleton:true}),
  profile:mod("Profile","Set your own display preferences, independent of your verified sign-in identity.",[f("displayName","Display name"),f("timezone","Timezone","text",false)],{personal:true,singleton:true}),
  "company-requests":mod("New company workspace","Submit a private provisioning request. It remains pending until a separate company workspace is configured.",[f("name","Legal company name"),f("country","Country code","country"),f("currency","Currency code","currency"),text("purpose","Purpose",false)],{personal:true}),
};
const idOk=(s)=>typeof s==="string"&&/^[0-9a-f-]{36}$/.test(s);
const safe=(v,msg="Invalid input")=>({error:v||msg,status:422});
function validField(field,value) {
  if (value===undefined||value==="") return !field.required;
  if(typeof value!=="string" || value.length>(field.type==="textarea"?4096:256)) return false;
  if(field.type==="country") return /^[A-Z]{2}$/.test(value);
  if(field.type==="currency") return /^[A-Z]{3}$/.test(value);
  if(field.type==="integer") return /^[1-9][0-9]{0,17}$/.test(value);
  if(field.type==="decimal") return /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,6})?$/.test(value);
  if(field.type==="date") return /^\d{4}-\d{2}-\d{2}$/.test(value)&&!isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
  if(field.type==="email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if(field.type==="select") return field.choices.includes(value);
  if(field.type==="reference") return idOk(value);
  return Boolean(value.trim());
}
function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_records(
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, actor TEXT NOT NULL,
    revision INTEGER NOT NULL, fields TEXT NOT NULL, status TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_audit(
    event TEXT PRIMARY KEY, record_id TEXT NOT NULL, kind TEXT NOT NULL,
    actor TEXT NOT NULL, action TEXT NOT NULL, revision INTEGER NOT NULL, happened_at TEXT NOT NULL)`);
  db.exec("CREATE INDEX IF NOT EXISTS workspace_kind ON workspace_records(kind,status,updated_at)");
}
function decode(row) {
 return {id:row.id,revision:row.revision,fields:JSON.parse(row.fields),status:row.status,createdAt:row.created_at,updatedAt:row.updated_at};
}
export function workspace(store,env,actor,kind,command) {
  if(env.MODE!=="live") return {error:"Workspace not live",status:423};
  const db=store.sql; ensure(db);
  if(kind==="reports"&&!command) {
    const counts=db.exec("SELECT kind,COUNT(*) AS count FROM workspace_records WHERE status!='archived' AND kind NOT IN ('profile','notifications','company-requests') GROUP BY kind").toArray();
    return {kind,counts,asOf:new Date().toISOString(),ownershipReconciliation:"not_performed"};
  }
  if(kind==="audits"&&!command) {
    const events=db.exec("SELECT event,record_id,kind,actor,action,revision,happened_at FROM workspace_audit WHERE kind NOT IN ('profile','notifications','company-requests') ORDER BY happened_at DESC,event DESC LIMIT 200").toArray();
    return {kind,events};
  }
  if(!Object.hasOwn(MODULES,kind)) return {error:"Unknown workspace module",status:404};
  const spec=MODULES[kind], scoped=spec.personal;
  const load=(id)=>db.exec("SELECT * FROM workspace_records WHERE kind=? AND id=?"+(scoped?" AND actor=?":""),...(scoped?[kind,id,actor]:[kind,id])).toArray()[0];
  if(!command) {
    const rows=db.exec("SELECT * FROM workspace_records WHERE kind=? AND status!='archived'"+(scoped?" AND actor=?":"")+" ORDER BY updated_at DESC,id LIMIT 1000",...(scoped?[kind,actor]:[kind])).toArray();
    return {kind,records:rows.map(decode),writable:true,fields:spec.fields};
  }
  if(!command||typeof command!=="object"||Array.isArray(command)) return safe("Invalid command");
  const {op,id,expectedRevision,fields}=command;
  if(!["create","update","archive"].includes(op)) return safe("Unknown action");
  const exact=op==="create"?["op","fields"]:op==="update"?["op","id","expectedRevision","fields"]:["op","id","expectedRevision"];
  if(Object.keys(command).length!==exact.length||!exact.every(k=>Object.hasOwn(command,k))) return safe("Invalid command fields");
  if (op!=="create"&&(!idOk(id)||!Number.isSafeInteger(expectedRevision)||expectedRevision<1))return safe("Invalid record or revision");
  if(op!=="archive"){
    if(!fields||typeof fields!=="object"||Array.isArray(fields)||Object.keys(fields).some(k=>!spec.fields.some(f=>f.name===k)))return safe("Unknown record field");
    for(const field of spec.fields) if(!validField(field,fields[field.name]))return safe("Check "+field.label);
  }
  return store.transactionSync(()=>{
    const prior=op==="create"?null:load(id);
    if(op!=="create"&&(!prior||prior.status==="archived"))return {error:"Record not found",status:404};
    if(prior&&prior.revision!==expectedRevision)return {error:"Record changed; reload before saving",status:409};
    if(op==="create"&&spec.singleton&&db.exec("SELECT id FROM workspace_records WHERE kind=? AND actor=? AND status!='archived' LIMIT 1",kind,actor).toArray().length)return {error:"Preferences exist; edit existing record",status:409};
    if(op==="create"&&db.exec("SELECT COUNT(*) AS n FROM workspace_records WHERE kind=? AND status!='archived'",kind).one().n>=1000)return safe("Module capacity reached");
    if(op!=="archive")for(const field of spec.fields)if(field.type==="reference"&&fields[field.name]){
      if(!db.exec("SELECT id FROM workspace_records WHERE kind=? AND id=? AND status!='archived'",field.kind,fields[field.name]).toArray().length)return safe("Choose an existing "+field.label);
    }
    if(op==="archive"){
      if(kind==="data-rooms"&&env.DOCUMENTS)return {error:"Room archive requires the private document retention workflow",status:409};
      // Do not orphan a dependent planning record.
      for(const [other,definition] of Object.entries(MODULES))for(const field of definition.fields)if(field.kind===kind){
        if(db.exec("SELECT id FROM workspace_records WHERE kind=? AND status!='archived' AND json_extract(fields,?)=? LIMIT 1",other,"$."+field.name,id).toArray().length)return {error:"Referenced record; archive dependent drafts first",status:409};
      }
    }
    const now=new Date().toISOString(), rid=prior?.id||crypto.randomUUID(), revision=(prior?.revision||0)+1;
    const status=op==="archive"?"archived":kind==="company-requests"?"pending":"draft";
    const value=op==="archive"?prior.fields:JSON.stringify(fields);
    if(prior)db.exec("UPDATE workspace_records SET revision=?,fields=?,status=?,updated_at=? WHERE id=?",revision,value,status,now,rid);
    else db.exec("INSERT INTO workspace_records VALUES(?,?,?,?,?,?,?,?)",rid,kind,actor,revision,value,status,now,now);
    db.exec("INSERT INTO workspace_audit VALUES(?,?,?,?,?,?,?)",crypto.randomUUID(),rid,kind,actor,op,revision,now);
    return {kind,record:decode(load(rid))};
  });
}

export function auditFile(store,actor,room,file) {
 const db=store.sql;ensure(db);
 return store.transactionSync(()=>{
   if(!db.exec("SELECT id FROM workspace_records WHERE id=? AND kind='data-rooms' AND status!='archived'",room).toArray().length)throw Error("Room not found");
   const now=new Date().toISOString();
   db.exec("INSERT INTO workspace_audit VALUES(?,?,?,?,?,?,?)",crypto.randomUUID(),file,"data-rooms",actor,"file_uploaded",1,now);
   return true;
 });
}
