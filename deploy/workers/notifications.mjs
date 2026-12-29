// Personal read-state + preferences live in each company book. The inbox is
// projected from actual recorded workspace audits, not fabricated reminders or
// external delivery claims. Team event history remains in the directory DO.
import { uuid } from "./companies.mjs";
const err=(status,error)=>({status,error});
function ensure(db){
 db.exec("CREATE TABLE IF NOT EXISTS inbox_preferences(subject TEXT PRIMARY KEY,frequency TEXT NOT NULL,due_dates TEXT NOT NULL,workspace_events INTEGER NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS inbox_reads(subject TEXT NOT NULL,event_id TEXT NOT NULL,read_at TEXT NOT NULL,PRIMARY KEY(subject,event_id))");
 db.exec("CREATE TABLE IF NOT EXISTS targeted_inbox(subject TEXT NOT NULL,grant_id TEXT NOT NULL,event_id TEXT NOT NULL,type TEXT NOT NULL,message TEXT NOT NULL,occurred_at TEXT NOT NULL,PRIMARY KEY(subject,grant_id,event_id))");
}
const kinds=new Set(["stakeholders","share-classes","equity-plans","shares","options","transactions","safes","convertible-notes","investments","data-rooms","esign","internal"]);
const labels={"create":"created","update":"updated","archive":"archived","file_uploaded":"uploaded a document"};
function preferences(db,actor){
 const p=db.exec("SELECT frequency,due_dates,workspace_events FROM inbox_preferences WHERE subject=?",actor).toArray()[0];
 if(p)return {frequency:p.frequency,dueDates:p.due_dates,workspaceEvents:Boolean(p.workspace_events)};
 // Read the prior generic preference if it exists; no destructive migration.
 let old;
 if(db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace_records'").toArray().length){
  const row=db.exec("SELECT fields FROM workspace_records WHERE actor=? AND kind='notifications' AND status!='archived' ORDER BY updated_at DESC LIMIT 1",actor).toArray()[0];
  try{old=row&&JSON.parse(row.fields)}catch{}
 }
 return {frequency:["Off","Daily","Weekly"].includes(old?.frequency)?old.frequency:"Off",dueDates:["Off","On"].includes(old?.dueDates)?old.dueDates:"Off",workspaceEvents:true};
}
function rows(db,actor,id){
 if(!db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace_audit'").toArray().length)return [];
 const parameters=[actor,...kinds,...(id?[id]:[])];
 return db.exec("SELECT a.event,a.kind,a.action,a.happened_at,r.read_at FROM workspace_audit a LEFT JOIN inbox_reads r ON a.event=r.event_id AND r.subject=? WHERE a.kind IN ("+[...kinds].map(()=>"?").join(",")+")"+(id?" AND a.event=?":"")+" ORDER BY a.happened_at DESC,a.event DESC LIMIT 101",...parameters).toArray();
}
// Called from the same book transaction as the real publication. No network,
// no independent send and no recipient selection by the untrusted browser.
export function publishInboxEvent(store,{subject,grantId,eventId,type,message,at}){
 if(typeof subject!=="string"||!(/^[A-Za-z0-9_-]{1,100}$/.test(subject))||!(grantId===null||uuid(grantId))||!uuid(eventId)||type!=="update.published"||typeof message!=="string"||message.length>240||!message||typeof at!=="string"||!Number.isFinite(Date.parse(at)))throw Error("Invalid targeted inbox event");
 const db=store.sql;ensure(db);
 const grant=grantId||"owner";
 const prior=db.exec("SELECT * FROM targeted_inbox WHERE subject=? AND grant_id=? AND event_id=?",subject,grant,eventId).toArray()[0];
 if(prior){if(prior.type!==type||prior.message!==message||prior.occurred_at!==at)throw Error("Conflicting inbox event");return;}
 db.exec("INSERT INTO targeted_inbox VALUES(?,?,?,?,?,?)",subject,grant,eventId,type,message,at);
}
function targetedRows(db,actor,role,grantId,id){
 const grant=uuid(grantId)?grantId:role==="owner"?"owner":null;
 if(!grant)return [];
 return db.exec("SELECT t.event_id,t.type,t.message,t.occurred_at,r.read_at FROM targeted_inbox t LEFT JOIN inbox_reads r ON r.subject=t.subject AND r.event_id=t.event_id WHERE t.subject=? AND t.grant_id=?"+(id?" AND t.event_id=?":"")+" ORDER BY t.occurred_at DESC,t.event_id DESC LIMIT 101",actor,grant,...(id?[id]:[])).toArray();
}
export function notifications(store,actor,role,command,grantId=null){
 if(typeof actor!=="string"||!["owner","editor","viewer","signer"].includes(role))return err(403,"Verified member access required");
 const db=store.sql;ensure(db);
 const p=preferences(db,actor);
 if(!command){
  const all=["owner","editor"].includes(role)&&p.workspaceEvents?rows(db,actor):[];
  const target=targetedRows(db,actor,role,grantId);
  const events=[...all.map(r=>({source:"workspace",id:r.event,type:r.kind,message:r.kind.replaceAll("-"," ")+" · "+(labels[r.action]||r.action),at:r.happened_at,read:Boolean(r.read_at)})),...target.map(r=>({source:"workspace",id:r.event_id,type:r.type,message:r.message,at:r.occurred_at,read:Boolean(r.read_at)}))].sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));
  return {preferences:p,events:events.slice(0,100),truncated:events.length>100,externalDelivery:"not_configured"};
 }
 if(command.op==="preferences"){
  if(Object.keys(command).length!==4||!["Off","Daily","Weekly"].includes(command.frequency)||!["Off","On"].includes(command.dueDates)||typeof command.workspaceEvents!=="boolean")return err(422,"Invalid preferences");
  db.exec("INSERT INTO inbox_preferences VALUES(?,?,?,?) ON CONFLICT(subject) DO UPDATE SET frequency=excluded.frequency,due_dates=excluded.due_dates,workspace_events=excluded.workspace_events",actor,command.frequency,command.dueDates,command.workspaceEvents?1:0);
  return {preferences:preferences(db,actor)};
 }
 if(command.op==="mark"){
  if(Object.keys(command).length!==3||!uuid(command.eventId)||typeof command.read!=="boolean")return err(422,"Invalid notification");
  if(!(["owner","editor"].includes(role)&&rows(db,actor,command.eventId).length)&&!targetedRows(db,actor,role,grantId,command.eventId).length)return err(404,"Notification not found");
  return store.transactionSync(()=>{
   if(command.read)db.exec("INSERT INTO inbox_reads VALUES(?,?,?) ON CONFLICT DO NOTHING",actor,command.eventId,new Date().toISOString());
   else db.exec("DELETE FROM inbox_reads WHERE subject=? AND event_id=?",actor,command.eventId);
   return {ok:true};
  });
 }
 return err(422,"Unknown notification operation");
}
