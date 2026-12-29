// Bounded, local visual execution receipts. Uses original CapTable's pdf-lib
// pin; never changes the committed source or applies a certificate signature.
import { PDFDocument, PDFDict, PDFArray, PDFRawStream, PDFName, PDFNumber, PDFParser, StandardFonts, rgb } from "pdf-lib";
import { uuid } from "./companies.mjs";
import pako from "pako";
const {Inflate}=pako;
export const PDF_MAX=5*1024*1024, DERIVED_MAX=10*1024*1024;
export const MAX_FIELDS=32, MAX_PAGES=40;
const TYPES=["signature","text","textarea","number","email","date","datetime","checkbox","select"];
const deniedKeys=new Set(["/JS","/JavaScript","/Launch","/OpenAction","/AA","/RichMedia","/EmbeddedFiles","/XFA","/SubmitForm","/ImportData"]);
const own=(o,k)=>Object.hasOwn(o,k);
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));
const bounded=(v,max,required=true)=>typeof v==="string"&&v.length<=max&&(!required||!!v.trim())&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const coordinate=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=1;
const emailOf=v=>typeof v==="string"?v.trim().toLowerCase():"";
export function normalizeFields(raw,recipients){
 if(!Array.isArray(raw)||!raw.length||raw.length>MAX_FIELDS)throw Error("Choose one to 32 template fields");
 const seen=new Set(),allowed=new Set(recipients.map(r=>r.email));
 const fields=raw.map(f=>{
  if(!exact(f,["id","page","x","y","width","height","type","recipientEmail","label","required","options"])||!uuid(f.id)||seen.has(f.id)||!Number.isInteger(f.page)||f.page<1||f.page>MAX_PAGES||!coordinate(f.x)||!coordinate(f.y)||!coordinate(f.width)||!coordinate(f.height)||f.width<0.02||f.height<0.01||f.x+f.width>1.0000001||f.y+f.height>1.0000001||!TYPES.includes(f.type)||!allowed.has(emailOf(f.recipientEmail))||!bounded(f.label,100)||typeof f.required!=="boolean"||!Array.isArray(f.options)||f.options.length>20||f.options.some(v=>!bounded(v,80))||new Set(f.options).size!==f.options.length||(f.type==="select"?f.options.length<1:f.options.length!==0))throw Error("Invalid template field or recipient");
  seen.add(f.id);
  const n=v=>Math.round(v*1000000)/1000000;
  return {id:f.id,page:f.page,x:n(f.x),y:n(f.y),width:n(f.width),height:n(f.height),type:f.type,recipientEmail:emailOf(f.recipientEmail),label:f.label.trim(),required:f.type==="signature"?true:f.required,options:f.options};
 });
 for(let i=0;i<fields.length;i++)for(let j=0;j<i;j++){
  const a=fields[i],b=fields[j];
  if(a.page===b.page&&a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height)throw Error("Template fields must not overlap");
 }
 return fields;
}
function inspectObjects(doc){
 let count=0;
 const seen=new Set();
 function walk(o,depth){
  if(depth>64||++count>200000)throw Error("PDF object complexity exceeds limits");
  if(!o||typeof o!=="object"||seen.has(o))return;
  seen.add(o);
  if(o instanceof PDFRawStream){walk(o.dict,depth+1);return}
  if(o instanceof PDFDict)for(const k of o.keys()){
   if(deniedKeys.has(k.asString()))throw Error("PDF contains active or embedded content; provide a flattened copy");
   const v=o.get(k);if(v instanceof PDFName&&deniedKeys.has(v.asString()))throw Error("PDF contains active content");
   walk(v,depth+1);
  }else if(o instanceof PDFArray)for(let i=0;i<o.size();i++)walk(o.get(i),depth+1);
 }
 for(const [,obj] of doc.context.enumerateIndirectObjects())walk(obj,0);
}
// pdf-lib decodes structural object/xref streams while parsing. Guard the
// pinned parser before that decode, not after allocating the inflated stream.
const STRUCTURE_MAX=16*1024*1024;
class BoundedPDFParser extends PDFParser {
 constructor(bytes){super(bytes,Infinity,true,false);this.structureBytes=0;this.structureObjects=0;}
 async parseDocument(){try{return await super.parseDocument()}catch(e){throw this.boundaryError||e}}
 parseDictOrStream(){try{return this.boundedStream(super.parseDictOrStream())}catch(e){this.boundaryError=e;throw e}}
 boundedStream(o){
  if(!(o instanceof PDFRawStream))return o;
  const type=o.dict.lookup(PDFName.of("Type"));
  if(type!==PDFName.of("ObjStm")&&type!==PDFName.of("XRef"))return o;
  const readNum=(name,max)=>{
   const n=o.dict.lookup(PDFName.of(name));
   if(!(n instanceof PDFNumber)||!Number.isSafeInteger(n.asNumber())||n.asNumber()<0||n.asNumber()>max)throw Error("PDF structural object limit exceeded");
   return n.asNumber();
  };
  if(type===PDFName.of("ObjStm")){this.structureObjects+=readNum("N",10000);readNum("First",STRUCTURE_MAX);if(this.structureObjects>10000)throw Error("PDF structural object limit exceeded")}
  else{
   const size=readNum("Size",100000),w=o.dict.lookup(PDFName.of("W")),index=o.dict.lookup(PDFName.of("Index"));
   if(!(w instanceof PDFArray)||w.size()!==3||Array.from({length:3},(_,i)=>w.lookup(i)).some(v=>!(v instanceof PDFNumber)||!Number.isSafeInteger(v.asNumber())||v.asNumber()<0||v.asNumber()>8))throw Error("Unsupported PDF xref widths");
   if(index){if(!(index instanceof PDFArray)||index.size()%2||index.size()>2000)throw Error("Unsupported PDF xref index");let total=0;for(let i=0;i<index.size();i+=2){const first=index.lookup(i),count=index.lookup(i+1);if(!(first instanceof PDFNumber)||!(count instanceof PDFNumber)||!Number.isSafeInteger(first.asNumber())||!Number.isSafeInteger(count.asNumber())||first.asNumber()<0||count.asNumber()<0||first.asNumber()+count.asNumber()>size)throw Error("Unsupported PDF xref index");total+=count.asNumber()}if(total>100000)throw Error("PDF xref entry limit exceeded")}
  }
  const contents=o.getContents(),filter=o.dict.lookup(PDFName.of("Filter")),params=o.dict.lookup(PDFName.of("DecodeParms"));
  if(params)throw Error("Unsupported PDF structural decode parameters");
  if(!filter){this.structureBytes+=contents.length;if(this.structureBytes>STRUCTURE_MAX)throw Error("PDF structural decoded byte limit exceeded");return o}
  if(filter!==PDFName.of("FlateDecode")&&!(filter instanceof PDFArray&&filter.size()===1&&filter.lookup(0)===PDFName.of("FlateDecode")))throw Error("Unsupported PDF structural stream filter");
  const inflater=new Inflate({chunkSize:65536});
  inflater.onData=chunk=>{this.structureBytes+=chunk.length;if(this.structureBytes>STRUCTURE_MAX)throw Error("PDF structural decoded byte limit exceeded")};
  inflater.push(contents,true);if(inflater.err)throw Error("Invalid PDF structural compression");
  return o;
 }
}
export async function inspectPdf(data,fields=[]){
 if(!(data instanceof Uint8Array)||data.length<8||data.length>PDF_MAX||String.fromCharCode(...data.slice(0,5))!=="%PDF-")throw Error("Choose a PDF up to 5 MiB");
 const pdf=new PDFDocument(await new BoundedPDFParser(data).parseDocument(),false,false);
 if(pdf.isEncrypted)throw Error("Encrypted PDF is not supported");
 inspectObjects(pdf);
 const pages=pdf.getPages();
 if(!pages.length||pages.length>MAX_PAGES)throw Error("PDF page limit is 40");
 for(const f of fields){
  const p=pages[f.page-1];if(!p)throw Error("Template field refers to a missing page");
  const box=p.getCropBox(),rotation=((p.getRotation().angle%360)+360)%360;
  if(rotation!==0)throw Error("Place fields on unrotated pages; use a flattened/rotated copy for this page");
  if(![box.x,box.y,box.width,box.height].every(Number.isFinite)||box.width<24||box.height<24||box.width>2000||box.height>2000||f.width*box.width<24||f.height*box.height<10||f.x+f.width>1||f.y+f.height>1)throw Error("Field falls outside the supported visible PDF page or is too small");
 }
 return pdf;
}
function valueFor(f,value){
 switch(f.type){
 case "checkbox": if(typeof value!=="boolean"||(f.required&&!value))throw Error("Check "+f.label);return value;
 case "number": if(!bounded(value,64)||! /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value))throw Error("Enter a valid number for "+f.label);return value;
 case "email": if(!bounded(value,254)||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))throw Error("Enter a valid email for "+f.label);return value;
 case "date": if(!bounded(value,10)||! /^\d{4}-\d{2}-\d{2}$/.test(value)||isNaN(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw Error("Enter a valid date for "+f.label);return value;
 case "datetime": if(!bounded(value,16)||! /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)||isNaN(Date.parse(value+"Z"))||new Date(value+"Z").toISOString().slice(0,16)!==value)throw Error("Enter a valid date/time for "+f.label);return value;
 case "select": if(!f.options.includes(value))throw Error("Choose an option for "+f.label);return value;
 default: if(!bounded(value,f.type==="textarea"?500:160))throw Error("Complete "+f.label);return value;
 }
}
export function normalizeValues(fields,identity,command){
 const relevant=fields.filter(f=>f.recipientEmail===emailOf(identity.email));
 if(command.decision!=="accept"){
  if(command.fieldValues!==undefined&&Object.keys(command.fieldValues||{}).length)throw Error("A decline cannot submit field values");
  return {};
 }
 const raw=command.fieldValues??{};
 if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).some(k=>!relevant.some(f=>f.id===k&&f.type!=="signature")))throw Error("Field is not assigned to this recipient");
 const result={};
 for(const f of relevant){
  if(f.type==="signature"){result[f.id]=command.name.trim();continue}
  const value=raw[f.id];
  if(value===undefined||value===""){
   if(f.required)throw Error("Complete "+f.label);
   continue;
  }
  result[f.id]=valueFor(f,value);
 }
 return result;
}
const printable=v=>String(v).replace(/[^\x20-\x7e\n]/gu,ch=>"\\u{"+ch.codePointAt(0).toString(16)+"}");
function wrap(value,font,size,width){
 const text=printable(value),lines=[];
 for(const paragraph of text.split("\n")){
  let current="";
  for(const char of paragraph){if(current&&font.widthOfTextAtSize(current+char,size)>width){lines.push(current);current=""}current+=char}
  lines.push(current);
 }
 return lines;
}
export async function renderCompletedPdf(data,envelope){
 const pdf=await inspectPdf(data,envelope.fields);
 const font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const receipts=envelope.recipients.map(r=>r.evidence);
 if(receipts.some(r=>!r||r.action!=="accepted"||r.documentSha256!==envelope.document.sha256))throw Error("Completed evidence is inconsistent");
 for(const field of envelope.fields){
  const receipt=receipts.find(r=>r.actorEmail.toLowerCase()===field.recipientEmail),value=receipt?.fieldValues?.[field.id];
  if(value===undefined){if(field.required)throw Error("Required field evidence missing");continue}
  const page=pdf.getPage(field.page-1),box=page.getCropBox();
  const x=box.x+field.x*box.width,y=box.y+(1-field.y-field.height)*box.height,w=field.width*box.width,h=field.height*box.height;
  page.drawRectangle({x,y,width:w,height:h,borderWidth:0.7,borderColor:rgb(.1,.35,.65),color:rgb(.95,.97,1),opacity:.82});
  const size=Math.min(10,Math.max(6,h-4)),lineHeight=size+2,lines=wrap(typeof value==="boolean"?(value?"Checked":"Unchecked"):value,font,size,w-4);
  const capacity=Math.max(1,Math.floor((h-3)/lineHeight));
  if(lines.length>capacity){lines.length=capacity;lines[capacity-1]="See receipt";}
  for(let i=0;i<lines.length;i++)page.drawText(lines[i],{x:x+2,y:y+h-2-size-i*lineHeight,font,size,color:rgb(.05,.14,.25)});
 }
 let page,y;const add=()=>{page=pdf.addPage([595.28,841.89]);y=795;page.drawText("CapTable electronic consent evidence",{x:48,y,font:bold,size:16});y-=28;};add();
 const write=(label,value)=>{
  for(const line of wrap(label+": "+value,font,10,499)){
   if(y<50)add();
   page.drawText(line,{x:48,y,font,size:10,color:rgb(.07,.11,.17)});y-=14;
  }
  y-=4;
 };
 write("Notice","Visual receipt of authenticated electronic consent; not a certificate-signed PDF. The immutable original and evidence JSON remain the source of record. Unicode characters may appear as code-point escapes.");
 write("Request",envelope.id);write("Title",envelope.title);write("Original file",envelope.document.name);write("Original SHA-256",envelope.document.sha256);write("Completed",envelope.completedAt);
 for(const receipt of receipts){
  write("Signature",receipt.signatureName);write("Time",receipt.occurredAt);write("Evidence event",receipt.eventId);
  for(const field of envelope.fields.filter(f=>f.recipientEmail===receipt.actorEmail.toLowerCase()))if(own(receipt.fieldValues??{},field.id))write(field.label,receipt.fieldValues[field.id]);
 }
 pdf.setTitle("CapTable electronic consent evidence "+envelope.id);
 pdf.setProducer("CapTable Worker");pdf.setCreator("CapTable Worker");
 const time=new Date(envelope.completedAt);pdf.setCreationDate(time);pdf.setModificationDate(time);
 const result=await pdf.save({useObjectStreams:false,addDefaultPage:false,updateFieldAppearances:false});
 if(result.length>DERIVED_MAX)throw Error("Completed PDF exceeds 10 MiB");
 return result;
}
