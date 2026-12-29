import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import { generateKeyPair, SignJWT, exportJWK } from "jose";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canAccessRoute } from "./team.mjs";
const issuer="https://team-fixture.cloudflareaccess.com",host="team.example.org",origin="https://"+host;
const {privateKey,publicKey}=await generateKeyPair("RS256");
const jwk={...(await exportJWK(publicKey)),kid:"team-key"};
const signed=async(email,sub,aud="team",exp="5m")=>new SignJWT({email}).setProtectedHeader({alg:"RS256",kid:"team-key"}).setIssuer(issuer).setAudience(aud).setSubject(sub).setIssuedAt().setExpirationTime(exp).sign(privateKey);
const owner=await signed("owner@example.org","owner");
const candidate=await signed("editor@example.org","editor");
const wrong=await signed("wrong@example.org","wrong");
const signer=await signed("signer@example.org","signer");
const viewer=await signed("viewer@example.org","viewer");
const owner2=await signed("owner@example.org","different-owner");
const bytes=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
const digest=async str=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(str))),b=>b.toString(16).padStart(2,"0")).join("");
let persist=await mkdtemp(join(tmpdir(),"captable-team-"));
const config=()=>({
 modules:[{type:"ESModule",path:"build/worker.mjs"},{type:"CompiledWasm",path:"build/captable_edge_bg.wasm"}],
 compatibilityDate:"2026-08-01",
 bindings:{COMPANY_ID:"base",COMPANY_NAME:"Synthetic base",CURRENCY:"AUD",COUNTRY:"AU",MODE:"live",CAPTABLE_HOST:host,CAPTABLE_ADMINS:"owner@example.org",ACCESS_AUD:"team",ACCESS_ISSUER:issuer,ALLOW_COMPANY_CREATION:"true"},
 durableObjects:{BOOKS:{className:"CompanyBook",useSQLite:true}},
 durableObjectsPersist:persist,
 r2Buckets:["DOCUMENTS"],
 outboundService:async req=>{assert.equal(req.url,issuer+"/cdn-cgi/access/certs");return Response.json({keys:[jwk]})}
});
let mf=new Miniflare(config());
test.after(async()=>{await mf.dispose();await rm(persist,{recursive:true,force:true})});
async function req(path,token=owner,data=null,source=origin){
 return mf.dispatchFetch(origin+"/api/captable/v1/"+path,{method:data===null?"GET":"POST",headers:{"cf-access-jwt-assertion":token,origin:source,"content-type":"application/json"},body:data===null?undefined:JSON.stringify(data)});
}
async function ok(path,token,data=null,status=200){
 const r=await req(path,token,data);assert.equal(r.status,status,await r.clone().text());return r.json();
}
let company;
const prefix=()=> "company/"+company+"/";
async function makeInvite(email,role,p=prefix()){
 const token=bytes(),id=crypto.randomUUID(),command={op:"invite",id,email,title:"Synthetic member",role,tokenHash:await digest(token)};
 const first=await ok(p+"team",owner,command);
 assert.equal(first.invite.id,id);
 assert.deepEqual(await ok(p+"team",owner,command),first);
 assert.equal(JSON.stringify(first).includes(token),false);
 assert.equal(JSON.stringify(first).includes(command.tokenHash),false);
 return {token,id,command};
}
const claim=(invite,token=candidate,companyId=company)=>req("team/accept",token,{company:companyId,id:invite.id,token:invite.token});
test("verified outsiders never inherit legacy base access; exact JWT remains required",async()=>{
 const k=await ok("companies",candidate);assert.equal(k.base,null);assert.equal(k.creationEnabled,false);assert.deepEqual(k.companies,[]);
 assert.equal((await req("company",candidate)).status,403);
 assert.equal((await req("workspace/stakeholders",candidate)).status,403);
 assert.equal((await req("companies",candidate,{op:"create",requestId:crypto.randomUUID(),name:"No",country:"AU",currency:"AUD"})).status,403);
 assert.equal((await req("companies",await signed("editor@example.org","editor","other"))).status,403);
 assert.equal((await req("companies",await signed("editor@example.org","editor","team","-1m"))).status,403);
 const root=await mf.dispatchFetch(origin+"/company",{headers:{"cf-access-jwt-assertion":candidate},redirect:"manual"});assert.equal(root.headers.get("location"),"/company/invite");
 const created=await ok("companies",owner,{op:"create",requestId:crypto.randomUUID(),name:"Synthetic company",country:"AU",currency:"AUD"},201);company=created.company.id;
 assert.equal((await req(prefix()+"company",candidate)).status,404);
 assert.equal((await req(prefix()+"company",owner2)).status,404);
});
test("owner invitations, exact claims, replay, scoped member and role boundaries",async()=>{
 const i=await makeInvite("editor@example.org","editor");
 assert.equal((await req(prefix()+"team",owner,{...i.command,role:"viewer"})).status,409);
 assert.equal((await claim(i,wrong)).status,404);
 assert.equal((await claim(i,candidate,"base")).status,404);
 assert.equal((await req("team/accept",candidate,{company,id:i.id,token:i.token},"https://foreign.example")).status,403);
 const c=await claim(i);assert.equal(c.status,200);assert.deepEqual(await c.json(),{accepted:true,role:"editor",companyPath:"/company/"+company});
 assert.equal((await claim(i)).status,200);
 const member=(await ok(prefix()+"team",owner)).members.find(m=>m.subject==="editor");assert.equal(member.role,"editor");assert.equal(member.grant_id,i.id);
 assert.equal((await ok("companies",candidate)).base,null);
 assert.deepEqual((await ok("companies",candidate)).companies.map(c=>c.id),[company]);
 assert.equal((await ok(prefix()+"team",candidate)).manage,false);
 assert.equal((await req(prefix()+"team",candidate,{...i.command,id:crypto.randomUUID()})).status,403);
 assert.equal((await req(prefix()+"team/audit",candidate)).status,403);
 assert.equal((await req("company",candidate)).status,403);
 const row=await ok(prefix()+"workspace/stakeholders",candidate,{op:"create",fields:{name:"Synthetic person",type:"Individual"}});
 assert.ok(row.record.id);
 assert.equal((await req(prefix()+"workspace/updates",candidate)).status,403);
 assert.equal((await req(prefix()+"workspace/updates",candidate,{op:"create",fields:{title:"Private"}})).status,403);
 assert.equal((await req(prefix()+"migration",candidate)).status,403);
 assert.equal((await req(prefix()+"register",candidate,{op:"whatever"})).status,403);
 assert.equal((await req(prefix()+"team",owner,{op:"setRole",subject:"editor",expectedRole:"editor",expectedGrantId:i.id,role:"owner"})).status,422);
 await ok(prefix()+"team",owner,{op:"setRole",subject:"editor",expectedRole:"editor",expectedGrantId:i.id,role:"viewer"});
 assert.equal((await req(prefix()+"workspace/stakeholders",candidate)).status,403);
 for(const path of ["workspace/internal","workspace/reports","workspace/updates","records","scenarios","billing","developer"])assert.equal((await req(prefix()+path,candidate)).status,403,path);
 assert.equal((await req(prefix()+"settings/company",candidate)).status,200);
 assert.equal((await req(prefix()+"settings/company",candidate,{op:"update"})).status,403);
 assert.equal((await req(prefix()+"settings/profile",candidate)).status,200);
 assert.equal((await req(prefix()+"workspace/stakeholders",candidate,{op:"create",fields:{name:"No",type:"Individual"}})).status,403);
 await ok(prefix()+"team",owner,{op:"revoke",subject:"editor",expectedRole:"viewer",expectedGrantId:i.id});
 assert.equal((await req(prefix()+"company",candidate)).status,404);
 assert.equal((await claim(i)).status,410);
 const next=await makeInvite("editor@example.org","editor");
 assert.equal((await claim(next)).status,200);
 assert.equal((await req(prefix()+"team",owner,{op:"revoke",subject:"editor",expectedRole:"editor",expectedGrantId:i.id})).status,409);
 assert.equal((await req(prefix()+"company",candidate)).status,200);
});
test("cancelled and wrong-identity invitations cannot be used; signer is isolated, explicit base grant is distinct",async()=>{
 const cancelled=await makeInvite("viewer@example.org","viewer");
 await ok(prefix()+"team",owner,{op:"cancel",id:cancelled.id});
 assert.equal((await claim(cancelled,viewer)).status,410);
 const i=await makeInvite("signer@example.org","signer");
 assert.equal((await claim(i,signer)).status,200);
 assert.equal((await req(prefix()+"company",signer)).status,200);
 for(const route of ["ownership","register","workspace/stakeholders","workspace/data-rooms","workspace/updates","records","scenarios","document-index","securities/register"])assert.equal((await req(prefix()+route,signer)).status,403,route);
 assert.equal(canAccessRoute("signer","POST","/signing/"+crypto.randomUUID()),true);
 assert.equal(canAccessRoute("viewer","POST","/securities/register"),false);
 assert.equal(canAccessRoute("viewer","GET","/securities/register"),true);
 const base=await makeInvite("viewer@example.org","viewer","");
 const res=await claim(base,viewer,"base");assert.equal(res.status,200);assert.equal((await res.json()).companyPath,"/company");
 assert.equal((await req("company",viewer)).status,200);
 assert.equal((await req("workspace/stakeholders",viewer,{op:"create",fields:{name:"No",type:"Individual"}})).status,403);
 assert.equal((await req(prefix()+"company",viewer)).status,404);
 assert.equal((await ok("companies",viewer)).creationEnabled,false);
});
test("real activity inbox, actor read receipts, persistent preferences, and restart",async()=>{
 const ownerInbox=await ok(prefix()+"notifications",owner);
 assert.ok(ownerInbox.events.some(e=>e.type==="member.invited"));
 const memberInbox=await ok(prefix()+"notifications",candidate);
 assert.ok(memberInbox.events.some(e=>e.type==="stakeholders"));
 const event=memberInbox.events.find(e=>e.type==="stakeholders");
 await ok(prefix()+"notifications",candidate,{op:"mark",source:event.source,eventId:event.id,read:true});
 assert.equal((await ok(prefix()+"notifications",candidate)).events.find(e=>e.id===event.id).read,true);
 assert.equal((await ok(prefix()+"notifications",owner)).events.find(e=>e.id===event.id).read,false);
 assert.equal((await req(prefix()+"notifications",signer,{op:"mark",source:"workspace",eventId:event.id,read:true})).status,404);
 assert.equal((await req("notifications",viewer,{op:"mark",source:"workspace",eventId:event.id,read:true})).status,404);
 await ok(prefix()+"notifications",candidate,{op:"preferences",frequency:"Weekly",dueDates:"On",workspaceEvents:false});
 const p=await ok(prefix()+"notifications",candidate);assert.equal(p.externalDelivery,"not_configured");assert.deepEqual(p.preferences,{frequency:"Weekly",dueDates:"On",workspaceEvents:false});assert.equal(p.events.some(e=>e.source==="workspace"),false);
 await mf.dispose();mf=new Miniflare(config());
 assert.deepEqual((await ok(prefix()+"notifications",candidate)).preferences,p.preferences);
 await ok(prefix()+"notifications",candidate,{op:"preferences",frequency:"Off",dueDates:"Off",workspaceEvents:true});
 assert.equal((await ok(prefix()+"notifications",candidate)).events.find(e=>e.id===event.id).read,true);
 const security=await ok(prefix()+"security",candidate);assert.equal(security.email,"editor@example.org");assert.equal(security.managesCredentials,false);assert.equal(security.logoutUrl,"/cdn-cgi/access/logout");
 const roles=await ok(prefix()+"roles",candidate);assert.deepEqual(Object.keys(roles.roles),["owner","editor","viewer","signer"]);
 assert.ok((await ok(prefix()+"team/audit",owner)).events.some(e=>e.action==="member.revoked"));
});

