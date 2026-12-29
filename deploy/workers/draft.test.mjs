import test from "node:test";
import assert from "node:assert/strict";
import { draftAudience,draftActor,exclusiveAudience,validDraftArgs,saveDraft } from "./draft.mjs";
import { serve } from "./mcp.mjs";

const env = {MODE:"live",COMPANY_ID:"one",CURRENCY:"AUD", ACCESS_AUD:"browser", MCP_AUD:"reader",
  MCP_DRAFT_ENABLED:"true",MCP_DRAFT_AUD:"writer",MCP_DRAFT_SUBJECTS:"actor-one"};
const actor={actor:"actor-one"};
const args={scenarioId:"draft_base",expectedRevision:0,plan:{currency:"AUD",label:"synthetic"}};
test("draft authority is opt-in, distinct, live and bound to exact immutable subject",()=>{
  for(const changes of [{MCP_DRAFT_ENABLED:"false"},{MCP_DRAFT_AUD:"reader"},{MCP_DRAFT_AUD:"browser"},
    {MCP_DRAFT_AUD:""},{MODE:"preview"},{MODE:"import"},{MCP_DRAFT_SUBJECTS:""},{MCP_DRAFT_SUBJECTS:"actor-one,"}])
    assert.equal(draftAudience({...env,...changes}),null);
  const cfg=draftAudience(env);
  assert.equal(cfg.aud,"writer");
  assert.deepEqual(draftActor(cfg,actor),actor);
  assert.equal(draftActor(cfg,{actor:"actor-two",email:"same@example.org"}),null);
  assert.equal(exclusiveAudience("writer","writer"),true);
  assert.equal(exclusiveAudience(["writer"],"writer"),true);
  assert.equal(exclusiveAudience(["writer","reader"],"writer"),false);
  assert.equal(exclusiveAudience("reader","writer"),false);
});
test("only draft prefix, exact fields and safe expected revision permitted",()=>{
  assert.equal(Boolean(validDraftArgs(args)),true);
  for(const a of [{...args,scenarioId:"base"},{...args,scenarioId:"draft_"},
    {...args,scenarioId:"draft_a/b"},{...args,expectedRevision:-1},{...args,expectedRevision:Number.MAX_SAFE_INTEGER},
    {...args,expectedRevision:"0"},{...args,plan:[]},{...args,companyId:"other"},{...args,actor:"forged"}])
    assert.equal(Boolean(validDraftArgs(a)),false);
});
function fixture() {
  const seen=[]; let version=0;
  const book=()=>({scenario(id,change){
    seen.push({id,change});
    if(change.expected!==version) return {error:"Revision conflict",status:409};
    return {document:{revision:++version,actor_id:change.actor,plan:change.forecast.plan},model:change.forecast.model};
  }});
  const evaluate=(id,op,input)=>{
    assert.equal(id,"one"); assert.equal(op,"forecast");
    return JSON.stringify({plan:JSON.parse(input),model:{synthetic:true}});
  };
  return {seen,book,evaluate};
}
test("validated draft command delegates only existing CAS to verified actor",async()=>{
  const f=fixture();
  const one=await saveDraft(f.book,env,actor,args,f.evaluate);
  assert.equal(one.document.actor_id,"actor-one");
  assert.equal(one.document.revision,1);
  assert.equal((await saveDraft(f.book,env,actor,args,f.evaluate)).status,409);
  assert.equal((await saveDraft(f.book,env,{actor:"other"},args,f.evaluate)).status,403);
  assert.equal((await saveDraft(f.book,{...env,MCP_DRAFT_ENABLED:"false"},actor,args,f.evaluate)).status,403);
  assert.equal((await saveDraft(f.book,env,actor,{...args,plan:{currency:"USD"}},f.evaluate)).status,422);
  assert.equal(f.seen.length,2);
});
test("reader cannot mutate; writer sees only draft tool, cannot impersonate or read arbitrary records",async()=>{
  const f=fixture();
  const rpc=async(method,params,who=null,context=env)=>{
    const req=new Request("https://fixture.example/mcp",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
    return serve(req,r=>r.json(),f.book,context,f.evaluate,who);
  };
  const call=(name,arguments_)=>({name,arguments:arguments_});
  const read=await (await rpc("tools/list",{})).json();
  assert.equal(read.result.tools.length,8);
  assert.ok(read.result.tools.every(t=>t.annotations.readOnlyHint));
  assert.equal((await (await rpc("tools/call",call("save_draft_scenario",args))).json()).error.code,-32602);
  const list=await (await rpc("tools/list",{},actor)).json();
  assert.deepEqual(list.result.tools.map(t=>t.name),["save_draft_scenario"]);
  assert.equal(list.result.tools[0].annotations.readOnlyHint,false);
  assert.equal((await (await rpc("tools/call",call("read_scenario",{scenarioId:"base"}),actor)).json()).error.code,-32602);
  assert.equal((await (await rpc("tools/call",call("save_draft_scenario",{...args,actor:"fake"}),actor)).json()).error.code,-32602);
  assert.equal((await rpc("tools/list",{},{actor:"other"})).status,403);
  assert.equal((await rpc("tools/list",{},actor,{...env,MCP_DRAFT_ENABLED:"false"})).status,403);
  assert.equal(f.seen.length,0);
  const res=await (await rpc("tools/call",call("save_draft_scenario",args),actor)).json();
  assert.equal(res.result.isError,false);
  assert.equal(JSON.parse(res.result.content[0].text).document.actor_id,"actor-one");
  const stale=await (await rpc("tools/call",call("save_draft_scenario",args),actor)).json();
  assert.equal(stale.result.isError,true);
  assert.equal(JSON.parse(stale.result.content[0].text).status,409);
});
