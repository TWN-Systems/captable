import {useEffect,useRef,useState} from "react";
import {getDocument} from "pdfjs-dist/legacy/build/pdf.mjs";
// Use PDF.js's shipped in-bundle fake worker (no remote CDN, dynamic script or
// blob-worker CSP expansion). PDF code never executes document JavaScript.
import "pdfjs-dist/legacy/build/pdf.worker.mjs";
const fieldClass="rounded border px-2 py-2 text-sm bg-background";
const types=["signature","text","textarea","number","email","date","datetime","checkbox","select"];
const colors=["#2069a6","#7855b7","#187a64","#ac6718","#ab4058"];
const clamp=n=>Math.max(0,Math.min(1,n));
const fmt=n=>Math.round(n*10000)/10000;
export function PdfPreview({url,fields=[],onPlace,disabled=false}){
 const [pdf,setPdf]=useState(null),[page,setPage]=useState(1),[error,setError]=useState(""),[geometry,setGeometry]=useState(null),[drag,setDrag]=useState(null);
 const canvas=useRef(null),container=useRef(null),start=useRef(null);
 useEffect(()=>{
  const abort=new AbortController();let task,disposed=false;
  setPdf(null);setPage(1);setGeometry(null);setError("");
  (async()=>{
   const response=await fetch(url,{signal:abort.signal,cache:"no-store",redirect:"error"});
   if(!response.ok)throw Error("Unable to load verified document");
   const data=new Uint8Array(await response.arrayBuffer());
   if(data.length<8||data.length>5*1024*1024)throw Error("PDF preview limit is 5 MiB");
   task=getDocument({data,isEvalSupported:false,enableXfa:false,disableAutoFetch:true,disableStream:true,useSystemFonts:true,maxImageSize:4000000,stopAtErrors:true});
   const doc=await task.promise;
   if(doc.numPages<1||doc.numPages>40)throw Error("PDF preview limit is 40 pages");
   if(!disposed)setPdf(doc);
  })().catch(e=>{if(!disposed&&e.name!=="AbortError")setError(e.message)});
  return()=>{disposed=true;abort.abort();task?.destroy().catch(()=>{})};
 },[url]);
 useEffect(()=>{
  let cancel=false,render;
  setGeometry(null);setError("");
  if(pdf)(async()=>{
   const p=await pdf.getPage(page),base=p.getViewport({scale:1});
   if(base.width<24||base.height<24||base.width>2000||base.height>2000)throw Error("Page dimensions outside supported bounds");
   const viewport=p.getViewport({scale:Math.min(1.35,650/base.width,850/base.height)});
   if(cancel)return;
   const target=canvas.current;
   target.width=Math.ceil(viewport.width);target.height=Math.ceil(viewport.height);
   render=p.render({canvas:target,canvasContext:target.getContext("2d"),viewport});
   await render.promise;
   if(!cancel)setGeometry({rotation:p.rotate,width:base.width,height:base.height});
  })().catch(e=>{if(!cancel)setError(e.message)});
  return()=>{cancel=true;render?.cancel()};
 },[pdf,page]);
 const coords=e=>{const r=container.current.getBoundingClientRect();return {x:clamp((e.clientX-r.left)/r.width),y:clamp((e.clientY-r.top)/r.height)}};
 const box=(a,b)=>({page,x:fmt(Math.min(a.x,b.x)),y:fmt(Math.min(a.y,b.y)),width:fmt(Math.abs(b.x-a.x)),height:fmt(Math.abs(b.y-a.y))});
 const ready=Boolean(geometry&&geometry.rotation%360===0&&onPlace&&!disabled);
 return <div className="space-y-2">
 {error?<p role="alert">{error}</p>:null}
 {pdf?<div className="flex gap-2 items-center"><button type="button" className={fieldClass} disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous page</button><span>Page {page} of {pdf.numPages}</span><button type="button" className={fieldClass} disabled={page>=pdf.numPages} onClick={()=>setPage(p=>p+1)}>Next page</button></div>:!error?<p>Loading verified PDF…</p>:null}
 <div className="max-w-full overflow-auto">
 <div ref={container} className="relative inline-block border bg-white select-none" style={{touchAction:ready?"none":"auto",cursor:ready?"crosshair":"default"}}
  onPointerDown={e=>{if(!ready||e.button!==0)return;container.current.setPointerCapture(e.pointerId);start.current=coords(e);setDrag(box(start.current,start.current))}}
  onPointerMove={e=>{if(start.current)setDrag(box(start.current,coords(e)))}}
  onPointerUp={e=>{if(!start.current)return;const f=box(start.current,coords(e));start.current=null;setDrag(null);if(f.width*geometry.width>=24&&f.height*geometry.height>=10)onPlace(f)}}
  onPointerCancel={()=>{start.current=null;setDrag(null)}}>
  <canvas ref={canvas} aria-label={"PDF page "+page} className="block max-w-full h-auto"/>
  {geometry?fields.filter(f=>f.page===page).map((f,i)=><div key={f.id} className="absolute overflow-hidden text-[10px] font-semibold pointer-events-none" style={{left:f.x*100+"%",top:f.y*100+"%",width:f.width*100+"%",height:f.height*100+"%",backgroundColor:"#e9f1ffbb",border:"2px solid "+colors[i%colors.length],color:"#113655"}}>{f.label} · {f.recipientEmail}</div>):null}
  {drag?<div className="absolute border-2 border-blue-600 bg-blue-100/50 pointer-events-none" style={{left:drag.x*100+"%",top:drag.y*100+"%",width:drag.width*100+"%",height:drag.height*100+"%"}}/>:null}
 </div></div>
 {onPlace&&geometry&&geometry.rotation%360!==0?<p className="text-sm">Rotated pages can be viewed but must be flattened before placing fields.</p>:null}
 {ready?<button type="button" className={fieldClass} onClick={()=>onPlace({page,x:.1,y:.1,width:.35,height:.07})}>Add field on this page</button>:null}
 </div>
}
export function PdfTemplateEditor({url,recipients,fields,onChange,disabled}){
 const [error,setError]=useState("");
 const add=position=>{
  if(fields.length>=32){setError("Maximum 32 template fields");return}
  const recipient=recipients.find(r=>r.email.trim()&&r.email.includes("@"));
  if(!recipient){setError("Enter a recipient email before placing a field");return}
  setError("");onChange([...fields,{id:crypto.randomUUID(),...position,type:"signature",recipientEmail:recipient.email.trim().toLowerCase(),label:"Signature "+(fields.length+1),required:true,options:[]}]);
 };
 const update=(id,key,value)=>onChange(fields.map(f=>f.id===id?{...f,[key]:value,...(key==="type"&&value!=="select"?{options:[]}:{}),...(key==="type"&&value==="signature"?{required:true}:{})}:f));
 return <section className="rounded border p-3 space-y-3"><h3 className="font-medium">PDF template field placement</h3><p className="text-sm text-muted-foreground">Drag a rectangle directly on the actual page, or add a field with the keyboard and edit its proportional coordinates. Assign every field to a recipient.</p><PdfPreview url={url} fields={fields} onPlace={add} disabled={disabled}/>{error?<p role="alert">{error}</p>:null}
 {fields.map((f,i)=><fieldset disabled={disabled} key={f.id} className="border rounded p-3 grid sm:grid-cols-2 gap-2"><legend>Field {i+1}</legend>
 <label>Field label<input className={fieldClass+" w-full"} required value={f.label} maxLength={100} onChange={e=>update(f.id,"label",e.target.value)}/></label><label>Field type<select className={fieldClass+" w-full"} value={f.type} onChange={e=>update(f.id,"type",e.target.value)}>{types.map(t=><option key={t}>{t}</option>)}</select></label>
 <label>Assigned recipient<select className={fieldClass+" w-full"} required value={f.recipientEmail} onChange={e=>update(f.id,"recipientEmail",e.target.value)}><option value="">Select recipient</option>{recipients.filter(r=>r.email.trim()).map(r=><option key={r.email} value={r.email.trim().toLowerCase()}>{r.email}</option>)}</select></label>
 <label className="flex gap-2 items-center"><input type="checkbox" checked={f.required} disabled={f.type==="signature"} onChange={e=>update(f.id,"required",e.target.checked)}/> Required</label>
 {[["page","Page",1,40,1],["x","Left",0,1,.0001],["y","Top",0,1,.0001],["width","Width",.02,1,.0001],["height","Height",.01,1,.0001]].map(([k,label,min,max,step])=><label key={k}>{label}<input type="number" className={fieldClass+" w-full"} required min={min} max={max} step={step} value={f[k]} onChange={e=>update(f.id,k,Number(e.target.value))}/></label>)}
 {f.type==="select"?<label className="sm:col-span-2">Options (one per line)<textarea className={fieldClass+" w-full"} value={f.options.join("\n")} onChange={e=>update(f.id,"options",e.target.value.split("\n"))}/></label>:null}
 <button type="button" className={fieldClass} onClick={()=>onChange(fields.filter(r=>r.id!==f.id))}>Remove field {i+1}</button></fieldset>)}</section>
}
export function AssignedFieldInputs({fields,values,onChange}){
 return <fieldset className="space-y-2"><legend className="font-medium">Your assigned fields</legend>{fields.map(f=>{
  if(f.type==="signature")return <p key={f.id} className="text-sm">{f.label}: uses your signing name above.</p>;
  const props={id:f.id,value:values[f.id]??"",className:fieldClass+" w-full",required:f.required,onChange:e=>onChange(f.id,e.target.value)};
  return <label className="block" key={f.id}>{f.label}{f.required?" *":""}
   {f.type==="checkbox"?<input type="checkbox" className="ml-2" checked={values[f.id]===true} onChange={e=>onChange(f.id,e.target.checked)}/>:f.type==="select"?<select {...props}><option value="">Select</option>{f.options.map(o=><option key={o}>{o}</option>)}</select>:f.type==="textarea"?<textarea {...props} maxLength={500}/>:<input {...props} type={{date:"date",datetime:"datetime-local",email:"email",number:"text"}[f.type]||"text"} inputMode={f.type==="number"?"decimal":undefined} maxLength={160}/>}
  </label>
 })}</fieldset>
}