test("targeted publish events are idempotent and grant-bound in real SQLite Workerd",async()=>{
 const {build}=await import("esbuild");
 const fixture=await build({stdin:{contents:`import {DurableObject} from "cloudflare:workers"; import {notifications,publishInboxEvent} from "./notifications.mjs"; export class Fixture extends DurableObject { async publish(event){return this.ctx.storage.transactionSync(()=>publishInboxEvent(this.ctx.storage,event))} get(actor,role,command,grant){return notifications(this.ctx.storage,actor,role,command,grant)} } export default {fetch(){return new Response("fixture")}}`,resolveDir:process.cwd(),sourcefile:"inbox-fixture.mjs"},bundle:true,format:"esm",platform:"neutral",external:["cloudflare:workers"],write:false});
 const instance=new Miniflare({modules:[{type:"ESModule",path:"fixture.mjs",contents:fixture.outputFiles[0].text}],compatibilityDate:"2026-08-01",durableObjects:{FIXTURE:{className:"Fixture",useSQLite:true}}});
 try{
   const ns=await instance.getDurableObjectNamespace("FIXTURE");
   const book=ns.getByName("book-one"),other=ns.getByName("book-two");
   const grant=crypto.randomUUID(),otherGrant=crypto.randomUUID(),eventId=crypto.randomUUID();
   const event={subject:"recipient",grantId:grant,eventId,type:"update.published",message:"A company update was published",at:new Date().toISOString()};
   await book.publish(event);await book.publish(event);
   assert.equal((await book.get("recipient","viewer",null,grant)).events.length,1);
   await assert.rejects(book.publish({...event,message:"Conflicting message"}));
   assert.equal((await book.get("recipient","viewer",null,otherGrant)).events.length,0);
   assert.equal((await book.get("unrelated","viewer",null,grant)).events.length,0);
   assert.equal((await other.get("recipient","viewer",null,grant)).events.length,0);
   assert.equal((await book.get("recipient","viewer",{op:"mark",eventId,read:true},otherGrant)).status,404);
   assert.equal((await book.get("recipient","viewer",{op:"mark",eventId,read:true},grant)).ok,true);
   assert.equal((await book.get("recipient","viewer",null,grant)).events[0].read,true);
 }finally{await instance.dispose()}
});

