// Synthetic fixture only; production Worker retains its signed Access and company directory boundaries.
import {DurableObject} from "cloudflare:workers";
import {workspaceMcpGrant,workspaceMcpAllowed,workspaceMcpDraft,serveWorkspaceMcp} from "./mcp-workspace.mjs";
import {providerEvidence} from "./provider-evidence.mjs";
import {workspace} from "./workspace.mjs";
export class EvidenceTestBook extends DurableObject{
 envFor(company){return {...this.env,COMPANY_ID:company}}
 grant(company,actor,args){return workspaceMcpGrant(this.ctx.storage,this.envFor(company),actor,args)}
 allowed(company,actor,mode){return workspaceMcpAllowed(this.ctx.storage,this.envFor(company),actor,mode)}
 draft(company,actor,args){return workspaceMcpDraft(this.ctx.storage,this.envFor(company),actor,args)}
 evidence(company,actor,op,args){return providerEvidence(this.ctx.storage,this.envFor(company),actor,op,args,workspaceMcpAllowed,workspaceMcpDraft)}
 archive(company,actor,id){return workspace(this.ctx.storage,this.envFor(company),actor,"internal",{op:"archive",id,expectedRevision:1})}
}
export default {async fetch(req,env){
 const actor=req.headers.get("fixture-actor"),members={alice:["one"],bob:["one"],foreign:["two"],reader:["one"]};
 if(!members[actor])return new Response(null,{status:403});
 const resolve=async company=>{if(!members[actor].includes(company))return null;const stub=env.BOOKS.getByName(company);return {env:{...env,COMPANY_ID:company},book:{workspaceMcpAllowed:(actor,mode)=>stub.allowed(company,actor,mode),workspaceMcpDraft:(actor,args)=>stub.draft(company,actor,args),providerEvidence:(actor,op,args)=>stub.evidence(company,actor,op,args)}}};
 const u=new URL(req.url);
 if(u.pathname.startsWith("/grant/")||u.pathname.startsWith("/archive/")){const company=u.pathname.split("/")[2];if(!members[actor].includes(company))return new Response(null,{status:403});const stub=env.BOOKS.getByName(company),args=await req.json();return Response.json(u.pathname.startsWith("/grant/")?await stub.grant(company,actor,args):await stub.archive(company,actor,args.id))}
 const mode=u.pathname==="/mcp/workspace"?"read":u.pathname==="/mcp/workspace-draft"?"draft":null;
 if(!mode)return new Response(null,{status:404});
 return serveWorkspaceMcp(req,r=>r.json(),mode,{actor},resolve,false);
}};
