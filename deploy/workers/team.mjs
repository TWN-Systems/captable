// Directory authority: only an already verified, dedicated Access JWT principal
// may be supplied by the Worker. Company membership, invitations and audit are
// committed in the existing directory DO, not in a separate identity database.
import { uuid } from "./companies.mjs";
const emailOf = x => typeof x==="string" && x.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) ? x.toLowerCase() : null;
const subjectOk = x => typeof x==="string" && /^[A-Za-z0-9_-]{1,100}$/.test(x);
const hashOk = x => typeof x==="string" && /^[0-9a-f]{64}$/.test(x);
const err = (status,error) => ({status,error});
const own = (obj, keys) => obj && typeof obj==="object" && !Array.isArray(obj) && Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));
export const roles = Object.freeze({
 owner:{label:"Owner",description:"Manages company records, access, invitations and billing; owner transfer is not available here."},
 editor:{label:"Editor",description:"Reads and edits workspace records, may sign assigned documents; cannot grant access or change billing."},
 viewer:{label:"Viewer",description:"Reads workspace records, may sign assigned documents; cannot edit company records or manage access."},
 signer:{label:"Signer",description:"Can access only their assigned e-signatures and minimal workspace identity; cannot browse company records."}
});
const grantable = role => ["editor","viewer","signer"].includes(role);
function ensure(db){
 db.exec("CREATE TABLE IF NOT EXISTS companies(id TEXT PRIMARY KEY,name TEXT NOT NULL,country TEXT NOT NULL,currency TEXT NOT NULL,created_at TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS company_members(company_id TEXT NOT NULL,subject TEXT NOT NULL,role TEXT NOT NULL,PRIMARY KEY(company_id,subject))");
 db.exec("CREATE TABLE IF NOT EXISTS company_creation_requests(subject TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,company_id TEXT NOT NULL UNIQUE,state TEXT NOT NULL,PRIMARY KEY(subject,request_id))");
 db.exec("CREATE TABLE IF NOT EXISTS team_profiles(company_id TEXT NOT NULL,subject TEXT NOT NULL,email TEXT NOT NULL,title TEXT NOT NULL,joined_at TEXT NOT NULL,grant_id TEXT NOT NULL,PRIMARY KEY(company_id,subject))");
 db.exec("CREATE INDEX IF NOT EXISTS team_profiles_email ON team_profiles(company_id,email)");
 db.exec("CREATE TABLE IF NOT EXISTS team_invites(company_id TEXT NOT NULL,id TEXT NOT NULL,creator TEXT NOT NULL,email TEXT NOT NULL,title TEXT NOT NULL,role TEXT NOT NULL,hash TEXT NOT NULL,state TEXT NOT NULL,expires_at INTEGER NOT NULL,created_at TEXT NOT NULL,claimed_subject TEXT,PRIMARY KEY(company_id,id))");
 db.exec("CREATE UNIQUE INDEX IF NOT EXISTS team_invite_token ON team_invites(company_id,hash)");
 db.exec("CREATE INDEX IF NOT EXISTS team_invite_pending ON team_invites(company_id,email,state,expires_at)");
 db.exec("CREATE TABLE IF NOT EXISTS team_audit(company_id TEXT NOT NULL,id TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL,happened_at TEXT NOT NULL,PRIMARY KEY(company_id,id))");
 db.exec("CREATE INDEX IF NOT EXISTS team_audit_company ON team_audit(company_id,happened_at,id)");
 db.exec("CREATE TABLE IF NOT EXISTS team_notification_reads(company_id TEXT NOT NULL,subject TEXT NOT NULL,event_id TEXT NOT NULL,read_at TEXT NOT NULL,PRIMARY KEY(company_id,subject,event_id))");
}
function ready(db, base, company){
 if(company===base)return true;
 if(!uuid(company))return false;
 return Boolean(db.exec("SELECT 1 FROM companies c WHERE c.id=? AND NOT EXISTS(SELECT 1 FROM company_creation_requests r WHERE r.company_id=c.id AND r.state!='ready')",company).toArray()[0]);
}
function identityOk(identity){return identity && subjectOk(identity.actor) && emailOf(identity.email) && typeof identity.admin==="boolean";}
function memberRole(db,base,company,identity){
 if(!identityOk(identity)||!ready(db,base,company))return null;
 if(company===base&&identity.admin)return "owner";
 const row=db.exec("SELECT role FROM company_members WHERE company_id=? AND subject=?",company,identity.actor).toArray()[0];
 return row && Object.hasOwn(roles,row.role) ? row.role : null;
}
export function teamRole(store,base,company,identity){
 ensure(store.sql);
 return memberRole(store.sql,base,company,identity);
}
export function teamIdentity(store,base,company,identity){
 const db=store.sql;ensure(db);
 const role=memberRole(db,base,company,identity);
 return role?{role,grantId:role==="owner"?null:activeMember(db,company,identity.actor)?.grant_id||null}:null;
}
export function teamAuditRows(store,base,company,identity){
 const db=store.sql;ensure(db);
 if(memberRole(db,base,company,identity)!=="owner")return err(403,"Owner access required");
 return {events:db.exec("SELECT id,actor,action,target,email,role,happened_at FROM team_audit WHERE company_id=? ORDER BY happened_at DESC,id DESC LIMIT 200",company).toArray()};
}
const invitePublic = row => ({id:row.id,email:row.email,title:row.title,role:row.role,status:row.state==="pending"&&row.expires_at<=Date.now()?"expired":row.state,expiresAt:new Date(row.expires_at).toISOString(),createdAt:row.created_at});
function audit(db,company,actor,action,target,email,role){
 db.exec("INSERT INTO team_audit VALUES(?,?,?,?,?,?,?,?)",company,crypto.randomUUID(),actor,action,target,email,role,new Date().toISOString());
}
function activeMember(db,company,subject){
 return db.exec("SELECT m.subject,m.role,p.email,p.title,p.joined_at,p.grant_id FROM company_members m LEFT JOIN team_profiles p ON p.company_id=m.company_id AND p.subject=m.subject WHERE m.company_id=? AND m.subject=?",company,subject).toArray()[0];
}
function activeEmail(db,company,email){
 return Boolean(db.exec("SELECT 1 FROM team_profiles p JOIN company_members m ON m.company_id=p.company_id AND m.subject=p.subject WHERE p.company_id=? AND p.email=?",company,email).toArray()[0]);
}
function validTitle(value){return typeof value==="string"&&value.length<=120&&!/[\u0000-\u001f\u007f]/.test(value);}
function listTeam(db,base,company,identity,role,adminEmails){
 const members=role==="owner"?db.exec("SELECT m.subject,m.role,p.email,p.title,p.joined_at,p.grant_id FROM company_members m LEFT JOIN team_profiles p ON p.company_id=m.company_id AND p.subject=m.subject WHERE m.company_id=? ORDER BY m.role,m.subject LIMIT 500",company).toArray():[activeMember(db,company,identity.actor)].filter(Boolean);
 for(const row of members)if(row.subject===identity.actor)row.email=identity.email;
 const admins=company===base&&role==="owner"?[...new Set(adminEmails.map(emailOf).filter(Boolean))].map(email=>({email,role:"owner",identityAuthority:"Access policy",managedByProvider:true})):[];
 const invites=role==="owner"?db.exec("SELECT * FROM team_invites WHERE company_id=? ORDER BY created_at DESC LIMIT 500",company).toArray().map(invitePublic):[];
 return {role,members,accessAdministrators:admins,invites,roles,manage:role==="owner",delivery:"manual-link"};
}
const messages={
 "member.invited":"A team invitation was created.",
 "member.invite_revoked":"A team invitation was cancelled.",
 "member.accepted":"An invited member joined the workspace.",
 "member.role_changed":"A member's access role was changed.",
 "member.revoked":"A member's workspace access was removed."
};
function notificationRows(db,company,identity,role, q){
 const visibility=role==="owner"?"":" AND a.target=?";
 return db.exec("SELECT a.id,a.action,a.happened_at,r.read_at FROM team_audit a LEFT JOIN team_notification_reads r ON r.company_id=a.company_id AND r.subject=? AND r.event_id=a.id WHERE a.company_id=?"+visibility+(q?" AND a.id=?":"")+" ORDER BY a.happened_at DESC,a.id DESC LIMIT 101",identity.actor,company,...(role==="owner"?[]:[identity.actor]),...(q?[q]:[])).toArray();
}
export function teamOperation(store,base,company,identity,command,adminEmails=[]){
 if(!identityOk(identity))return err(403,"Verified identity required");
 const db=store.sql;ensure(db);
 if(!ready(db,base,company))return err(404,"Company not found");
 const role=memberRole(db,base,company,identity);
 if(command?.op==="accept"){
  if(!own(command,["op","id","tokenHash"])||!uuid(command.id)||!hashOk(command.tokenHash))return err(422,"Invalid invitation");
  return store.transactionSync(()=>{
   const invite=db.exec("SELECT * FROM team_invites WHERE company_id=? AND id=? AND hash=?",company,command.id,command.tokenHash).toArray()[0];
   if(!invite||invite.email!==emailOf(identity.email))return err(404,"Invitation not available");
   if(invite.state==="accepted"&&invite.claimed_subject===identity.actor&&grantable(role)&&activeMember(db,company,identity.actor)?.grant_id===invite.id)return {accepted:true,companyId:company,role};
   if(invite.state!=="pending"||invite.expires_at<=Date.now())return err(410,"Invitation expired or cancelled");
   if(role)return err(409,"This identity already has company access");
   if(activeEmail(db,company,invite.email))return err(409,"This email already has company access");
   if(db.exec("SELECT COUNT(*) AS n FROM company_members WHERE company_id=?",company).one().n>=500)return err(422,"Team capacity reached");
   const now=new Date().toISOString();
   db.exec("INSERT INTO company_members VALUES(?,?,?)",company,identity.actor,invite.role);
   db.exec("INSERT INTO team_profiles VALUES(?,?,?,?,?,?) ON CONFLICT(company_id,subject) DO UPDATE SET email=excluded.email,title=excluded.title,joined_at=excluded.joined_at,grant_id=excluded.grant_id",company,identity.actor,invite.email,invite.title,now,invite.id);
   db.exec("UPDATE team_invites SET state='accepted',claimed_subject=? WHERE company_id=? AND id=?",identity.actor,company,invite.id);
   audit(db,company,identity.actor,"member.accepted",identity.actor,invite.email,invite.role);
   return {accepted:true,companyId:company,role:invite.role};
  });
 }
 if(!role)return err(404,"Company not found");
 if(command?.op==="inbox"){
  const rows=notificationRows(db,company,identity,role);
  return {events:rows.slice(0,100).map(r=>({source:"team",id:r.id,type:r.action,message:messages[r.action]||"Team activity",at:r.happened_at,read:Boolean(r.read_at)})),truncated:rows.length>100};
 }
 if(command?.op==="mark"){
  if(!own(command,["op","eventId","read"])||!uuid(command.eventId)||typeof command.read!=="boolean")return err(422,"Invalid notification");
  return store.transactionSync(()=>{
   if(!notificationRows(db,company,identity,role,command.eventId).length)return err(404,"Notification not found");
   if(command.read)db.exec("INSERT INTO team_notification_reads VALUES(?,?,?,?) ON CONFLICT DO NOTHING",company,identity.actor,command.eventId,new Date().toISOString());
   else db.exec("DELETE FROM team_notification_reads WHERE company_id=? AND subject=? AND event_id=?",company,identity.actor,command.eventId);
   return {ok:true};
  });
 }
 if(!command)return listTeam(db,base,company,identity,role,adminEmails);
 if(command.op==="audit")return teamAuditRows(store,base,company,identity);
 if(role!=="owner")return err(403,"Owner access required");
 if(command.op==="invite"){
  if(!own(command,["op","id","email","title","role","tokenHash"])||!uuid(command.id)||!emailOf(command.email)||!validTitle(command.title)||!grantable(command.role)||!hashOk(command.tokenHash))return err(422,"Enter valid email, role, title and invitation ID");
  const email=emailOf(command.email),title=command.title.trim();
  if(email===emailOf(identity.email)||(company===base&&adminEmails.map(emailOf).includes(email)))return err(409,"Already has company access");
  return store.transactionSync(()=>{
   const prior=db.exec("SELECT * FROM team_invites WHERE company_id=? AND id=?",company,command.id).toArray()[0];
   if(prior){
    if(prior.creator!==identity.actor||prior.email!==email||prior.title!==title||prior.role!==command.role||prior.hash!==command.tokenHash)return err(409,"Invitation ID already used");
    return {invite:invitePublic(prior)};
   }
   if(activeEmail(db,company,email))return err(409,"Already has company access");
   if(db.exec("SELECT 1 FROM team_invites WHERE company_id=? AND email=? AND state='pending' AND expires_at>?",company,email,Date.now()).toArray().length)return err(409,"An active invitation already exists; revoke it before issuing a new link");
   if(db.exec("SELECT 1 FROM team_invites WHERE company_id=? AND hash=?",company,command.tokenHash).toArray().length)return err(409,"Invitation token already used");
   if(db.exec("SELECT COUNT(*) AS n FROM team_invites WHERE company_id=? AND state='pending' AND expires_at>?",company,Date.now()).one().n>=500)return err(422,"Invitation capacity reached");
   const now=new Date().toISOString();
   db.exec("INSERT INTO team_invites VALUES(?,?,?,?,?,?,?,?,?,?,NULL)",company,command.id,identity.actor,email,title,command.role,command.tokenHash,"pending",Date.now()+72*60*60*1000,now);
   audit(db,company,identity.actor,"member.invited",command.id,email,command.role);
   return {invite:invitePublic(db.exec("SELECT * FROM team_invites WHERE company_id=? AND id=?",company,command.id).one())};
  });
 }
 if(command.op==="cancel"){
  if(!own(command,["op","id"])||!uuid(command.id))return err(422,"Invalid invitation");
  return store.transactionSync(()=>{
   const row=db.exec("SELECT * FROM team_invites WHERE company_id=? AND id=?",company,command.id).toArray()[0];
   if(!row)return err(404,"Invitation not found");
   if(row.state==="revoked")return {ok:true};
   if(row.state!=="pending")return err(409,"Invitation already accepted");
   db.exec("UPDATE team_invites SET state='revoked' WHERE company_id=? AND id=?",company,command.id);
   audit(db,company,identity.actor,"member.invite_revoked",row.id,row.email,row.role);
   return {ok:true};
  });
 }
 if(command.op==="setRole"||command.op==="revoke"){
  if(!own(command,command.op==="setRole"?["op","subject","expectedRole","expectedGrantId","role"]:["op","subject","expectedRole","expectedGrantId"])||!subjectOk(command.subject)||!uuid(command.expectedGrantId)||!grantable(command.expectedRole)||(command.op==="setRole"&&!grantable(command.role)))return err(422,"Invalid member change");
  return store.transactionSync(()=>{
   const row=activeMember(db,company,command.subject);
   if(!row){
    if(command.op==="revoke")return {ok:true};
    return err(404,"Member not found");
   }
   if(row.role==="owner")return err(403,"Owner removal or transfer is not supported");
   if(row.grant_id!==command.expectedGrantId)return err(409,"Membership was replaced; reload");
   if(command.op==="setRole"&&row.role===command.role)return {ok:true};
   if(row.role!==command.expectedRole)return err(409,"Member access changed; reload");
   if(command.op==="revoke")db.exec("DELETE FROM company_members WHERE company_id=? AND subject=?",company,command.subject);
   else db.exec("UPDATE company_members SET role=? WHERE company_id=? AND subject=?",command.role,company,command.subject);
   audit(db,company,identity.actor,command.op==="revoke"?"member.revoked":"member.role_changed",command.subject,row.email||"",command.op==="revoke"?row.role:command.role);
   return {ok:true};
  });
 }
 return err(422,"Unknown team operation");
}
export async function tokenHash(token){
 if(typeof token!=="string"||!/^[0-9a-f]{64}$/.test(token))return null;
 return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,"0")).join("");
}
// Non-owner routes use an explicit allowlist. No catch-all mutation grant;
// migration, billing, grant/revoke, legal ledger and audit remain owner-only.
const workspaceKinds=new Set(["stakeholders","share-classes","equity-plans","shares","options","transactions","safes","convertible-notes","investments","data-rooms","internal","reports","profile","notifications"]);
export function canAccessRoute(role,method,path){
 if(role==="owner")return true;
 if(!grantable(role)||!["GET","POST"].includes(method))return false;
 if(method==="GET"&&["/company","/security","/roles","/team"].includes(path))return true;
 if(path==="/notifications"||path==="/settings/profile"||path==="/settings/profile/image")return true;
 if(/^\/signing(?:\/[0-9a-f-]{36}(?:\/(?:document|signed-pdf|pdf-preview))?)?$/.test(path))return true; // assignment/role checks inside signing handler
 if(role==="signer")return false;
 if(path==="/qa-evidence/capability"&&method==="GET"||path==="/qa-evidence"&&method==="POST")return true;
 if(method==="GET"&&["/settings/company","/settings/company/image"].includes(path))return true;
 if(method==="GET"&&/^\/updates(?:\/[0-9a-f-]{36})?$/.test(path))return true;
 if(method==="GET"&&/^\/document-index(?:\/[0-9a-f-]{36}(?:\/pdf-preview)?|\/rooms\/[0-9a-f-]{36})?$/.test(path))return true;
 if(method==="GET"&&["/ownership","/register","/securities/register"].includes(path))return true;
 if(role==="editor"&&method==="GET"&&["/records","/scenarios"].includes(path))return true;
 if(/^\/scenarios\/[A-Za-z0-9_-]{1,100}(?:\/revisions\/[0-9]+)?$/.test(path))return role==="editor"&&(method==="GET"||!path.includes("/revisions/"));
 if(/^\/workspace\/data-rooms\/[0-9a-f-]{36}\/files(?:\/[0-9a-f-]{36})?$/.test(path))return method==="GET"||role==="editor"&&!/\/files\//.test(path);
 const kind=path.match(/^\/workspace\/([a-z-]{1,40})$/)?.[1];
 if(kind&&workspaceKinds.has(kind))return role==="editor"&&(method==="GET"||kind!=="reports")||role==="viewer"&&kind==="data-rooms"&&method==="GET";
 if(role==="editor"&&["/preview","/preview/provenance"].includes(path)&&method==="POST")return true;
 return false;
}

