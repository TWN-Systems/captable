import {useState} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {request} from "./bridge.jsx";
const input="rounded border px-3 py-2 w-full bg-background";
const button="rounded border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
const primary="rounded bg-primary text-primary-foreground px-3 py-2 text-sm disabled:opacity-50";
const panel="rounded-lg border p-4 space-y-3";
const companyPath=()=>"/company"+(location.pathname.match(/^\/company\/([0-9a-f-]{36})(?:\/|$)/)?.[1]?"/"+location.pathname.match(/^\/company\/([0-9a-f-]{36})(?:\/|$)/)[1]:"");
const apiPath=()=>"/api/captable/v1/"+(location.pathname.match(/^\/company\/([0-9a-f-]{36})(?:\/|$)/)?.[1]?"company/"+location.pathname.match(/^\/company\/([0-9a-f-]{36})(?:\/|$)/)[1]+"/":"");
const download=(data,name)=>{const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
const management=company=>["administrator","owner"].includes(company.memberRole);
const timestamp=x=>x?new Date(x).toLocaleString():"—";
const storageKey=company=>"captable-signing-intent:v1:"+company.clientScope+":"+companyPath();
const readIntent=key=>{try{return JSON.parse(sessionStorage.getItem(key)||"null")}catch{return null}};
function useCreate(company,files,qc){
 const key=storageKey(company),[pending,setPending]=useState(()=>readIntent(key));
 const [form,setForm]=useState(()=>pending||{title:"",fileId:"",roomId:"",recipients:[{email:"",name:""}],ordered:false,message:""});
 const change=(key,value)=>setForm(v=>({...v,[key]:value}));
 const mutation=useMutation({mutationFn:async()=>{
  if(!company.clientScope)throw Error("Verified session unavailable");
  let intent=readIntent(key);
  if(!intent){
   const selected=files.find(f=>f.id===form.fileId);
   if(!selected)throw Error("Choose a committed document");
   intent={op:"create",requestId:crypto.randomUUID(),title:form.title,roomId:selected.roomId,fileId:selected.id,recipients:form.recipients,ordered:form.ordered,message:form.message};
   try{sessionStorage.setItem(key,JSON.stringify(intent));if(sessionStorage.getItem(key)!==JSON.stringify(intent))throw Error()}catch{throw Error("Cannot retain retry identity; enable session storage")}
   setPending(intent);
  }
  return request("signing",intent);
 },onSuccess:result=>{sessionStorage.removeItem(key);setPending(null);qc.invalidateQueries({queryKey:["signing"]});location.assign(companyPath()+"/documents/esign/"+result.request.id)}});
 return {form,change,pending,mutation,reset:()=>{sessionStorage.removeItem(key);setPending(null);setForm({title:"",fileId:"",roomId:"",recipients:[{email:"",name:""}],ordered:false,message:""});mutation.reset()}};
}
function NewRequest({company}){
 const q=useQuery({queryKey:["document-index"],queryFn:()=>request("document-index")});
 const qc=useQueryClient(),files=q.data?.files||[],{form,change,pending,mutation,reset}=useCreate(company,files,qc),disabled=Boolean(pending)||mutation.isPending;
 return <form className={panel} onSubmit={e=>{e.preventDefault();mutation.mutate()}}><h2 className="font-medium">Request electronic signatures</h2><p className="text-sm text-muted-foreground">Choose an immutable private document and the verified member accounts who should sign it. No email is sent; copy the private request link after creating it.</p>
 {q.error?<p role="alert">{q.error.message}</p>:null}
 {pending?<div className="rounded border p-3"><p>Previous submission awaits confirmation. Retry the exact request to avoid duplicates.</p><button type="button" className={button} onClick={reset} disabled={mutation.isPending}>Start a different request (may create another)</button></div>:null}
 <label className="block">Title<input className={input} required maxLength={160} value={form.title} onChange={e=>change("title",e.target.value)} disabled={disabled}/></label><label className="block">Private committed document<select className={input} required value={form.fileId} onChange={e=>change("fileId",e.target.value)} disabled={disabled}><option value="">Choose a document</option>{files.map(f=><option key={f.id} value={f.id}>{f.roomName} / {f.name}</option>)}</select></label>
 {!files.length&&!q.isLoading?<p className="text-sm"><a className="underline" href={companyPath()+"/documents/data-rooms"}>Upload a document to a private data room first.</a></p>:null}
 <fieldset disabled={disabled} className="space-y-2"><legend>Recipients (verified member email)</legend>{form.recipients.map((r,i)=><div className="flex flex-wrap gap-2" key={i}><input aria-label={"Recipient "+(i+1)+" email"} type="email" required className={input} placeholder="Member email" value={r.email} onChange={e=>change("recipients",form.recipients.map((x,j)=>j===i?{...x,email:e.target.value}:x))}/><input aria-label={"Recipient "+(i+1)+" name"} className={input} placeholder="Name (optional)" value={r.name} maxLength={160} onChange={e=>change("recipients",form.recipients.map((x,j)=>j===i?{...x,name:e.target.value}:x))}/>{form.recipients.length>1?<button type="button" className={button} onClick={()=>change("recipients",form.recipients.filter((_,j)=>j!==i))}>Remove recipient {i+1}</button>:null}</div>)}{form.recipients.length<12?<button type="button" className={button} onClick={()=>change("recipients",[...form.recipients,{email:"",name:""}])}>Add recipient</button>:null}<label className="flex items-center gap-2"><input type="checkbox" checked={form.ordered} onChange={e=>change("ordered",e.target.checked)}/> Require signing in recipient order</label></fieldset>
 <label className="block">Instructions (optional)<textarea className={input} maxLength={2000} value={form.message} disabled={disabled} onChange={e=>change("message",e.target.value)}/></label>
 <button className={primary} disabled={mutation.isPending||(!pending&&!files.length)}>{pending?"Retry same request":"Create signing request"}</button>{mutation.error?<p role="alert">{mutation.error.message}</p>:null}</form>
}
function RequestDetail({company,id}){
 const qc=useQueryClient(),q=useQuery({queryKey:["signing",id],queryFn:()=>request("signing/"+id)});
 const [name,setName]=useState(""),[review,setReview]=useState(false),[copied,setCopied]=useState(false);
 const command=useMutation({mutationFn:c=>request("signing",c),onSuccess:()=>{qc.invalidateQueries({queryKey:["signing"]});setReview(false)}});
 if(q.error)return <p role="alert">{q.error.message}</p>;
 if(!q.data)return <p>Loading signing request…</p>;
 const r=q.data.request,doc=r.document,sign=decision=>command.mutate({op:"decide",id,decision,name:decision==="accept"?name:"",sha256:doc.sha256,consent:decision==="accept"});
 return <div className="space-y-4"><p><a href={companyPath()+"/documents/esign"} className="underline">All signing requests</a></p><section className={panel}><h1 className="text-xl font-semibold">{r.title}</h1><p className="text-sm">Status: <strong>{r.state}</strong> · {r.acceptedCount}/{r.recipientCount} accepted</p><p>Created {timestamp(r.createdAt)} · Expires {timestamp(r.expiresAt)}</p>{r.message?<p className="whitespace-pre-wrap">{r.message}</p>:null}<a className="underline" href={apiPath()+"signing/"+id+"/document"}>Download exact document: {doc.name}</a><dl className="text-sm"><dt>Document SHA-256</dt><dd className="break-all font-mono">{doc.sha256}</dd><dt>Bytes</dt><dd>{doc.size}</dd></dl>{management(company)?<div className="space-y-2"><label className="block">Private request link<input className={input} readOnly value={location.origin+companyPath()+"/documents/esign/"+id}/></label><button className={button} onClick={async()=>{try{await navigator.clipboard.writeText(location.origin+companyPath()+"/documents/esign/"+id);setCopied(true)}catch{setCopied(false)}}}>{copied?"Copied":"Copy private link"}</button><p className="text-sm text-muted-foreground">The link is not a bearer credential; recipients must sign in and be assigned to this company.</p></div>:null}</section>
 <section className={panel}><h2 className="font-medium">Recipient status</h2>{r.recipients.map(p=><div className="border-b pb-2" key={p.email}><p>{p.name||p.email} · {p.state}</p><p className="text-sm text-muted-foreground">{p.actedAt?timestamp(p.actedAt):"Awaiting decision"}</p></div>)}{r.mine?.state==="pending"&&!r.canDecide&&r.state==="pending"?<p>Waiting for a previous recipient.</p>:null}</section>
 {r.canDecide?<section className={panel}><h2 className="font-medium">Your decision</h2><label className="block">Your signing name<input className={input} value={name} maxLength={160} onChange={e=>setName(e.target.value)}/></label><label className="flex gap-2 items-start"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/><span>{q.data.consentStatement}</span></label><div className="flex gap-2"><button className={primary} disabled={!review||!name.trim()||command.isPending} onClick={()=>sign("accept")}>Accept and sign</button><button className={button} disabled={command.isPending} onClick={()=>sign("decline")}>Decline request</button></div></section>:null}
 {r.canRevoke?<button className={button} disabled={command.isPending} onClick={()=>{if(confirm("Revoke this pending request? Existing decisions remain in the audit history."))command.mutate({op:"revoke",id})}}>Revoke request</button>:null}
 {command.error?<p role="alert">{command.error.message}</p>:null}
 {r.events.length?<section className={panel}><h2 className="font-medium">Evidence receipts</h2><p className="text-sm text-muted-foreground">Recorded consent is bound to the exact document digest, verified account and time. Export alongside the original document. This is not a certificate-signed PDF or a legal determination.</p>{r.events.map(e=><p className="text-sm" key={e.eventId}>{e.action} · {e.actorEmail} · {timestamp(e.occurredAt)}</p>)}<button className={button} onClick={()=>download({schema:"captable.esign.export.v1",request:r},"signing-"+id+".json")}>Export evidence JSON</button></section>:null}</div>
}
export function SigningPage({company,requestId}){
 const q=useQuery({queryKey:["signing"],queryFn:()=>request("signing"),enabled:!requestId&&company.documentStorageConfigured});
 if(!company.documentStorageConfigured)return <section><h1 className="text-xl font-semibold">E-sign documents</h1><p>Private document storage is not configured.</p></section>;
 if(requestId)return <RequestDetail company={company} id={requestId}/>;
 return <section className="space-y-4"><h1 className="text-xl font-semibold">E-sign documents</h1><p className="text-sm text-muted-foreground">Create private signature requests, track recipient decisions and retain evidence.</p>{management(company)?<NewRequest company={company}/>:null}{q.error?<p role="alert">{q.error.message}</p>:q.data?<div className={panel}><h2 className="font-medium">Signing requests</h2>{q.data.requests.length?q.data.requests.map(r=><div className="flex flex-wrap justify-between border-b pb-2" key={r.id}><a className="underline" href={companyPath()+"/documents/esign/"+r.id}>{r.title}</a><span>{r.state} · {r.acceptedCount}/{r.recipientCount}</span></div>):<p>No requests assigned to your account.</p>}</div>:<p>Loading signing requests…</p>}</section>
}
export function DocumentIndex({company,roomId,fileId}){
 const path="document-index"+(fileId?"/"+fileId:roomId?"/rooms/"+roomId:"");
 const q=useQuery({queryKey:[path],queryFn:()=>request(path)});
 return <section className="space-y-4"><h1 className="text-xl font-semibold">{fileId?"Document details":roomId?"Data room":"Documents"}</h1><div className="flex gap-3"><a className="underline" href={companyPath()+"/documents"}>All documents</a><a className="underline" href={companyPath()+"/documents/data-rooms"}>Manage data rooms</a><a className="underline" href={companyPath()+"/documents/esign"}>E-sign documents</a></div>{q.error?<p role="alert">{q.error.message}</p>:!q.data?<p>Loading committed documents…</p>:<><p className="text-sm text-muted-foreground">{company.documentStorageConfigured?"Private committed files and their integrity receipts.":"Document storage is not configured; file bytes may be unavailable."}</p>{!roomId&&!fileId?<div className={panel}><h2 className="font-medium">Data rooms</h2>{q.data.rooms.map(r=><p key={r.id}><a className="underline" href={companyPath()+"/documents/data-rooms/"+r.id}>{r.name}</a></p>)}</div>:null}<div className={panel}><h2 className="font-medium">{q.data.files.length} committed document(s)</h2>{q.data.files.map(f=><article className="border-b pb-2 space-y-1" key={f.id}><a className="underline font-medium" href={companyPath()+"/documents/"+f.id}>{f.name}</a><p className="text-sm"><a className="underline" href={companyPath()+"/documents/data-rooms/"+f.roomId}>{f.roomName}</a> · {f.size} bytes · {timestamp(f.uploadedAt)}</p>{fileId?<p className="break-all font-mono text-sm">{f.sha256}</p>:null}<a className="underline text-sm" href={apiPath()+"workspace/data-rooms/"+f.roomId+"/files/"+f.id}>Download verified bytes</a></article>)}{q.data.truncated?<p>Showing the bounded first 1,000 results.</p>:null}</div></>}</section>
}
