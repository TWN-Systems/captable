import {useEffect,useState,useRef} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import countries from "@/lib/countries";
import {getCompanyTypes} from "@/lib/company-types";
import {getStates,hasStateList,getPostalCodeLabel} from "@/lib/states";
import {request} from "./bridge.jsx";

const fieldClass="block w-full rounded-md border bg-background px-3 py-2";
const buttonClass="rounded-md border px-3 py-2 font-medium";
const primaryClass="rounded-md bg-primary text-primary-foreground px-4 py-2 font-medium disabled:opacity-50";
function imageURL(kind){const selected=location.pathname.match(/^\/company\/([0-9a-f-]{36})(?:\/|$)/)?.[1];return "/api/captable/v1/"+(selected?"company/"+selected+"/":"")+"settings/"+kind+"/image";}
export function CompanyProfile({kind,company}){
 const qc=useQueryClient(),key=["company-profile",kind];
 const q=useQuery({queryKey:key,queryFn:()=>request("settings/"+kind)});
 const [fields,setFields]=useState(null),[revision,setRevision]=useState(0),[message,setMessage]=useState(""),[file,setFile]=useState(null);
 const pending=useRef(null);
 useEffect(()=>{if(q.data){setFields({...q.data.fields});setRevision(q.data.revision);}},[q.data]);
 const complete=async saved=>{pending.current=null;setFile(null);setMessage("Saved revision "+saved.revision);await qc.invalidateQueries({queryKey:key});};
 const mutate=useMutation({mutationFn:async action=>{
  // Keep a stable request ID in memory for exact retry; after reload GET
  // recovers persisted fields/revision. Revision checks prevent dual saves.
  const snapshot=action==="save"?JSON.stringify({action,fields,revision}):JSON.stringify({action,revision,name:file?.name,size:file?.size,lastModified:file?.lastModified});
  if(pending.current?.snapshot!==snapshot)pending.current={snapshot,requestId:crypto.randomUUID()};
  const requestId=pending.current.requestId;
  if(action==="upload"){
   const reply=await fetch(imageURL(kind),{method:"POST",headers:{"Content-Type":file.type,"X-Request-Id":requestId,"X-Expected-Revision":String(revision)},body:file,redirect:"error"});
   const result=await reply.json();if(!reply.ok)throw Error(result.error);return result;
  }
  return request("settings/"+kind,action==="save"?{op:"save",requestId,expectedRevision:revision,fields}:{op:"clear-image",requestId,expectedRevision:revision});
 },onSuccess:complete,onError:e=>setMessage(e.message)});
 const editable=Boolean(q.data?.canWrite);
 const dirty=fields&&q.data&&JSON.stringify(fields)!==JSON.stringify(q.data.fields);
 const update=(name,value)=>setFields(old=>({...old,[name]:value,...(name==="country"?{state:""}:{})}));
 const input=(name,label,type="text",required=false)=> <label className="block">{label}<input className={fieldClass} name={name} value={fields[name]} type={type} required={required} onChange={e=>update(name,e.target.value)} /></label>;
 const select=(name,label,options,required=false)=><label className="block">{label}<select className={fieldClass} name={name} value={fields[name]} required={required} onChange={e=>update(name,e.target.value)}><option value="">Select…</option>{options.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label>;
 const regions=(name,label,country)=>{const values=getStates(country);return hasStateList(country)?select(name,label,values.map(x=>({value:x.abbreviation,label:x.name}))):input(name,label)};
 const org=kind==="company",heading=org?"Company settings":"Profile";
 return <section className="mx-auto w-full max-w-4xl space-y-5"><header><h1 className="text-xl font-semibold">{heading}</h1><p className="text-sm text-muted-foreground">{org?"Maintain workspace contact and incorporation records.":"Manage your personal workspace profile."}</p></header>
 {q.error?<p role="alert">{q.error.message}</p>:!fields?<p>Loading settings…</p>:<>
 <div className="rounded-lg border p-4 space-y-2"><h2 className="font-medium">{org?"Company identity":"Verified login"}</h2>{org?<dl className="grid gap-2 sm:grid-cols-3"><div><dt className="text-sm text-muted-foreground">Registered workspace identity</dt><dd>{q.data.identity.name}</dd></div><div><dt className="text-sm text-muted-foreground">Incorporation jurisdiction</dt><dd>{q.data.identity.country}</dd></div><div><dt className="text-sm text-muted-foreground">Reporting currency</dt><dd>{q.data.identity.currency}</dd></div></dl>:<p>{q.data.identity.loginEmail}</p>}<p className="text-xs text-muted-foreground">{org?"Changing the financial identity, jurisdiction or currency requires a separate reconciled change.":"Sign-in identity is controlled by your identity provider; work email is a separate editable preference."}</p></div>
 <div className="rounded-lg border p-4 flex flex-wrap gap-4 items-center">{q.data.image?<img className="h-20 w-20 rounded-md border object-contain" src={imageURL(kind)+"?revision="+revision} alt={org?"Company logo":"Profile avatar"}/>:<div className="h-20 w-20 rounded-md border bg-muted flex items-center justify-center text-lg">{(org?fields.displayName:fields.fullName||q.data.identity.loginEmail).slice(0,2).toUpperCase()}</div>}<div className="space-y-2"><h2 className="font-medium">{org?"Company logo":"Personal avatar"}</h2>{q.data.imageSupported&&editable?<><label className="block text-sm">Choose PNG or JPEG (1 MiB max)<input type="file" accept="image/png,image/jpeg" onChange={e=>setFile(e.target.files?.[0]||null)} /></label><div className="flex gap-2"><button className={primaryClass} type="button" disabled={!file||mutate.isPending||dirty} onClick={()=>mutate.mutate("upload")}>Upload privately</button>{dirty&&<span className="text-xs">Save settings before changing the image.</span>}{q.data.image&&<button className={buttonClass} type="button" disabled={mutate.isPending||dirty} onClick={()=>mutate.mutate("clear-image")}>Remove image</button>}</div></>:<p className="text-sm text-muted-foreground">{!q.data.imageSupported?"Private image storage is not configured.":"Image changes require permission."}</p>}</div></div>
 <form onSubmit={e=>{e.preventDefault();setMessage("");mutate.mutate("save")}}><fieldset className="space-y-4" disabled={!editable||mutate.isPending}><div className="rounded-lg border p-4 space-y-3"><h2 className="font-medium">{org?"Company contact":"Personal details"}</h2><div className="grid gap-3 sm:grid-cols-2">{org?<>{input("displayName","Workspace display name","text",true)}{input("website","Website","url")}{input("contactEmail","Contact email","email")}</>:<>{input("fullName","Full name","text",true)}{input("jobTitle","Job title")}{input("workEmail","Work email","email")}{input("timezone","Timezone (IANA identifier)")}</>}</div></div>
 {org&&<><div className="rounded-lg border p-4 space-y-3"><h2 className="font-medium">Business address</h2><div className="grid gap-3 sm:grid-cols-2">{input("streetAddress","Street address")}{input("city","City")}{select("country","Address country",countries.map(c=>({value:c.code,label:c.name})),true)}{regions("state","State / region",fields.country)}{input("zipcode",getPostalCodeLabel(fields.country))}</div></div><div className="rounded-lg border p-4 space-y-3"><h2 className="font-medium">Incorporation details</h2><div className="grid gap-3 sm:grid-cols-2">{select("incorporationType","Entity type",getCompanyTypes(q.data.identity.country))}{input("incorporationDate","Incorporation date","date")}{regions("incorporationState","Incorporation state / region",q.data.identity.country)}</div></div></>}
 <div className="flex justify-between items-center"><span className="text-xs text-muted-foreground">Revision {revision}</span><button className={primaryClass} disabled={!editable||mutate.isPending} type="submit">{mutate.isPending?"Saving…":"Save settings"}</button></div></fieldset></form>
 {message&&<p role={mutate.isError?"alert":"status"}>{message}</p>}{!editable&&<p role="status">You have read-only access to these company settings.</p>}
 </>}
 </section>;
}
