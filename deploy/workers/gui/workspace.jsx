import { useEffect, useState } from "react";
import { useQuery, useQueries, useMutation, useQueryClient } from "@tanstack/react-query";
import { MODULES } from "../workspace.mjs";
import { request } from "./bridge.jsx";

const fieldClass="rounded-md border bg-background px-3 py-2 w-full";
const companyPrefix=()=>location.pathname.match(/^\/company\/[0-9a-f-]{36}(?:\/|$)/)?.[0]?.replace(/\/$/,"")||"/company";
const apiPrefix=()=>{const id=location.pathname.match(/^\/company\/([0-9a-f-]{36})(?:\/|$)/)?.[1];return "/api/captable/v1/"+(id?"company/"+id+"/":"");};
const buttonClass="rounded-md border px-3 py-2 font-medium";
const primaryClass="rounded-md bg-primary text-primary-foreground px-4 py-2 font-medium disabled:opacity-50";
const title=(record)=>record.fields.name||record.fields.title||record.fields.displayName||Object.values(record.fields)[0]||"Record";
const fmt=(value)=>String(value??"—");
function heading(title,description){return <header className="space-y-2 mb-6"><h1 className="text-2xl font-semibold">{title}</h1><p className="text-sm text-muted-foreground">{description}</p></header>}
function useWorkspace(kind){return useQuery({queryKey:["workspace",kind],queryFn:()=>request("workspace/"+kind)})}
function download(name,data){const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name+".json";a.click();URL.revokeObjectURL(url)}
export function Module({kind,company,embedded=false}) {
  const spec=MODULES[kind], qc=useQueryClient(), editable=company.live&&!["viewer","signer"].includes(company.memberPolicy);
  const q=useWorkspace(kind);
  const refs=spec.fields.filter(f=>f.type==="reference");
  const referenced=useQueries({queries:refs.map(f=>({queryKey:["workspace",f.kind],queryFn:()=>request("workspace/"+f.kind)}))});
  const references=Object.fromEntries(refs.map((f,i)=>[f.name,referenced[i].data?.records||[]]));
  const lookup=(f,v)=>references[f.name]?.find(row=>row.id===v);
  const [current,setCurrent]=useState(null),[fields,setFields]=useState({}),[open,setOpen]=useState(false),[archiving,setArchiving]=useState(null);
  const [message,setMessage]=useState("");
  const records=q.data?.records||[];
  const edit=(row=null)=>{setCurrent(row);setFields(row?{...row.fields}:Object.fromEntries(spec.fields.map(f=>[f.name,f.type==="select"?f.choices[0]:""])));setOpen(true);setMessage("")};
  const mutation=useMutation({mutationFn:(cmd)=>request("workspace/"+kind,cmd),onSuccess:()=>{qc.invalidateQueries({queryKey:["workspace"]});setOpen(false);setArchiving(null);setMessage(kind==="company-requests"?"Provisioning request added. Status: pending.":"Saved.");},onError:e=>setMessage(e.message)});
  useEffect(()=>{setOpen(false);setCurrent(null);setMessage("");setArchiving(null)},[kind]);
  const save=e=>{e.preventDefault();const next=Object.fromEntries(spec.fields.filter(f=>fields[f.name]!==undefined&&fields[f.name]!=="").map(f=>[f.name,fields[f.name]]));mutation.mutate(current?{op:"update",id:current.id,expectedRevision:current.revision,fields:next}:{op:"create",fields:next})};
  return <section className="max-w-5xl mx-auto space-y-4">
    {embedded?<header className="space-y-2 mb-6"><h2 className="text-xl font-semibold">{spec.title} planning drafts</h2><p className="text-sm text-muted-foreground">{spec.description}</p></header>:heading(spec.title,spec.description)}
    {!company.live?<p role="status" className="rounded-md border p-4">Workspace is not live. Saving is disabled.</p>:null}
    {q.isLoading?<p role="status">Loading records…</p>:q.error?<p role="alert" className="rounded border p-3">{q.error.message}</p>:<>
    <div className="flex flex-wrap justify-between gap-2 items-center"><p className="text-sm text-muted-foreground">{records.length} {records.length===1?"record":"records"}</p><div className="flex gap-2">{records.length>0&&<button className={buttonClass} onClick={()=>download(kind,records)}>Export JSON</button>}{!spec.singleton||!records.length?<button className={primaryClass} disabled={!editable||open} onClick={()=>edit()}>{kind==="company-requests"?"Request workspace":spec.singleton?"Set preferences":kind==="share-classes"?"Add share class":"Add "+spec.title.toLowerCase().replace(/s$/,"")}</button>:null}</div></div>
    {records.length===0&&!open?<div className="rounded-lg border p-6"><h2 className="font-medium">No records yet</h2><p className="text-sm text-muted-foreground">Add a record to get started.</p></div>:null}
    {kind==="data-rooms"&&records.length>0&&<RoomFiles company={company} rooms={records}/>}
    {records.length>0?<div className="overflow-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="border-b"><tr>{spec.fields.slice(0,4).map(f=><th key={f.name} scope="col" className="p-3">{f.label}</th>)}<th scope="col" className="p-3">Status</th><th scope="col" className="p-3">Actions</th></tr></thead><tbody>{records.map(row=><tr className="border-b" key={row.id}>{spec.fields.slice(0,4).map(f=><td key={f.name} className="p-3 max-w-60 break-words">{f.type==="reference"?(lookup(f,row.fields[f.name])?title(lookup(f,row.fields[f.name])):"—"):fmt(row.fields[f.name])}</td>)}<td className="p-3">{row.status}</td><td className="p-3"><div className="flex gap-2"><button className={buttonClass} disabled={!editable} onClick={()=>edit(row)}>Edit</button><button className={buttonClass} disabled={!editable} onClick={()=>setArchiving(row)}>Archive</button></div></td></tr>)}</tbody></table></div>:null}
    {archiving&&<div className="rounded border p-4"><p>Archive {title(archiving)}? Existing audit history is retained.</p><div className="flex gap-2 mt-2"><button className={primaryClass} onClick={()=>mutation.mutate({op:"archive",id:archiving.id,expectedRevision:archiving.revision})}>Confirm archive</button><button className={buttonClass} onClick={()=>setArchiving(null)}>Cancel</button></div></div>}
    {open&&<form onSubmit={save} className="rounded-lg border p-5 space-y-4"><h2 className="text-lg font-semibold">{current?"Edit record":"New record"}</h2><div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{spec.fields.map(f=>{const props={id:"field-"+f.name,name:f.name,value:fields[f.name]??"",required:f.required,onChange:e=>setFields(v=>({...v,[f.name]:e.target.value})),className:fieldClass};return <div key={f.name} className={f.type==="textarea"?"sm:col-span-2":""}><label className="block text-sm font-medium mb-1" htmlFor={props.id}>{f.label}{f.required?" *":""}</label>{f.type==="select"||f.type==="reference"?<select {...props}><option value="">Select…</option>{(f.type==="select"?f.choices.map(v=>({value:v,label:v})):references[f.name].map(r=>({value:r.id,label:title(r)}))).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:f.type==="textarea"?<textarea {...props} rows="4" maxLength="4096"/>:<input {...props} type={["email","date"].includes(f.type)?f.type:"text"} inputMode={["integer","decimal"].includes(f.type)?"decimal":undefined} maxLength="256"/>}{f.type==="reference"&&!references[f.name].length&&<p className="text-xs text-muted-foreground mt-1">Add a related record first.</p>}</div>})}</div><div className="flex gap-2"><button className={primaryClass} disabled={mutation.isPending}>{mutation.isPending?"Saving…":"Save record"}</button><button className={buttonClass} type="button" onClick={()=>setOpen(false)}>Cancel</button></div></form>}
    {message&&<p role={mutation.isError?"alert":"status"} className="rounded border p-3">{message}</p>}
    </>}
  </section>
}
export function ReportPage({company}) {
 const counts=useWorkspace("reports"), own=useQuery({queryKey:["ownership"],queryFn:()=>request("ownership")}), planning=useQuery({queryKey:["catalog"],queryFn:()=>request("scenarios")});
 return <section className="space-y-4">{heading("Reports","Live company workspace summaries and planning exports.")}{counts.error?<p role="alert">{counts.error.message}</p>:counts.data?<div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{counts.data.counts.map(c=><div className="rounded-lg border p-4" key={c.kind}><p className="text-sm">{MODULES[c.kind]?.title||c.kind}</p><p className="text-2xl font-semibold">{c.count}</p></div>)}</div>:<p>Loading reports…</p>}<div className="rounded-lg border p-4"><h2 className="font-medium">Ownership projection</h2><p>{own.data?.snapshot?own.data.snapshot.activeShares+" active shares in imported projection":"No verified ownership snapshot available"}</p><p className="text-sm text-muted-foreground">Planning drafts do not change ownership.</p></div><div className="rounded-lg border p-4"><h2 className="font-medium">Financial planning</h2><p>{planning.data?.scenarios?.length??0} saved forecasts</p></div><button className={buttonClass} disabled={!counts.data} onClick={()=>download("company-report",{workspace:counts.data,ownership:own.data?.snapshot,planning:planning.data?.scenarios})}>Export report JSON</button></section>
}
export function AuditPage(){const q=useWorkspace("audits");return <section className="space-y-4">{heading("Audits","Immutable workspace action receipts for this company.")}{q.error?<p role="alert">{q.error.message}</p>:!q.data?<p>Loading audit history…</p>:<><div className="flex justify-between"><p>{q.data.events.length} recent events</p><button className={buttonClass} onClick={()=>download("audit",q.data.events)}>Export JSON</button></div>{q.data.events.length?<div className="overflow-auto rounded-lg border"><table className="w-full text-sm text-left"><thead><tr>{["Time","Module","Action","Revision","Actor"].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody>{q.data.events.map(e=><tr className="border-t" key={e.event}>{[e.happened_at,MODULES[e.kind]?.title||e.kind,e.action,e.revision,e.actor].map((v,i)=><td className="p-3" key={i}>{v}</td>)}</tr>)}</tbody></table></div>:<p className="rounded border p-4">No workspace changes recorded yet.</p>}</>}</section>}
export function SettingsPage({kind,company}) {
 const reg=useQuery({queryKey:["register"],queryFn:()=>request("register"),enabled:kind==="company"&&company.live});
 if(kind==="team") return <section className="space-y-4">{heading("Team","Company access is managed by the dedicated identity boundary.")}<div className="rounded-lg border p-4"><p className="font-medium">{company.email}</p><p className="text-sm">Verified {company.memberRole} · {company.identityAuthority}</p></div><p className="text-sm text-muted-foreground">{company.memberRole==="owner"?"You are this workspace’s sole verified owner. Additional member invitations are not enabled.":"Legacy workspace access is administered through the existing Access policy."}</p></section>;
 if(kind==="billing") return <section className="space-y-4">{heading("Billing","Manage the actual billing connection.")}<div className="rounded-lg border p-4"><h2 className="font-medium">{company.billingConfigured?"Billing connected":"Billing not connected"}</h2><p className="text-sm">Company currency: {company.currency}. No invoice, subscription or payment status is available from this Worker.</p><a className="inline-block mt-3 underline" href={companyPrefix()+"/fundraise/planning"}>Open financial planning</a></div></section>;
 return <section className="space-y-4">{heading("Company settings","Verified workspace configuration and company register.")}<dl className="rounded-lg border p-4 space-y-2">{[["Company",company.name],["Country",company.country],["Currency",company.currency],["Incorporation type",reg.data?.company?.incorporationType||"Not recorded"],["Identity",company.identityAuthority]].map(([k,v])=><div className="flex justify-between border-b py-2" key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><a className="underline" href={companyPrefix()+"/records"}>Manage company officers, identifiers and obligations</a></section>;
}


// Each pending intent is held in sessionStorage before any network request.
// A reload or lost response preserves the exact ID; the user may explicitly
// start a different intent. No file bytes are stored in browser storage.
function readPending(key){try{return JSON.parse(sessionStorage.getItem(key)||"null")}catch{return null}}
function savePending(key,value){
 try{sessionStorage.setItem(key,JSON.stringify(value));if(sessionStorage.getItem(key)!==JSON.stringify(value))throw Error()}
 catch{throw Error("Cannot safely persist request ID. Enable session storage before saving.")}
}
function clearPending(key){try{sessionStorage.removeItem(key)}catch{}}
const fileDigest=async f=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await f.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("");
function availableScope(company){if(!company.clientScope)throw Error("Verified session scope unavailable; sign in again");return company.clientScope;}
function RoomFiles({company,rooms}){
 const [room,setRoom]=useState(rooms[0]?.id||""),[file,setFile]=useState(null),[error,setError]=useState("");
 const qc=useQueryClient(),key=["room-files",room];
 const storageKey="captable-file:v1:"+company.clientScope+":"+companyPrefix()+":"+room;
 const [pending,setPending]=useState(()=>readPending(storageKey));
 useEffect(()=>{setPending(readPending(storageKey));setFile(null);setError("")},[storageKey]);
 const q=useQuery({queryKey:key,queryFn:()=>request("workspace/data-rooms/"+room+"/files"),enabled:company.documentStorageConfigured&&Boolean(room)});
 const upload=useMutation({mutationFn:async()=>{
  availableScope(company);
  if(!file||file.size<1||file.size>5*1024*1024)throw Error("Select a file between 1 byte and 5 MiB");
  const digest=await fileDigest(file);
  let intent=readPending(storageKey);
  if(intent&&(intent.name!==file.name||intent.size!==file.size||intent.digest!==digest))throw Error("Retry with the same file, or deliberately start a different upload.");
  if(!intent){intent={requestId:crypto.randomUUID(),name:file.name,size:file.size,digest};savePending(storageKey,intent);setPending(intent);}
  const res=await fetch(apiPrefix()+"workspace/data-rooms/"+room+"/files",{method:"POST",headers:{"Content-Type":"application/octet-stream","X-File-Name":encodeURIComponent(file.name),"X-Request-ID":intent.requestId},body:file,redirect:"error"});
  const value=await res.json();if(!res.ok)throw Error(value.error);return value;
 },onSuccess:()=>{clearPending(storageKey);setPending(null);qc.invalidateQueries({queryKey:key});setFile(null);setError("")},onError:e=>setError(e.message)});
 const fresh=()=>{clearPending(storageKey);setPending(null);setFile(null);setError("")};
 return <section className="rounded-lg border p-4 space-y-3"><h2 className="font-semibold">Private room documents</h2>{!company.documentStorageConfigured?<p className="text-sm text-muted-foreground">Private R2 storage is not connected. Data-room metadata is available; file upload and download await the storage binding.</p>:<><label className="block text-sm">Room<select className={fieldClass} value={room} disabled={upload.isPending} onChange={e=>setRoom(e.target.value)}>{rooms.map(r=><option key={r.id} value={r.id}>{title(r)}</option>)}</select></label>{pending&&<div className="rounded border p-3"><p>Pending upload: {pending.name}. Re-select the exact file to retry.</p><button type="button" className={buttonClass} disabled={upload.isPending} onClick={fresh}>Start a different upload (may add another file)</button></div>}<label className="block text-sm">File (max 5 MiB)<input type="file" className={fieldClass} disabled={upload.isPending} onChange={e=>setFile(e.target.files[0])}/></label><button className={primaryClass} disabled={!file||upload.isPending} onClick={()=>upload.mutate()}>{pending?"Retry private upload":"Upload privately"}</button>{error&&<p role="alert">{error}</p>}{q.error&&<p role="alert">{q.error.message}</p>}{q.data?.files.map(f=><p key={f.id} className="border-t pt-2"><a className="underline" href={apiPrefix()+"workspace/data-rooms/"+room+"/files/"+f.id}>{f.name}</a> · {f.size} bytes</p>)}</>}</section>
}

export function NewCompany({company}){
 const q=useQuery({queryKey:["companies"],queryFn:()=>request("companies")});
 const key="captable-company-create:v1:"+company.clientScope;
 const [pending,setPending]=useState(()=>readPending(key));
 const [name,setName]=useState(pending?.name||""),[country,setCountry]=useState(pending?.country||"AU"),[currency,setCurrency]=useState(pending?.currency||"AUD");
 const create=useMutation({mutationFn:async()=>{
   availableScope(company);
   let intent=readPending(key);
   if(!intent){intent={requestId:crypto.randomUUID(),name,country,currency};savePending(key,intent);setPending(intent);}
   return request("companies",{op:"create",...intent});
 },onSuccess:r=>{clearPending(key);setPending(null);location.assign("/company/"+r.company.id)}});
 const fresh=()=>{clearPending(key);setPending(null);setName("");setCountry("AU");setCurrency("AUD");create.reset()};
 return <section className="space-y-4 max-w-2xl">{heading("New company workspace","Create a separate private workspace for a legal company. Your verified account becomes its sole owner.")}{q.error?<p role="alert">{q.error.message}</p>:!q.data?<p>Loading company workspaces…</p>:<><div className="rounded border p-4"><h2 className="font-medium">Your company workspaces</h2>{q.data.companies.length?q.data.companies.map(c=><p key={c.id}><a className="underline" href={"/company/"+c.id}>{c.name}</a> · {c.country} · {c.currency}</p>):<p>No additional company workspaces.</p>}</div>{q.data.creationEnabled?<form className="rounded border p-4 space-y-3" onSubmit={e=>{e.preventDefault();create.mutate()}}>{pending&&<div className="rounded border p-3"><p>A company request is pending confirmation. Retry the same request to recover its workspace.</p><button type="button" className={buttonClass} disabled={create.isPending} onClick={fresh}>Start a different request (may create another company)</button></div>}<label className="block">Legal company name<input required disabled={Boolean(pending)} className={fieldClass} value={name} maxLength="160" onChange={e=>setName(e.target.value)}/></label><label className="block">Country code<input required disabled={Boolean(pending)} pattern="[A-Z]{2}" className={fieldClass} value={country} onChange={e=>setCountry(e.target.value.toUpperCase())}/></label><label className="block">Currency code<select required disabled={Boolean(pending)} className={fieldClass} value={currency} onChange={e=>setCurrency(e.target.value)}><option>AUD</option><option>USD</option></select></label><button className={primaryClass} disabled={create.isPending}>{pending?"Retry company request":"Create private company workspace"}</button>{create.error&&<p role="alert">{create.error.message}</p>}</form>:<p className="rounded border p-4">Creation is disabled for this deployment. Existing workspaces remain accessible to their owners.</p>}</>}</section>
}