test("combined actual signing grant, owner-only providers and viewer isolation",async()=>{
 const data=await ok(prefix()+"billing",owner);assert.equal(data.configured,false);
 assert.equal((await req(prefix()+"billing",candidate)).status,403);
 const room=(await ok(prefix()+"workspace/data-rooms",owner,{op:"create",fields:{name:"Synthetic signing room"}})).record.id;
 const file=(await (await mf.dispatchFetch(origin+"/api/captable/v1/"+prefix()+"workspace/data-rooms/"+room+"/files",{method:"POST",headers:{"cf-access-jwt-assertion":owner,origin,"content-type":"application/octet-stream","x-file-name":"test.txt","x-request-id":crypto.randomUUID()},body:"synthetic consent bytes"})).json());
 assert.ok(file.id);
 const envelope=(await ok(prefix()+"signing",owner,{op:"create",requestId:crypto.randomUUID(),title:"Synthetic consent",roomId:room,fileId:file.id,recipients:[{email:"signer@example.org",name:"Synthetic signer"}],ordered:false,message:"Synthetic evidence only"},201)).request;
 const alien=(await ok(prefix()+"signing",owner,{op:"create",requestId:crypto.randomUUID(),title:"Other consent",roomId:room,fileId:file.id,recipients:[{email:"other@example.org",name:"Other recipient"}],ordered:false,message:"Synthetic evidence only"},201)).request;
 assert.equal((await req(prefix()+"signing/"+alien.id,signer)).status,404);
 assert.equal(await (await req(prefix()+"signing/"+envelope.id+"/document",signer)).text(),"synthetic consent bytes");
 const decision=await ok(prefix()+"signing",signer,{op:"decide",id:envelope.id,decision:"accept",name:"Synthetic signer",sha256:file.sha256,consent:true});
 const grant=(await ok(prefix()+"team",owner)).members.find(m=>m.subject==="signer").grant_id;
 assert.equal(decision.receipt.membershipGrantId,grant);
 await ok(prefix()+"team",owner,{op:"revoke",subject:"signer",expectedRole:"signer",expectedGrantId:grant});
 assert.equal((await req(prefix()+"signing/"+envelope.id+"/document",signer)).status,404);
 assert.equal((await req(prefix()+"signing/"+alien.id,signer)).status,404);
});
