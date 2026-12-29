import {useState,useEffect} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {FUNDRAISING_FIELDS} from "../fundraising-register.mjs";
import {request} from "./bridge.jsx";
const title={safe:"SAFEs",note:"Convertible notes",investment:"Investments"};
const fieldClass="w-full rounded border bg-background px-3 py-2";
const btn="rounded border px-3 py-2";
const primary="rounded bg-primary text-primary-foreground px-3 py-2 disabled:opacity-50";
const dateToday=()=>new Date().toISOString().slice(0,10);
const scopePath=()=>location.pathname.match(/^\/company\/([0-9a-f-]{36})(?:\/|$)/)?.[1]||"base";
const availableActions=r=>r.state==="draft"?["editDraft","commit","recordExecution","cancel"]:r.state==="committed"?["amend","recordExecution","cancel"]:r.state==="active"&&r.kind!=="investment"?["amend","cancel","expire","settle"]:[];
const actionLabels={createDraft:"Create draft",editDraft:"Edit draft",commit:"Record documented commitment",recordExecution:"Record reviewed execution",amend:"Record evidenced amendment",cancel:"Record cancellation",expire:"Record expiry",settle:"Record settlement"};
function pretty(value){return typeof value==="object"&&value!==null?JSON.stringify(value):String(value??"")}
function Field({spec,value,onChange,choices}){
 const label=spec.label+(spec.required?" *":"");
 return <label className="block text-sm">{label}{choices?<select className={fieldClass} required={spec.required} value={value||""} onChange={e=>onChange(e.target.value)}><option value="">Select…</option>{choices.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:spec.type==="textarea"?<textarea className={fieldClass} rows={3} value={value||""} required={spec.required} maxLength={4000} onChange={e=>onChange(e.target.value)}/>:<input className={fieldClass} type={spec.type==="date"?"date":"text"} inputMode={["money","units"].includes(spec.type)?"decimal":undefined} required={spec.required} value={value||""} maxLength={256} onChange={e=>onChange(e.target.value)}/>}</label>;
}
export function FundraisingPage({kind,company,drafts}){
 const qc=useQueryClient();
 const q=useQuery({queryKey:["fundraising-register",scopePath()],queryFn:()=>request("fundraising/register")});
 const data=q.data;
 const pendingKey="captable-fundraising:"+scopePath()+":"+(company?.clientScope||"") + ":"+kind;
 const [recoverId,setRecoverId]=useState(()=>sessionStorage.getItem(pendingKey)),[recovered,setRecovered]=useState("");
 const recovery=useQuery({queryKey:["fundraising-request",scopePath(),recoverId],queryFn:()=>request("fundraising/register",{op:"requestStatus",requestId:recoverId}),enabled:!!recoverId});
 useEffect(()=>{if(recovery.data?.recorded){setRecovered("Previous action was recorded: "+recovery.data.result.record.reference+" · revision "+recovery.data.result.record.revision);sessionStorage.removeItem(pendingKey);setRecoverId(null);qc.invalidateQueries({queryKey:["fundraising-register"]});}},[recovery.data?.recorded,recoverId]);

 const [editing,setEditing]=useState(null),[terms,setTerms]=useState({}),[effectiveDate,setDate]=useState(dateToday()),[ev,setEv]=useState({reference:"",date:dateToday(),notes:"",roomId:"",fileId:""}),[issue,setIssue]=useState(""),[method,setMethod]=useState("conversion"),[cash,setCash]=useState(""),[selected,setSelected]=useState(null),[tab,setTab]=useState("register"),[pending,setPending]=useState(null);
 const history=useQuery({queryKey:["fundraising-history",scopePath(),selected],queryFn:()=>request("fundraising/register",{op:"history",id:selected}),enabled:!!selected});
 const mutate=useMutation({mutationFn:cmd=>request("fundraising/register",cmd),onSuccess:()=>{sessionStorage.removeItem(pendingKey);setRecoverId(null);setPending(null);setEditing(null);qc.invalidateQueries({queryKey:["fundraising-register"]});qc.invalidateQueries({queryKey:["fundraising-history"]});},onError:(_error,input)=>setRecoverId(input.requestId)});
 const open=(op,row=null)=>{
   setEditing({op,row});setTerms(row?{...row.terms}:Object.fromEntries(FUNDRAISING_FIELDS[kind].map(f=>[f.name,["mfn","proRata"].includes(f.name)?"no":kind==="safe"&&f.name==="type"?"POST_MONEY":f.type==="select"&&f.required?f.choices[0]:f.type==="date"&&f.required?dateToday():""])));setDate(op==="recordExecution"&&row?row.terms.issueDate:dateToday());setEv({reference:"",date:dateToday(),notes:"",roomId:"",fileId:""});setIssue("");setMethod("conversion");setCash("");setPending(null);
 };
 const isTerms=editing&&["createDraft","editDraft","amend"].includes(editing.op);
 const isEvidence=editing&&!["createDraft","editDraft"].includes(editing.op);
 const submit=e=>{
   e.preventDefault();
   const {op,row}=editing;
   const cmd={op,requestId:recoverId||crypto.randomUUID(),...(op==="createDraft"?{kind}:{id:row.id,expectedRevision:row.revision})};
   if(isTerms)cmd.terms=Object.fromEntries(Object.entries(terms).filter(([,v])=>v!==""));
   if(isEvidence){cmd.effectiveDate=effectiveDate;cmd.evidence=Object.fromEntries(Object.entries(ev).filter(([,v])=>v!==""))}
   if(op==="recordExecution")cmd.issueEventId=kind==="investment"?issue:"";
   if(op==="settle"){cmd.method=method;cmd.issueEventId=method==="conversion"?issue:"";cmd.cashAmount=method==="cash"?cash:"";}
   // Exact retry identity while pending; explicit change creates a new attempt
   // only after the user has checked the current record/revision.
   const same=pending&&JSON.stringify({...pending,requestId:""})===JSON.stringify({...cmd,requestId:""});
   const attempt=same?pending:cmd;
   sessionStorage.setItem(pendingKey,attempt.requestId);setPending(attempt);mutate.mutate(attempt);
 };
 const choicesFor=spec=>spec.type==="investor"?data.investors.map(i=>({value:i.id,label:i.name+" · "+(i.currentRelationship||"stakeholder")})):spec.type==="class"?data.classes.map(i=>({value:i.id,label:i.name})):spec.type==="select"?spec.choices.map(v=>({value:v,label:v})):null;
 const record=data?.records.filter(r=>r.kind===kind)||[];
 const linkedIssueNeeded=editing&&((editing.op==="recordExecution"&&kind==="investment")||(editing.op==="settle"&&method==="conversion"));
 const possibleIssues=data?.issues.filter(x=>!x.linked&&x.stakeholderId===editing?.row?.stakeholderId)||[];
 return <section className="space-y-5 max-w-6xl">
  <header className="space-y-1"><h1 className="text-2xl font-semibold">{title[kind]}</h1><p className="text-sm text-muted-foreground">Maintain exact terms, documented commitments and historical execution or settlement evidence. No funds, signature or securities are sent or issued here.</p></header>
  <div className="flex flex-wrap gap-2"><button type="button" className={tab==="register"?primary:btn} onClick={()=>setTab("register")}>Recorded instruments</button><button type="button" className={tab==="drafts"?primary:btn} onClick={()=>setTab("drafts")}>Existing workspace drafts</button></div>
  {recovered&&<p role="status" className="rounded border p-3">{recovered}</p>}
  {recoverId&&!recovery.data?.recorded&&<div className="rounded border p-3 text-sm">Previous request receipt not confirmed. Check the register and retry the same action and details; the original request ID is retained. <button type="button" className={btn} onClick={()=>recovery.refetch()}>Check prior receipt</button>{recovery.data&&!recovery.data.recorded&&<button type="button" className={btn} onClick={()=>{sessionStorage.removeItem(pendingKey);setRecoverId(null);setPending(null)}}>Start a separate new attempt</button>}</div>}
  {tab==="drafts"?<div className="space-y-2"><p className="text-sm text-muted-foreground">Previous planning records are preserved separately; they are not automatically promoted to the instrument register.</p>{drafts}</div>:q.error?<p role="alert">{q.error.message}</p>:!data?<p>Loading funding register…</p>:<>
   <div className="grid gap-2 sm:grid-cols-3">{data.summary.filter(r=>r.kind===kind).map(s=><div className="rounded border p-3" key={s.state}><p className="text-sm capitalize">{s.state} · {s.count}</p><p className="font-semibold">{data.currency} {s.capital}</p></div>)}</div>
   {!data.writeEnabled&&<p role="status" className="rounded border p-3">Recording is disabled for this deployment. Existing records remain readable.</p>}
   <button className={primary} disabled={!data.writeEnabled||!data.investors.length} onClick={()=>open("createDraft")}>Create {title[kind].toLowerCase()} draft</button>
   {!data.investors.length&&<p className="text-sm">Record a stakeholder in the securities register before preparing a new instrument.</p>}
   {record.length===0?<p className="rounded border p-4 text-sm">No recorded instruments yet.</p>:<div className="overflow-auto rounded border"><table className="w-full text-sm"><thead><tr className="text-left"><th className="p-2">Reference</th><th className="p-2">Investor</th><th className="p-2">Capital</th><th className="p-2">State</th><th className="p-2">Actions</th></tr></thead><tbody>{record.map(r=><tr key={r.id} className="border-t"><td className="p-2">{r.reference}</td><td className="p-2">{data.investors.find(i=>i.id===r.stakeholderId)?.name||"Recorded stakeholder"}</td><td className="p-2">{data.currency} {r.terms.capital}</td><td className="p-2 capitalize">{r.state} · r{r.revision}</td><td className="p-2 flex flex-wrap gap-1"><button type="button" className={btn} onClick={()=>setSelected(r.id)}>Terms and history</button>{data.writeEnabled&&availableActions(r).map(op=><button key={op} type="button" className={btn} onClick={()=>open(op,r)}>{actionLabels[op]}</button>)}</td></tr>)}</tbody></table></div>}
   {editing&&<form className="rounded border p-4 space-y-3" onSubmit={submit}><h2 className="font-medium">{actionLabels[editing.op]}</h2>
    {isTerms&&<div className="grid gap-3 sm:grid-cols-2">{FUNDRAISING_FIELDS[kind].map(spec=><Field key={spec.name} spec={spec} value={terms[spec.name]} choices={choicesFor(spec)} onChange={v=>setTerms(t=>{const next={...t,[spec.name]:v};if(kind==="safe"&&spec.name==="safeTemplate"&&v!=="CUSTOM"){next.type="POST_MONEY";next.mfn=v.startsWith("POST_MONEY_MFN")?"yes":"no";next.proRata=v.endsWith("_WITH_PRO_RATA")?"yes":"no";if(!v.startsWith("POST_MONEY_CAP"))delete next.valuationCap;if(!v.startsWith("POST_MONEY_DISCOUNT"))delete next.discountRate;}return next})}/>)}</div>}
    {isEvidence&&<><p className="text-sm">Record only the event that actually occurred and the supporting reviewed evidence.</p><div className="grid gap-3 sm:grid-cols-2"><Field spec={{label:"Actual effective date",type:"date",required:true}} value={effectiveDate} onChange={setDate}/><Field spec={{label:"Evidence date",type:"date",required:true}} value={ev.date} onChange={v=>setEv(e=>({...e,date:v}))}/><Field spec={{label:"Approval / execution / settlement evidence reference",required:true}} value={ev.reference} onChange={v=>setEv(e=>({...e,reference:v}))}/><Field spec={{label:"Evidence notes (explain amount differences)",type:"textarea"}} value={ev.notes} onChange={v=>setEv(e=>({...e,notes:v}))}/><Field spec={{label:"Optional existing data-room UUID"}} value={ev.roomId} onChange={v=>setEv(e=>({...e,roomId:v}))}/><Field spec={{label:"Optional committed file UUID"}} value={ev.fileId} onChange={v=>setEv(e=>({...e,fileId:v}))}/></div></>}
    {editing.op==="settle"&&<Field spec={{label:"Evidence of settlement method",required:true}} value={method} choices={[{value:"conversion",label:"Previously recorded issuance"},{value:"cash",label:"Previously recorded cash settlement"}]} onChange={setMethod}/>}
    {linkedIssueNeeded&&<Field spec={{label:"Company-local recorded issuance event",required:true}} value={issue} choices={possibleIssues.map(i=>({value:i.id,label:i.certificateId+" · "+i.quantity+" shares · "+i.effectiveDate}))} onChange={setIssue}/>}
    {editing.op==="settle"&&method==="cash"&&<Field spec={{label:"Actual evidenced cash settlement",type:"money",required:true}} value={cash} onChange={setCash}/>}
    <div className="flex flex-wrap gap-2"><button type="submit" className={primary} disabled={mutate.isPending}>{mutate.isPending?"Saving…":"Save record"}</button><button type="button" className={btn} disabled={mutate.isPending} onClick={()=>{setEditing(null);setPending(null)}}>Close</button></div>
    {mutate.error&&<p role="alert">{mutate.error.message} Retry unchanged details after checking the current record.</p>}
   </form>}
   {selected&&<div className="rounded border p-4 space-y-3"><div className="flex justify-between"><h2 className="font-medium">Immutable terms and history</h2><button className={btn} onClick={()=>setSelected(null)}>Close history</button></div>
    {history.error?<p role="alert">{history.error.message}</p>:!history.data?<p>Loading history…</p>:history.data.history.map(h=><article className="rounded border p-3 space-y-2" key={h.id}><h3 className="font-medium">{actionLabels[h.action]} · revision {h.revision}</h3><p className="text-sm text-muted-foreground">{h.recordedAt} · {h.actor}</p><dl className="grid sm:grid-cols-2 gap-2 text-sm">{Object.entries(h.after.terms).map(([k,v])=><div key={k}><dt>{k}</dt><dd className="break-all">{pretty(v)}</dd></div>)}</dl>{h.evidence&&<p className="text-sm">Evidence: {h.evidence.reference} ({h.evidence.status})</p>}{h.issuanceLink&&<p className="text-sm">Recorded issuance: {h.issuanceLink.certificateId}; exact consideration {data.currency} {h.issuanceLink.consideration}; difference to instrument capital {data.currency} {h.issuanceLink.difference}</p>}{h.settlement&&<p className="text-sm">Settlement: {h.settlement.method} {h.settlement.cashAmount||h.settlement.consideration}</p>}</article>)}
   </div>}
  </>}
 </section>;
}
