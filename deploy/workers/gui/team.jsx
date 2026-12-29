import {useMemo,useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {request} from "./bridge.jsx";
const field="block w-full rounded-md border bg-background p-2 text-sm";
const button="rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-50";
const primary="rounded-md bg-primary text-primary-foreground px-4 py-2 text-sm font-medium disabled:opacity-50";
const alert=err=>err?<p role="alert" className="rounded border p-3 text-sm">{err.message||String(err)}</p>:null;
const heading=(title,description)=><header><h1 className="text-2xl font-semibold">{title}</h1><p className="text-sm text-muted-foreground mt-1">{description}</p></header>;
const grantable=["editor","viewer","signer"];
const bytes=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,"0")).join("");
const tokenHash=async token=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),v=>v.toString(16).padStart(2,"0")).join("");
const roleName=(data,role)=>data.roles?.[role]?.label||role;
function MemberRow({member,data,mutate,pending}){
 const [role,setRole]=useState(member.role);
 if(!member.grant_id||member.role==="owner")return <tr className="border-b"><td className="p-3">{member.email||"Verified owner"}</td><td className="p-3">{roleName(data,member.role)}</td><td className="p-3 text-sm">Owner</td></tr>;
 const change=()=>mutate({op:"setRole",subject:member.subject,expectedRole:member.role,expectedGrantId:member.grant_id,role});
 return <tr className="border-b"><td className="p-3"><p>{member.email}</p><p className="text-xs text-muted-foreground">{member.title}</p></td><td className="p-3"><label className="sr-only" htmlFor={"role-"+member.subject}>Role for {member.email}</label><select id={"role-"+member.subject} className={field} value={role} onChange={e=>setRole(e.target.value)} disabled={pending}>{grantable.map(r=><option key={r} value={r}>{roleName(data,r)}</option>)}</select></td><td className="p-3"><div className="flex flex-wrap gap-2"><button className={button} disabled={pending||role===member.role} onClick={change}>Save role</button><button className={button} disabled={pending} onClick={()=>{if(window.confirm("Remove this member's workspace access?"))mutate({op:"revoke",subject:member.subject,expectedRole:member.role,expectedGrantId:member.grant_id})}}>Remove access</button></div></td></tr>;
}
export function TeamPage({company}){
 const qc=useQueryClient(),q=useQuery({queryKey:["team",company.clientScope],queryFn:()=>request("team"),enabled:company.live});
 const [email,setEmail]=useState(""),[title,setTitle]=useState(""),[role,setRole]=useState("viewer"),[intent,setIntent]=useState(null),[link,setLink]=useState(null),[copied,setCopied]=useState(false);
 const mutate=useMutation({mutationFn:c=>request("team",c),onSuccess:()=>{qc.invalidateQueries({queryKey:["team"]});qc.invalidateQueries({queryKey:["team-audit"]});qc.invalidateQueries({queryKey:["member-notifications"]})}});
 const invite=useMutation({mutationFn:async()=>{
  const active=intent||{id:crypto.randomUUID(),email,title,role,token:bytes()};
  setIntent(active);
  const result=await request("team",{op:"invite",id:active.id,email:active.email,title:active.title,role:active.role,tokenHash:await tokenHash(active.token)});
  if(result.invite.status!=="pending")throw Error("This invitation is no longer pending");
  const url=new URL("/company/invite",location.origin);url.hash=new URLSearchParams({company:q.data.inviteCompany,id:result.invite.id,token:active.token}).toString();
  return url.href;
 },onSuccess:url=>{setLink(url);setCopied(false);setIntent(null);setEmail("");setTitle("");qc.invalidateQueries({queryKey:["team"]});qc.invalidateQueries({queryKey:["team-audit"]})}});
 const audit=useQuery({queryKey:["team-audit",company.clientScope],queryFn:()=>request("team/audit"),enabled:q.data?.manage===true});
 return <section className="space-y-5">{heading("Team","Manage verified workspace membership and invitations. Sign-in itself remains at the configured identity provider.")}{!company.live?<p>Team management requires a live workspace.</p>:q.isPending?<p>Loading team…</p>:q.error?alert(q.error):<>
 <div className="rounded-lg border p-4"><h2 className="font-semibold">Your membership</h2><p className="text-sm">{company.email} · Verified {q.data.role}</p></div>
 {q.data.manage&&<>
 <div className="rounded-lg border p-4 space-y-3"><h2 className="font-semibold">Invite a member</h2><p className="text-sm text-muted-foreground">Create a one-time, 72-hour invitation link for a verified email address. Email delivery is not configured; share the link privately yourself. The recipient also needs to be admitted by the existing Cloudflare Access policy.</p>
 <form className="grid gap-3 sm:grid-cols-3" onSubmit={e=>{e.preventDefault();invite.mutate()}}>
 <label className="text-sm">Email<input type="email" maxLength={254} required className={field} value={intent?.email??email} disabled={!!intent||invite.isPending} onChange={e=>setEmail(e.target.value)}/></label>
 <label className="text-sm">Title<input className={field} maxLength={120} value={intent?.title??title} disabled={!!intent||invite.isPending} onChange={e=>setTitle(e.target.value)}/></label>
 <label className="text-sm">Role<select className={field} value={intent?.role??role} disabled={!!intent||invite.isPending} onChange={e=>setRole(e.target.value)}>{grantable.map(r=><option key={r} value={r}>{roleName(q.data,r)}</option>)}</select></label>
 <button className={primary} disabled={invite.isPending}>{intent?"Retry same invitation":"Create private invitation"}</button>
 {intent&&!invite.isPending&&<button type="button" className={button} onClick={()=>{setIntent(null);invite.reset();qc.invalidateQueries({queryKey:["team"]})}}>Start another intent</button>}</form>
 {alert(invite.error)}
 {link&&<div className="rounded border p-3 space-y-2" role="status"><p>Invitation created. It has not been sent.</p><label className="text-sm">Private invitation link<input readOnly className={field} value={link} onFocus={e=>e.target.select()}/></label><button type="button" className={button} onClick={async()=>{try{await navigator.clipboard.writeText(link);setCopied(true)}catch{setCopied(false)}}}>{copied?"Copied":"Copy link"}</button><button className={button+" ml-2"} onClick={()=>{setLink(null);setCopied(false)}}>Hide link</button></div>}</div>
 <div className="rounded-lg border p-4 overflow-auto space-y-3"><h2 className="font-semibold">Members</h2><table className="w-full text-sm"><thead><tr className="text-left"><th className="p-3">Identity</th><th className="p-3">Role</th><th className="p-3">Actions</th></tr></thead><tbody>{q.data.accessAdministrators.map(a=><tr key={a.email} className="border-b"><td className="p-3">{a.email}</td><td className="p-3">Administrator</td><td className="p-3">Managed by Access policy</td></tr>)}{q.data.members.map(m=><MemberRow key={m.subject+":"+m.grant_id+":"+m.role} member={m} data={q.data} pending={mutate.isPending} mutate={mutate.mutate}/>)}</tbody></table></div>
 <div className="rounded-lg border p-4 space-y-3"><h2 className="font-semibold">Invitations</h2>{q.data.invites.length===0?<p className="text-sm text-muted-foreground">No invitations created yet.</p>:q.data.invites.map(i=><div className="flex flex-wrap gap-3 justify-between items-center border-b pb-2" key={i.id}><div><p>{i.email}</p><p className="text-sm text-muted-foreground">{roleName(q.data,i.role)} · {i.status} · Expires {new Date(i.expiresAt).toLocaleString()}</p></div>{i.status==="pending"&&<button className={button} disabled={mutate.isPending} onClick={()=>mutate.mutate({op:"cancel",id:i.id})}>Revoke invitation</button>}</div>)}</div>
 {alert(mutate.error)}
 <div className="rounded-lg border p-4 space-y-3"><h2 className="font-semibold">Access audit history</h2>{audit.isPending?<p>Loading history…</p>:audit.error?alert(audit.error):audit.data.events.length===0?<p className="text-sm">No team changes recorded.</p>:audit.data.events.map(e=><p key={e.id} className="border-b pb-2 text-sm">{e.action.replaceAll("."," · ")} · {e.email||e.target} · {e.role} <span className="text-muted-foreground">{new Date(e.happened_at).toLocaleString()}</span></p>)}</div></>}
 </>}</section>;
}
export function RolesPage({company}){
 const q=useQuery({queryKey:["roles",company.clientScope],queryFn:()=>request("roles")});
 return <section className="space-y-4">{heading("Roles and permissions","Fixed least-privilege roles for this workspace. Role changes are made by a company owner from Team.")}{q.isPending?<p>Loading roles…</p>:q.error?alert(q.error):<>{Object.entries(q.data.roles).map(([id,r])=><article className="rounded-lg border p-4" key={id}><h2 className="font-semibold">{r.label}{q.data.role===id?" · Your role":""}</h2><p className="text-sm text-muted-foreground">{r.description}</p></article>)}<a className="underline" href={location.pathname.replace(/\/settings\/roles.*$/,"/settings/team")}>Manage member roles in Team</a></>}</section>;
}
export function SecurityPage({company}){
 const q=useQuery({queryKey:["security",company.clientScope],queryFn:()=>request("security")});
 return <section className="space-y-4">{heading("Security","Your account authentication is provided by the existing Cloudflare Access identity boundary.")}{q.isPending?<p>Loading security settings…</p>:q.error?alert(q.error):<><dl className="rounded border p-4 space-y-3"><div><dt className="text-sm text-muted-foreground">Verified email</dt><dd>{q.data.email}</dd></div><div><dt className="text-sm text-muted-foreground">Identity provider</dt><dd>{q.data.identityProvider}</dd></div><div><dt className="text-sm text-muted-foreground">Workspace role</dt><dd>{q.data.role}</dd></div></dl><p className="text-sm">Passwords, passkeys, multi-factor authentication and session controls are managed at your configured sign-in provider, not stored in this Worker. No local change to these credentials is available here.</p><a className={button} href={q.data.logoutUrl}>Sign out of Cloudflare Access</a></>}</section>;
}
function Preferences({value,save,pending}){
 const [freq,setFreq]=useState(value.frequency),[due,setDue]=useState(value.dueDates),[activity,setActivity]=useState(value.workspaceEvents);
 return <form className="rounded-lg border p-4 space-y-3" onSubmit={e=>{e.preventDefault();save({op:"preferences",frequency:freq,dueDates:due,workspaceEvents:activity})}}><h2 className="font-semibold">Preferences</h2><label className="flex gap-2 items-center"><input type="checkbox" checked={activity} onChange={e=>setActivity(e.target.checked)}/> Include recorded workspace activity</label><label className="text-sm">Digest preference<select className={field} value={freq} onChange={e=>setFreq(e.target.value)}>{["Off","Daily","Weekly"].map(x=><option key={x}>{x}</option>)}</select></label><label className="text-sm">Due-date reminder preference<select className={field} value={due} onChange={e=>setDue(e.target.value)}><option>Off</option><option>On</option></select></label><p className="text-xs text-muted-foreground">Digest and reminder preferences are stored; external or scheduled delivery is not configured.</p><button className={primary} disabled={pending}>Save preferences</button></form>;
}
export function NotificationsPage({company}){
 const qc=useQueryClient();
 const key=["member-notifications",company.clientScope];
 const q=useQuery({queryKey:key,queryFn:()=>request("notifications")});
 const m=useMutation({mutationFn:c=>request("notifications",c),onSuccess:()=>qc.invalidateQueries({queryKey:key})});
 return <section className="space-y-5">{heading("Notifications","Your private notification inbox is based on real workspace and team audit activity.")}{q.isPending?<p>Loading notifications…</p>:q.error?alert(q.error):<><Preferences key={JSON.stringify(q.data.preferences)} value={q.data.preferences} save={m.mutate} pending={m.isPending}/>{alert(m.error)}<div className="rounded-lg border p-4 space-y-3"><h2 className="font-semibold">Inbox <span className="text-sm font-normal">· {q.data.events.filter(e=>!e.read).length} unread in recent activity</span></h2>{q.data.events.length===0?<p className="text-sm text-muted-foreground">No matching recorded activity.</p>:q.data.events.map(e=><article key={e.source+e.id} className="border-b pb-2 flex flex-wrap justify-between gap-2 items-center"><div><p className={e.read?"text-muted-foreground":"font-medium"}>{e.message}</p><p className="text-xs text-muted-foreground">{new Date(e.at).toLocaleString()}</p></div><button className={button} disabled={m.isPending} onClick={()=>m.mutate({op:"mark",source:e.source,eventId:e.id,read:!e.read})}>{e.read?"Mark unread":"Mark read"}</button></article>)}{q.data.truncated&&<p className="text-xs">Showing up to 100 recent events.</p>}</div></>}</section>;
}
export function InvitePage(){
 const details=useMemo(()=>Object.fromEntries(new URLSearchParams(location.hash.slice(1))),[]);
 const valid=details.company&&details.id&&/^[0-9a-f]{64}$/.test(details.token||"");
 const accept=useMutation({mutationFn:()=>request("team/accept",{company:details.company,id:details.id,token:details.token}),onSuccess:r=>location.replace(r.role==="signer"?r.companyPath+"/documents/esign":r.companyPath)});
 return <main className="max-w-xl mx-auto p-6 space-y-4">{heading("Join a private company workspace","Sign in with the exact verified email to which the invitation was issued. Only accept invitations you were expecting.")}{valid?<><button className={primary} disabled={accept.isPending} onClick={()=>accept.mutate()}>{accept.isPending?"Checking invitation…":"Accept invitation"}</button>{alert(accept.error)}</>:<p className="text-sm">No valid invitation link is present. Ask the company owner for a private invitation link.</p>}<a className="block underline text-sm" href="/cdn-cgi/access/logout">Switch signed-in identity</a></main>;
}
