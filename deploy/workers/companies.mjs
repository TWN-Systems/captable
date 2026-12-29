// A private directory per existing deployment; membership is keyed by the
// verified Access subject, not email, URL, or caller-selected company IDs.
export function directory(store,actor,command){
 const db=store.sql;
 db.exec("CREATE TABLE IF NOT EXISTS companies(id TEXT PRIMARY KEY,name TEXT NOT NULL,country TEXT NOT NULL,currency TEXT NOT NULL,created_at TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS company_members(company_id TEXT NOT NULL,subject TEXT NOT NULL,role TEXT NOT NULL,PRIMARY KEY(company_id,subject))");
 const select="SELECT c.id,c.name,c.country,c.currency,c.created_at,m.role FROM companies c JOIN company_members m ON m.company_id=c.id WHERE m.subject=?";
 if(!command)return {companies:db.exec(select+" ORDER BY c.created_at,c.id",actor).toArray()};
 if(command.op==="get"&&typeof command.id==="string")return db.exec(select+" AND c.id=?",actor,command.id).toArray()[0]||null;
 if(command.op!=="create"||Object.keys(command).length!==4||
  typeof command.name!=="string"||!command.name.trim()||command.name.length>160||
  typeof command.country!=="string"||!/^[A-Z]{2}$/.test(command.country)||
  typeof command.currency!=="string"||!["AUD","USD"].includes(command.currency))
   return {error:"Enter a valid company name, country and supported currency (AUD or USD)",status:422};
 return store.transactionSync(()=>{
  if(db.exec("SELECT COUNT(*) AS n FROM company_members WHERE subject=?",actor).one().n>=25)return {error:"Company workspace limit reached",status:422};
  const id=crypto.randomUUID(),created_at=new Date().toISOString(),name=command.name.trim();
  db.exec("INSERT INTO companies VALUES(?,?,?,?,?)",id,name,command.country,command.currency,created_at);
  db.exec("INSERT INTO company_members VALUES(?,?,?)",id,actor,"owner");
  return {id,name,country:command.country,currency:command.currency,created_at,role:"owner"};
 });
}
