// Private directory. Actor membership and the request reservation are committed
// together; the separate company book is configured before the reservation is ready.
export const uuid = v => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const fail=(status,error)=>({status,error});
function companyShape(v){
 return v&&typeof v.name==="string"&&v.name.trim()&&v.name.length<=160&&
  typeof v.country==="string"&&/^[A-Z]{2}$/.test(v.country)&&["AUD","USD"].includes(v.currency);
}
export function validCompanyConfig(v){return uuid(v?.id)&&companyShape(v);}
export function directory(store,actor,command){
 const db=store.sql;
 db.exec("CREATE TABLE IF NOT EXISTS companies(id TEXT PRIMARY KEY,name TEXT NOT NULL,country TEXT NOT NULL,currency TEXT NOT NULL,created_at TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS company_members(company_id TEXT NOT NULL,subject TEXT NOT NULL,role TEXT NOT NULL,PRIMARY KEY(company_id,subject))");
 db.exec("CREATE TABLE IF NOT EXISTS company_creation_requests(subject TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,company_id TEXT NOT NULL UNIQUE,state TEXT NOT NULL,PRIMARY KEY(subject,request_id))");
 const select="SELECT c.id,c.name,c.country,c.currency,c.created_at,m.role FROM companies c JOIN company_members m ON m.company_id=c.id WHERE m.subject=?";
 const ready=" AND NOT EXISTS(SELECT 1 FROM company_creation_requests a WHERE a.company_id=c.id AND a.state!='ready')";
 // Existing directory rows from an older version had no reservation, and remain
 // available to their explicitly assigned member; do not rewrite them.
 if(!command)return {companies:db.exec(select+ready+" ORDER BY c.created_at,c.id",actor).toArray()};
 if(command.op==="get"&&uuid(command.id))return db.exec(select+ready+" AND c.id=?",actor,command.id).toArray()[0]||null;
 if(command.op==="ready"){
  if(!uuid(command.requestId)||!uuid(command.companyId))return fail(422,"Invalid completion");
  return store.transactionSync(()=>{
   const row=db.exec("SELECT company_id,state FROM company_creation_requests WHERE subject=? AND request_id=?",actor,command.requestId).toArray()[0];
   if(!row||row.company_id!==command.companyId)return fail(404,"Company reservation not found");
   const company=db.exec(select+" AND c.id=?",actor,row.company_id).toArray()[0];
   if(!company)return fail(404,"Company membership not found");
   if(row.state!=="ready")db.exec("UPDATE company_creation_requests SET state='ready' WHERE subject=? AND request_id=?",actor,command.requestId);
   return {company};
  });
 }
 if(command.op!=="create"||Object.keys(command).length!==5||!uuid(command.requestId)||!companyShape(command))
  return fail(422,"Enter a valid company name, country, supported currency (AUD or USD) and request ID");
 const name=command.name.trim(),fingerprint=JSON.stringify([name,command.country,command.currency]);
 return store.transactionSync(()=>{
  const prior=db.exec("SELECT fingerprint,company_id,state FROM company_creation_requests WHERE subject=? AND request_id=?",actor,command.requestId).toArray()[0];
  if(prior){
   if(prior.fingerprint!==fingerprint)return fail(409,"Request ID was used for different company details. Retry the original request or intentionally start another.");
   const company=db.exec(select+" AND c.id=?",actor,prior.company_id).toArray()[0];
   if(!company)return fail(503,"Company reservation is inconsistent");
   return {company,ready:prior.state==="ready"};
  }
  if(db.exec("SELECT COUNT(*) AS n FROM company_members WHERE subject=?",actor).one().n>=25)return fail(422,"Company workspace limit reached");
  const id=crypto.randomUUID(),created_at=new Date().toISOString();
  db.exec("INSERT INTO companies VALUES(?,?,?,?,?)",id,name,command.country,command.currency,created_at);
  db.exec("INSERT INTO company_members VALUES(?,?,?)",id,actor,"owner");
  db.exec("INSERT INTO company_creation_requests VALUES(?,?,?,?,?)",actor,command.requestId,fingerprint,id,"pending");
  return {company:{id,name,country:command.country,currency:command.currency,created_at,role:"owner"},ready:false};
 });
}
