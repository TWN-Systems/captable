import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readScenarioRevision } from "./revision.mjs";
import { serve } from "./mcp.mjs";

function fixture(company) {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE revisions(scenario TEXT NOT NULL, version INTEGER NOT NULL, document TEXT NOT NULL, summary TEXT NOT NULL, PRIMARY KEY(scenario,version))");
  const env = {COMPANY_ID:company, MODE:"live"};
  const storage = {sql:{exec(sql, ...args) {
    return {toArray:()=>db.prepare(sql).all(...args)};
  }}};
  function seed(revision, label) {
    db.prepare("INSERT INTO revisions VALUES(?,?,?,?)").run("base", revision, JSON.stringify({revision,plan:{label}}), "{}");
  }
  const evaluate = (id, operation, input) => {
    assert.equal(id, company);
    assert.equal(operation,"forecast");
    return JSON.stringify({model:{label:JSON.parse(input).label}});
  };
  const read = (id,version)=>readScenarioRevision(storage,env,id,version,evaluate);
  return { db, env, read, seed, rpc: async (name,args)=> {
    const req = new Request("https://fixture.example/mcp",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}})});
    return (await serve(req,r=>r.json(),()=>({revision:read}),env,evaluate)).json();
  }};
}
test("old revision read is exact, immutable and not latest", () => {
  const f=fixture("one");
  try {
    for(let i=1;i<=30;i++) f.seed(i,"label"+i);
    const r=f.read("base",1);
    assert.deepEqual(r,{scenarioId:"base",document:{revision:1,plan:{label:"label1"}},model:{label:"label1"}});
    assert.equal(f.read("base",30).document.revision,30);
    assert.deepEqual(f.read("base",31),{error:"Revision not found",status:404});
    assert.equal(f.db.prepare("SELECT count(*) AS n FROM revisions").get().n,30);
  } finally {f.db.close();}
});
test("separate isolated stores and mode refusal", () => {
  const a=fixture("one"), b=fixture("two");
  try {
    a.seed(1,"private-one");
    assert.equal(b.read("base",1).status,404);
    b.seed(1,"private-two");
    assert.equal(b.read("base",1).document.plan.label,"private-two");
    b.env.MODE="preview";
    assert.equal(b.read("base",1).status,423);
    b.env.MODE="import";
    assert.equal(b.read("base",1).status,423);
  } finally {a.db.close();b.db.close();}
});
test("identity/version invalid or corrupt stored data refused", () => {
  const f=fixture("one");
  try {
    for (const v of [null,0,-1,.5,"1",Number.MAX_SAFE_INTEGER+1])
      assert.equal(f.read("base",v).status,400);
    assert.equal(f.read("a/b",1).status,400);
    f.db.prepare("INSERT INTO revisions VALUES(?,?,?,?)").run("base",1,JSON.stringify({revision:2,plan:{label:"mismatch"}}),"{}");
    assert.throws(()=>f.read("base",1),/Invalid stored revision/);
  } finally {f.db.close();}
});
test("MCP exact revision, missing and invalid argument semantics", async () => {
  const f=fixture("one");
  try {
    f.seed(1,"old");f.seed(2,"new");
    const tool="read_scenario_revision";
    const ok=await f.rpc(tool,{scenarioId:"base",revision:1});
    assert.equal(ok.result.isError,false);
    assert.equal(JSON.parse(ok.result.content[0].text).document.plan.label,"old");
    const absent=await f.rpc(tool,{scenarioId:"base",revision:3});
    assert.equal(absent.result.isError,true);
    for(const args of [{scenarioId:"base",revision:0},{scenarioId:"base",revision:1,companyId:"two"},{scenarioId:"base",revision:"1"}])
      assert.equal((await f.rpc(tool,args)).error.code,-32602);
    f.env.MODE="preview";
    assert.equal((await f.rpc(tool,{scenarioId:"base",revision:1})).result.isError,true);
  } finally {f.db.close();}
});
