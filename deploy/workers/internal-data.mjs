// Read-only Opsfold source adapter. The deployment operator, not a caller,
// binds exactly one local legal company to an upstream company. Never fall
// back to caller-selected company IDs or expose tax IDs/addresses/emails.
const MAX_BYTES=1024*1024, TIMEOUT=5000;
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const str=(v,max=512)=>typeof v==='string'&&v.length<=max;
const amount=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e18;
const shares=v=>Number.isSafeInteger(v)&&v>=0;
function origin(env){
 if(env.OPSFOLD&&typeof env.OPSFOLD.fetch==='function')return {base:'https://opsfold.internal',invoke:(url,init)=>env.OPSFOLD.fetch(url,init)};
 if(!env.OPSFOLD_URL||!env.OPSFOLD_TOKEN)return null;
 try{const url=new URL(env.OPSFOLD_URL);if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)return null;return {base:url.origin,invoke:(url,init)=>fetch(url,init)}}catch{return null}
}
async function boundedJson(response){
 if(!response.ok||!response.body||!response.headers.get('content-type')?.toLowerCase().includes('application/json'))throw Error('Invalid upstream response');
 const reader=response.body.getReader(),parts=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_BYTES){await reader.cancel();throw Error('Upstream body too large')}parts.push(value)}
 const bytes=new Uint8Array(size);let pos=0;for(const part of parts){bytes.set(part,pos);pos+=part.length}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
async function get(target,path,env){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),TIMEOUT);
 try{const headers={accept:'application/json','x-captable-member':env.OPSFOLD_COMPANY_ID};if(env.OPSFOLD_TOKEN)headers.authorization='Bearer '+env.OPSFOLD_TOKEN;
  return await boundedJson(await target.invoke(target.base+'/api/captable/v1/'+encodeURIComponent(env.OPSFOLD_COMPANY_ID)+path,{method:'GET',headers,redirect:'manual',signal:controller.signal}));
 }finally{clearTimeout(timer)}
}
function finance(v,id){
 if(!v||v.companyId!==id||!str(v.companyName,160)||v.currency!=='AUD'||!str(v.stateStatus,100)||!str(v.valuationBasis,4096)||!shares(v.issuedShares)||!amount(v.currentEquityValuationAud)||!amount(v.valuePerIssuedShareAud)||!Array.isArray(v.positions)||v.positions.length>2000)throw Error('Invalid or foreign finance response');
 const positions=v.positions.map(p=>{if(!p||!str(p.holder,256)||!shares(p.shares)||!amount(p.ownershipPercent)||p.ownershipPercent<0||p.ownershipPercent>100||!amount(p.impliedValueAud))throw Error('Invalid position');return {holder:p.holder,shares:p.shares,ownershipPercent:p.ownershipPercent,impliedValueAud:p.impliedValueAud}});
 return {companyName:v.companyName,currency:v.currency,stateStatus:v.stateStatus,valuationBasis:v.valuationBasis,issuedShares:v.issuedShares,currentEquityValuationAud:v.currentEquityValuationAud,valuePerIssuedShareAud:v.valuePerIssuedShareAud,positions};
}
function stakeholders(v){
 if(!v||!Array.isArray(v.data)||v.data.length>2000||!v.meta||typeof v.meta.hasNextPage!=='boolean'||typeof v.meta.hasPreviousPage!=='boolean')throw Error('Invalid stakeholders response');
 return {records:v.data.map(p=>{if(!p||!safeId(p.id)||!str(p.name,256)||!str(p.stakeholderType,128)||!str(p.currentRelationship,128))throw Error('Invalid stakeholder');return {id:p.id,name:p.name,stakeholderType:p.stakeholderType,currentRelationship:p.currentRelationship}}),partial:v.meta.hasNextPage||v.meta.hasPreviousPage};
}
export async function readInternalData(env,localCompanyId){
 if(!safeId(localCompanyId)||!safeId(env.OPSFOLD_LOCAL_COMPANY_ID)||localCompanyId!==env.OPSFOLD_LOCAL_COMPANY_ID||!safeId(env.OPSFOLD_COMPANY_ID))return {source:'local',status:'not-linked',finance:null,stakeholders:null};
 const target=origin(env);if(!target)return {source:'local',status:'not-configured',finance:null,stakeholders:null};
 // A service binding is the private trusted boundary. HTTPS origins require
 // a scoped credential and are never supplied by users or requests.
 const result=await Promise.allSettled([get(target,'/finance/state',env).then(v=>finance(v,env.OPSFOLD_COMPANY_ID)),get(target,'/stakeholders',env).then(stakeholders)]);
 const f=result[0].status==='fulfilled'?result[0].value:null,s=result[1].status==='fulfilled'?result[1].value:null;
 return {source:'opsfold',status:f&&s?'connected':f||s?'partial':'unavailable',finance:f,stakeholders:s,asOf:new Date().toISOString()};
}