// Router entry points. 'directory' and 'book' are trusted RPC stubs supplied
// by the Worker only after JWT verification, host and audience validation.
const json=(value,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
const send=value=>value?.error?json({error:value.error},value.status):json(value);
const failure=(status,error)=>json({error},status);
async function commandFrom(req,body){
 if(req.method!=="POST")return {error:"Method not allowed",status:405};
 if(req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return {error:"Forbidden",status:403};
 try{return {command:await body(req)}}catch{return {error:"Invalid request",status:400}}
}
export async function serveTeamAccept(req,body,directory,identity,base,admins=[]){
 const parsed=await commandFrom(req,body);
 if(parsed.error)return send(parsed);
 const c=parsed.command;
 if(!own(c,["company","id","token"])||!(c.company==="base"||uuid(c.company))||!uuid(c.id))return failure(422,"Invalid invitation");
 const hash=await tokenHash(c.token);
 if(!hash)return failure(422,"Invalid invitation");
 const company=c.company==="base"?base:c.company;
 const result=await directory.team(base,company,identity,{op:"accept",id:c.id,tokenHash:hash},admins);
 if(result.error)return send(result);
 return json({accepted:true,role:result.role,companyPath:company===base?"/company":"/company/"+company});
}
export const isTeamRoute = path => ["/team","/team/audit","/roles","/security","/notifications"].includes(path);
export async function serveTeamRoute(req,body,path,directory,book,identity,base,company,role,admins=[],grantId=null){
 if(!Object.hasOwn(roles,role))return failure(403,"Company membership required");
 if(req.method==="GET"){
  if(path==="/team"){
   const data=await directory.team(base,company,identity,null,admins);
   return send(data.error?data:{...data,inviteCompany:company===base?"base":company});
  }
  if(path==="/team/audit")return send(await directory.team(base,company,identity,{op:"audit"},admins));
  if(path==="/roles")return json({role,roles,managedBy:"company ownership"});
  if(path==="/security")return json({email:identity.email,role,identityProvider:"Cloudflare Access",authentication:"Delegated to configured identity provider",logoutUrl:"/cdn-cgi/access/logout",managesCredentials:false});
  if(path==="/notifications"){
   const team=await directory.team(base,company,identity,{op:"inbox"},admins);
   if(team.error)return send(team);
   const activity=await book.notifications(identity.actor,role,null,grantId);
   if(activity.error)return send(activity);
   const events=[...team.events,...activity.events].sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));
   return json({...activity,events:events.slice(0,100),truncated:team.truncated||activity.truncated||events.length>100});
  }
 }
 if(req.method!=="POST"||!["/team","/notifications"].includes(path))return failure(405,"Method not allowed");
 const parsed=await commandFrom(req,body);if(parsed.error)return send(parsed);
 const c=parsed.command;
 if(path==="/team"){
  if(!c||!["invite","cancel","setRole","revoke"].includes(c.op))return failure(422,"Unknown team operation");
  return send(await directory.team(base,company,identity,c,admins));
 }
 if(c?.op==="preferences")return send(await book.notifications(identity.actor,role,c,grantId));
 if(!own(c,["op","source","eventId","read"])||c.op!=="mark"||!["team","workspace"].includes(c.source))return failure(422,"Invalid notification");
 const {source,...command}=c;
 return send(source==="team"?await directory.team(base,company,identity,command,admins):await book.notifications(identity.actor,role,command,grantId));
}
