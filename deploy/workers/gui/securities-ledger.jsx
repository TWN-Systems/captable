import {useEffect,useState} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {REGISTER_ACTIONS} from "../securities-ledger.mjs";
import {request} from "./bridge.jsx";
const box="rounded-lg border p-4",button="rounded-md border px-3 py-2 font-medium",primary="rounded-md bg-primary text-primary-foreground px-4 py-2 font-medium disabled:opacity-50",input="rounded-md border bg-background px-3 py-2 w-full";
const sections={
 stakeholders:{name:"Stakeholders",actions:["recordStakeholder"],rows:"stakeholders",columns:[["name","Legal name"],["stakeholderType","Type"],["currentRelationship","Relationship"],["email","Email"]]},
 "share-classes":{name:"Share classes",actions:["recordShareClass"],rows:"classes",columns:[["name","Class"],["classType","Type"],["initialSharesAuthorized","Authorized shares"],["votesPerShare","Votes/share"]]},
 "equity-plans":{name:"Equity plans",actions:["recordPlan"],rows:"plans",columns:[["name","Plan"],["shareClassId","Share class"],["initialSharesReserved","Reserved shares"],["planEffectiveDate","Effective date"]]},
 options:{name:"Options",actions:["recordGrant","recordExercise"],rows:"grants",columns:[["grantId","Grant"],["stakeholderId","Holder"],["quantity","Granted"],["remaining","Unexercised"],["expirationDate","Expires"]]},
 shares:{name:"Shares",actions:["recordIssue","recordTransfer","recordCancellation"],rows:"lots",columns:[["certificateId","Certificate"],["stakeholderId","Holder"],["shareClassId","Share class"],["quantity","Original units"],["remaining","Current units"]]},
 transactions:{name:"Transactions",actions:["recordIssue","recordTransfer","recordCancellation","recordExercise"],rows:"events",columns:[["sequence","Sequence"],["action","Recorded event"],["effectiveDate","Effective"],["recordedAt","Recorded"],["actor","Actor"]]},
 holdings:{name:"Cap table",actions:[],rows:"holdings",columns:[["stakeholderId","Holder"],["shareClassId","Share class"],["quantity","Recorded shares"]]},
 reports:{name:"Securities reconciliation",actions:[],rows:"holdings",columns:[["stakeholderId","Holder"],["shareClassId","Share class"],["quantity","Recorded shares"]]},
};
const label=r=>r.name||r.grantId||r.certificateId||r.id;
const stored=key=>{try{return JSON.parse(sessionStorage.getItem(key)||"null")}catch{return null}};
const persist=(key,v)=>{sessionStorage.setItem(key,JSON.stringify(v));if(sessionStorage.getItem(key)!==JSON.stringify(v))throw Error("Cannot persist safe request ID; enable session storage")};
const clear=key=>{try{sessionStorage.removeItem(key)}catch{}};
const fingerprint=async(op,fields)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([op,Object.entries(fields).sort(([a],[b])=>a.localeCompare(b))])))),b=>b.toString(16).padStart(2,"0")).join("");
const exportJson=(data)=>{const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="securities-register.json";a.click();URL.revokeObjectURL(url)};
export function SecuritiesRegister({section,company,drafts,legacyOwnership,initialTab="register",auOptions=false}){
 const spec=sections[section],qc=useQueryClient(),query=useQuery({queryKey:["securities-register"],queryFn:()=>request("securities/register")});
 const storageKey="captable-securities-request:v1:"+company.clientScope+":"+location.pathname;
 const [pending,setPending]=useState(()=>stored(storageKey)),[statusMessage,setStatusMessage]=useState("");
 const [tab,setTab]=useState(()=>drafts&&initialTab==="drafts"?"drafts":"register"),[action,setAction]=useState(null),[fields,setFields]=useState({}),[intent,setIntent]=useState(null),[confirmed,setConfirmed]=useState(false);
 const outstanding=useQuery({queryKey:["securities-request",pending?.requestId],queryFn:()=>request("securities/register/request/"+pending.requestId),enabled:!auOptions&&Boolean(pending)&&!action});
 useEffect(()=>{if(outstanding.data?.recorded&&pending&&!action){clear(storageKey);setPending(null);setStatusMessage("The previous request was recorded successfully. No duplicate was created.");qc.invalidateQueries({queryKey:["securities-register"]})}},[outstanding.data,pending,storageKey,qc,action]);
 const data=query.data;
 const start=op=>{if(auOptions)return;setAction(op);setIntent(null);setConfirmed(false);setFields(Object.fromEntries(REGISTER_ACTIONS[op].fields.map(f=>[f.name,f.type==="select"?f.choices[0]:""])))};
 const save=useMutation({mutationFn:command=>request("securities/register",command),onSuccess:()=>{clear(storageKey);setPending(null);qc.invalidateQueries({queryKey:["securities-register"]});qc.invalidateQueries({queryKey:["workspace"]});setAction(null);setIntent(null);setStatusMessage("Recorded with audit receipt.")}});
 const submit=async e=>{e.preventDefault();try{
   if(auOptions)throw Error("Australian grant recording is not available in this workflow.");
   if(!company.clientScope)throw Error("Verified session scope unavailable");
   let cmd=intent;
   if(!cmd){
    const filtered=Object.fromEntries(Object.entries(fields).filter(([,v])=>v!=="")),hash=await fingerprint(action,filtered);
    let p=stored(storageKey);
    if(p&&(p.op!==action||p.fingerprint!==hash))throw Error("Re-enter the exact previous record or explicitly start a different request.");
    if(!p){p={op:action,requestId:crypto.randomUUID(),fingerprint:hash};persist(storageKey,p);setPending(p)}
    cmd={op:action,requestId:p.requestId,fields:filtered};setIntent(cmd);
   }
   save.mutate(cmd)
  }catch(e){setStatusMessage(e.message)}};
 const abandon=()=>{clear(storageKey);setPending(null);setAction(null);setIntent(null);setStatusMessage("Previous request closed. Check the register before issuing a different record.")};
 const ids={stakeholderId:"stakeholders",shareClassId:"classes",equityPlanId:"plans",sourceLotId:"lots",grantRecordId:"grants"};
 const render=(key,value)=>ids[key]?(data?.[ids[key]]?.find(r=>r.id===value)?label(data[ids[key]].find(r=>r.id===value)):value||"—"):String(value??"—");
 return <section className="space-y-4 max-w-6xl mx-auto">
  <header className="space-y-2 mb-4"><h1 className="text-2xl font-semibold">{spec.name}</h1><p className="text-sm text-muted-foreground">{tab==="drafts"&&drafts?"Prepare private planning drafts before any authorized event. Drafts do not affect recorded holdings or the securities journal.":"Recorded company securities evidence and current internal holdings. This records previously authorized events; it does not execute an issue, transfer, purchase, payment or filing."}</p></header>
  {drafts&&<div className="flex gap-2"><button className={tab==="register"?primary:button} onClick={()=>setTab("register")}>Recorded register</button><button className={tab==="drafts"?primary:button} onClick={()=>setTab("drafts")}>Planning drafts</button></div>}
  {auOptions&&<p className="text-sm text-muted-foreground">Australian recorded-grant classification is not supported in this workflow. Prepare a neutral planning draft and retain approvals separately; do not relabel Australian grants as US ISO, NSO or RSU. Existing recorded evidence remains readable.{drafts&&company.currency?" Company currency: "+company.currency+".":""}</p>}
  {tab==="drafts"&&drafts?drafts:<>{query.isLoading?<p>Loading register…</p>:query.error?<p role="alert">{query.error.message}</p>:data&&<>
   {data.blockedReason&&<div role="alert" className={box}>{data.blockedReason}</div>}
   {!data.writeEnabled&&<p className="text-sm text-muted-foreground">Record writing is disabled for this deployment. Existing recorded evidence remains readable.</p>}
   {["holdings","reports","shares","transactions"].includes(section)&&<div className="grid sm:grid-cols-3 gap-3"><div className={box}><p className="text-sm">Recorded active shares</p><p className="text-2xl font-semibold">{data.reconciliation.activeShares}</p></div><div className={box}><p className="text-sm">Journal entries</p><p className="text-2xl font-semibold">{data.reconciliation.journalEntries}</p></div><div className={box}><p className="text-sm">Internal consistency</p><p className="font-semibold">{data.reconciliation.internalConsistent?"Matched":"Mismatch"}{data.reconciliation.journalEntries===0?" · no entries":""}</p></div><p className="text-xs text-muted-foreground sm:col-span-3">{data.reconciliation.scope}</p></div>}
   {statusMessage&&<p role="status" className={box}>{statusMessage}</p>}
   {pending&&!action&&!auOptions&&<div className={box}><p>Previous register request is not yet confirmed. Recover its receipt or re-enter the exact record.</p>{spec.actions.includes(pending.op)&&<button className={button} onClick={()=>start(pending.op)}>Resume same record</button>}<button className={button} onClick={abandon}>Start a different request (may add another record)</button></div>}
   <div className="flex flex-wrap gap-2">{(auOptions?[]:spec.actions).map(op=><button key={op} className={primary} disabled={!data.writeEnabled||Boolean(data.blockedReason)||Boolean(action)||Boolean(pending)} onClick={()=>start(op)}>{REGISTER_ACTIONS[op].label}</button>)}<button className={button} onClick={()=>exportJson(data)}>Export recorded register JSON</button></div>
   {action&&!auOptions&&<form className={box+" space-y-4"} onSubmit={submit}><h2 className="font-semibold">{REGISTER_ACTIONS[action].label}</h2><div className="grid sm:grid-cols-2 gap-3">{REGISTER_ACTIONS[action].fields.map(f=>{
    const props={id:"record-"+f.name,required:f.required,disabled:Boolean(intent),value:fields[f.name]??"",onChange:e=>setFields(v=>({...v,[f.name]:e.target.value})),className:input};
    const refs=f.type==="ref"?(data[f.kind]||[]).filter(r=>!["lots","grants"].includes(f.kind)||BigInt(r.remaining)>0n):[];
    return <div key={f.name} className={f.type==="textarea"?"sm:col-span-2":""}><label htmlFor={props.id} className="block font-medium text-sm mb-1">{f.label}{f.required?" *":""}</label>{f.type==="select"||f.type==="ref"?<select {...props}><option value="">Choose…</option>{(f.type==="select"?f.choices.map(v=>({id:v,name:v})):refs).map(r=><option value={r.id} key={r.id}>{label(r)}</option>)}</select>:f.type==="textarea"?<textarea {...props} rows="3" maxLength="4000"/>:<input {...props} type={f.type==="date"||f.type==="email"?f.type:"text"} inputMode={["positive","units","decimal"].includes(f.type)?"decimal":undefined} maxLength="256"/>}</div>
   })}</div><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={Boolean(intent)} onChange={e=>setConfirmed(e.target.checked)}/>I am recording a previously approved event and have retained the referenced source evidence. This does not perform the underlying legal action.</label><div className="flex gap-2"><button className={primary} disabled={!confirmed||save.isPending}>{intent?"Retry same record":"Record with audit"}</button><button type="button" className={button} disabled={save.isPending} onClick={()=>{setAction(null);setIntent(null)}}>{intent?"Close request":"Cancel"}</button></div>{save.error&&<p role="alert">{save.error.message}</p>}</form>}
   {!data[spec.rows]?.length?<div className={box}><p>No recorded entries yet. Planning drafts and imported snapshots do not change this register.</p></div>:<div className="overflow-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="border-b"><tr>{spec.columns.map(([k,l])=><th className="p-3" key={k}>{l}</th>)}</tr></thead><tbody>{data[spec.rows].map((r,i)=><tr className="border-b" key={r.id||r.stakeholderId+":"+r.shareClassId||i}>{spec.columns.map(([k])=><td className="p-3" key={k}>{render(k,r[k])}</td>)}</tr>)}</tbody></table></div>}
   {section==="transactions"&&data.events.length>0&&<details className={box}><summary>Source references and audit receipts</summary>{data.events.map(e=><div key={e.id} className="border-t py-3 text-sm"><strong>{e.action} · {e.effectiveDate}</strong><p>Source: {e.data.evidenceReference} ({e.data.evidenceDate})</p><p>Event {e.id}</p></div>)}</details>}
   {legacyOwnership&&data.blockedReason&&<section className={box}><h2 className="font-semibold">Separate imported ownership snapshot</h2>{legacyOwnership}</section>}
  </>}</>}
 </section>
}
