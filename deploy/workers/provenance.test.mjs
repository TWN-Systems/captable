import test from "node:test";
import assert from "node:assert/strict";
import { serve } from "./mcp.mjs";

test("evidenced preview delegates only trusted company to native operation, no DO",async()=>{
  const env={MODE:"live",COMPANY_ID:"one"};
  const seen=[];
  const preview={plan:{currency:"AUD"},evidence:{company_id:"one",currency:"AUD",lines:[]}};
  const evaluate=(company,op,raw)=>{
    seen.push({company,op,input:JSON.parse(raw)});
    return JSON.stringify({evidence_admission:{status:"shape_and_arithmetic_only"}});
  };
  const rpc=(params,context=env)=>serve(new Request("https://fixture.example/mcp",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params})}),r=>r.json(),()=>{throw Error("No DO call allowed");},context,evaluate);
  const call={name:"preview_evidenced_scenario",arguments:preview};
  const result=(await (await rpc(call)).json()).result;
  assert.equal(result.isError,false);
  assert.deepEqual(seen,[{company:"one",op:"forecast_with_provenance",input:preview}]);
  const refusal=await (await rpc(call,{...env,MODE:"preview"})).json();
  assert.equal(refusal.result.isError,true);
  const injected=await (await rpc({...call,arguments:{...preview,company_id:"other"}})).json();
  assert.equal(injected.error.code,-32602);
  assert.equal(seen.length,1);
});
