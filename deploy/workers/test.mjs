import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPair, SignJWT, exportJWK } from "jose";

const { privateKey, publicKey } = await generateKeyPair("RS256");
const key = { ...(await exportJWK(publicKey)), kid: "test" };
const issuer = "https://fixture.cloudflareaccess.com";
const email = "admin@example.org";
const host = "cap.example.org";
const origin = "https://" + host;
const sign = (aud = "cap", user = email, expiry = "5m", sub = "admin-1") =>
  new SignJWT({ email: user })
    .setProtectedHeader({ alg: "RS256", kid: "test" })
    .setIssuedAt()
    .setExpirationTime(expiry)
    .setAudience(aud)
    .setSubject(sub)
    .setIssuer(issuer)
    .sign(privateKey);
const auth = await sign();
const options = (company) => ({
  modules: [
    { type: "ESModule", path: "build/worker.mjs" },
    { type: "CompiledWasm", path: "build/captable_edge_bg.wasm" },
  ],
  compatibilityDate: "2026-08-01",
  bindings: {
    COMPANY_ID: company,
    MODE: "live",
    COMPANY_NAME: "Test company",
    CURRENCY: "AUD",
    CAPTABLE_HOST: host,
    CAPTABLE_ADMINS: email,
    ACCESS_AUD: "cap",
    ACCESS_ISSUER: issuer,
  },
  durableObjects: { BOOKS: { className: "CompanyBook", useSQLite: true } },
  outboundService: async (req) => {
    assert.equal(req.url, issuer + "/cdn-cgi/access/certs");
    return Response.json({ keys: [key] });
  },
});
const mf = new Miniflare(options("one"));
test.after(() => mf.dispose());
const send = (path, data, token = auth, source = origin) =>
  mf.dispatchFetch(origin + "/api/captable/v1/" + path, {
    method: data ? "POST" : "GET",
    headers: {
      "cf-access-jwt-assertion": token,
      origin: source,
      "content-type": "application/json",
    },
    body: data && JSON.stringify(data),
  });
const plan = {
  label: "Base",
  currency: "AUD",
  tax_basis: "inclusive",
  start_month: "2026-12",
  reference: "Synthetic",
  opening_cash: "100000",
  valuation_method: "equity_estimate",
  equity_estimate: "4000000",
  annual_revenue: "0",
  revenue_multiple: "0",
  debt: "0",
  target_raise: "1000000",
  committed_raise: "250000",
  raise_fees: "50000",
  close_month: "2027-01",
  months: [
    { month: "2026-12", receipts: "10000", payments: "70000" },
    { month: "2027-01", receipts: "20000", payments: "70000" },
  ],
};
const base = "scenarios/base";
test("dedicated audience, owner, expiry, origin and input boundaries", async () => {
  for (const token of [
    "",
    await sign("crm"),
    await sign("cap", "sales@example.org"),
    await sign("cap", email, "-1m"),
  ])
    assert.equal((await send(base, null, token)).status, 403);
  assert.equal(
    (await send(base, { plan }, auth, "https://example.org")).status,
    403,
  );
  assert.equal(
    (await send(base, { plan, expectedRevision: 0, companyId: "two" })).status,
    400,
  );
  assert.equal(
    (await send("preview", { plan: { ...plan, opening_cash: "1.001" } }))
      .status,
    422,
  );
  assert.equal(
    (await send("preview", { plan: "x".repeat(140000) })).status,
    413,
  );
});
test("preview is stateless, compare-and-save has one winner, history survives company switches", async () => {
  assert.equal(
    (await (await send("preview", { plan })).json()).model.post_money,
    "5000000.00",
  );
  assert.equal((await (await send(base)).json()).document, null);
  const race = await Promise.all(
    [0, 0].map((expectedRevision) => send(base, { plan, expectedRevision })),
  );
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  const second = await (await send(base, { plan, expectedRevision: 1 })).json();
  assert.equal(second.document.actor_id, "admin-1");
  assert.deepEqual(
    second.history.map((r) => r.revision),
    [2, 1],
  );
  assert.equal(
    (
      await send("scenarios/alt", {
        plan: { ...plan, currency: "USD" },
        expectedRevision: 0,
      })
    ).status,
    200,
  );
  const catalog = await (await send("scenarios")).json();
  assert.equal(catalog.scenarios.length, 2);
  assert.equal(catalog.comparison_compatible, false);
  await mf.setOptions(options("two"));
  assert.equal((await (await send(base)).json()).document, null);
  await mf.setOptions(options("one"));
  assert.equal((await (await send(base)).json()).document.revision, 2);
});
test("active quantities, unique certificates, no foreign companies", async () => {
  const share = {
    companyId: "one",
    shareClassId: "cs",
    stakeholderId: "a",
    certificateId: "A",
    quantity: 2000000000,
    status: "ACTIVE",
  };
  const preview = (shares) => send("ownership/preview", { shares });
  const result = await (
    await preview([
      share,
      { ...share, certificateId: "B" },
      { ...share, certificateId: "C", status: "SIGNED" },
    ])
  ).json();
  assert.equal(result.activeShares, "4000000000");
  assert.equal(result.holdings[0].quantity, result.activeShares);
  for (const rows of [
    [share, share],
    [{ ...share, companyId: "two" }],
    [{ ...share, quantity: -1 }],
  ])
    assert.equal((await preview(rows)).status, 422);
});
test("protected UI and atomic import with revision and share readback", async () => {
  const next = options("three");
  next.bindings.MODE = "preview";
  await mf.setOptions(next);
  const page = (token) =>
    mf.dispatchFetch(origin + "/", {
      headers: { "cf-access-jwt-assertion": token },
    });
  assert.equal((await page("")).status, 403);
  assert.match(await (await page(auth)).text(), /app.js/);
  assert.equal((await send(base, { plan, expectedRevision: 0 })).status, 423);
  next.bindings.MODE = "import";
  await mf.setOptions(next);
  const doc = {
    revision: 1,
    saved_at: "1700000000",
    actor_id: "original",
    plan,
  };
  const source = {
    companyId: "three",
    name: "Test company",
    currency: "AUD",
    records: [],
    shares: [
      {
        companyId: "three",
        shareClassId: "cs",
        stakeholderId: "a",
        certificateId: "A",
        quantity: 20,
        status: "ACTIVE",
      },
    ],
    scenarios: [{ id: "base", documents: [doc, { ...doc, revision: 2 }] }],
  };
  assert.equal(
    (await send("migration", { ...source, companyId: "two" })).status,
    422,
  );
  assert.equal(
    (
      await send("migration", {
        ...source,
        scenarios: [{ id: "base", documents: [doc, doc] }],
      })
    ).status,
    422,
  );
  const receipt = await send("migration", source);
  assert.equal(receipt.status, 200);
  assert.equal((await receipt.json()).revisions, 2);
  assert.equal((await send("migration", source)).status, 409);
  assert.equal(
    (await (await send("ownership")).json()).snapshot.activeShares,
    "20",
  );
  assert.equal((await (await send(base)).json()).document.actor_id, "original");
});
test("private R2 snapshot imports only the bound company key", async () => {
  const next = options("four");
  next.bindings.MODE = "import";
  next.r2Buckets = ["SNAPSHOTS"];
  await mf.setOptions(next);
  const bucket = await mf.getR2Bucket("SNAPSHOTS");
  const snapshot = {
    companyId: "four",
    name: "Test company",
    currency: "AUD",
    records: [],
    shares: [],
    scenarios: [],
  };
  await bucket.put("captable/v1/four.json", JSON.stringify(snapshot));
  assert.equal((await send("migration", snapshot)).status, 400);
  assert.equal((await send("migration", { from: "r2" })).status, 200);
});
test("MCP session is audience-bound, read-only and sees the same clean workspace", async () => {
  const next = options("clean");
  next.bindings.MCP_AUD = "cap-mcp";
  await mf.setOptions(next);
  const token = await sign("cap-mcp");
  const rpc = (method, params = {}, jwt = token) =>
    mf.dispatchFetch(origin + "/mcp", {
      method: "POST",
      headers: {
        "cf-access-jwt-assertion": jwt,
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  for (const jwt of [
    auth,
    await sign("crm-mcp"),
    await sign("cap-mcp", "other@example.org"),
  ])
    assert.equal((await rpc("tools/list", {}, jwt)).status, 403);
  assert.equal(
    (await (await rpc("initialize", { protocolVersion: "2025-11-25" })).json())
      .result.serverInfo.name,
    "twn-captable",
  );
  const list = (await (await rpc("tools/list")).json()).result.tools;
  assert.equal(list.length, 8);
  assert.ok(list.every((tool) => tool.annotations.readOnlyHint));
  const tool = async (name, args = {}) =>
    JSON.parse(
      (await (await rpc("tools/call", { name, arguments: args })).json()).result
        .content[0].text,
    );
  assert.equal((await tool("list_scenarios")).scenarios.length, 0);
  assert.equal(
    (await tool("preview_scenario", { plan })).post_money,
    "5000000.00",
  );
  assert.equal((await send(base, { plan, expectedRevision: 0 })).status, 200);
  assert.equal(
    (await tool("read_scenario", { scenarioId: "base" })).document.revision,
    1,
  );
  assert.equal((await tool("list_scenarios")).scenarios.length, 1);
  assert.equal(
    (await send(base, { plan: { ...plan, label: "Revised" }, expectedRevision: 1 })).status,
    200,
  );
  const exact = await tool("read_scenario_revision", { scenarioId: "base", revision: 1 });
  assert.equal(exact.document.revision, 1);
  assert.equal(exact.document.plan.label, "Base");
  const rest = await send("scenarios/base/revisions/1");
  assert.equal(rest.status, 200);
  assert.deepEqual(await rest.json(), exact);
  assert.equal((await send("scenarios/base/revisions/1", null, token)).status, 403);
  assert.equal((await send("scenarios/base/revisions/3")).status, 404);
  assert.equal((await send("scenarios/base/revisions/9007199254740992")).status, 400);
  assert.equal(
    (await (await rpc("tools/call", { name:"read_scenario_revision", arguments:{scenarioId:"base",revision:3} })).json()).result.isError,
    true,
  );
  const isolated = options("other-clean");
  isolated.bindings.MCP_AUD = "cap-mcp";
  await mf.setOptions(isolated);
  assert.equal((await send("scenarios/base/revisions/1")).status, 404);
  assert.equal(
    (await (await rpc("tools/call", { name:"read_scenario_revision", arguments:{scenarioId:"base",revision:1} })).json()).result.isError,
    true,
  );
  assert.equal(
    (await (await rpc("tools/call", { name: "save" })).json()).error.code,
    -32602,
  );
});
test("clean register validates company, officer and obligation boundaries", async () => {
  const opts = options("fresh");
  opts.bindings.COUNTRY = "AU";
  await mf.setOptions(opts);
  const add = (op, input) => send("register", { op, input });
  const officer = {
    name: "Example",
    appointedAt: "2026-01-01",
    role: "director",
  };
  assert.equal(
    (await add("addOfficer", { ...officer, companyId: "another" })).status,
    422,
  );
  const { id } = await (await add("addOfficer", officer)).json();
  assert.ok(id);
  assert.equal(
    (await add("ceaseOfficer", { id, resignedAt: "2025-12-01" })).status,
    422,
  );
  assert.equal(
    (
      await add("addObligation", {
        title: "Check",
        reference: "Fixture",
        dueAt: "2027-02-01",
      })
    ).status,
    200,
  );
  const overview = await (await send("register")).json();
  assert.equal(overview.officers.length, 1);
  assert.equal(overview.obligations[0].status, "open");
  await mf.setOptions(options("other"));
  assert.equal(
    (await add("ceaseOfficer", { id, resignedAt: "2027-01-01" })).status,
    422,
  );
});

test("separate default-off draft MCP audience uses the existing company scenario CAS", async () => {
  const opts = options("draft-test");
  opts.bindings.MCP_AUD = "cap-mcp";
  opts.bindings.MCP_DRAFT_AUD = "cap-draft";
  opts.bindings.MCP_DRAFT_SUBJECTS = "admin-1";
  await mf.setOptions(opts);
  const writer = await sign("cap-draft");
  const reader = await sign("cap-mcp");
  const rpc = (method, params={}, jwt=writer)=>mf.dispatchFetch(origin+"/mcp",{
    method:"POST",headers:{"cf-access-jwt-assertion":jwt,"content-type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),
  });
  const draft = {scenarioId:"draft_base",expectedRevision:0,plan};
  const call = (args=draft, jwt=writer)=>rpc("tools/call",{name:"save_draft_scenario",arguments:args},jwt);
  assert.equal((await call()).status,403);
  opts.bindings.MCP_DRAFT_ENABLED = "true";
  await mf.setOptions(opts);
  for(const jwt of [await sign("cap-draft",email,"5m","other-sub"), await sign("crm-draft"), auth])
    assert.equal((await call(draft,jwt)).status,403);
  assert.equal((await (await call(draft,reader)).json()).error.code,-32602);
  assert.equal((await call(draft,await sign(["cap-mcp","cap-draft"]))).status,403);
  const list=(await (await rpc("tools/list")).json()).result.tools;
  assert.deepEqual(list.map(t=>t.name),["save_draft_scenario"]);
  assert.equal((await (await call({...draft,scenarioId:"base"})).json()).error.code,-32602);
  const result=(await (await call()).json()).result;
  assert.equal(result.isError,false);
  assert.equal(JSON.parse(result.content[0].text).document.actor_id,"admin-1");
  assert.equal((await (await call()).json()).result.isError,true);
  assert.equal((await (await send("scenarios/draft_base")).json()).document.revision,1);
  assert.equal((await send("scenarios/draft_base",null,writer)).status,403);
  const other=options("draft-other");
  other.bindings.MCP_AUD="cap-mcp";
  await mf.setOptions(other);
  assert.equal((await (await send("scenarios/draft_base")).json()).document,null);
  assert.equal((await call()).status,403);
});

test("evidenced monthly cash preview uses exact Rust totals, never saves", async () => {
  const next=options("evidence-clean");
  next.bindings.MCP_AUD="cap-mcp";
  await mf.setOptions(next);
  const src=(kind,id)=>({company_id:"evidence-clean",kind,id,revision:"v1"});
  const evidence={company_id:"evidence-clean",currency:"AUD",lines:[
    {month:"2026-12",currency:"AUD",flow:"receipts",classification:"settled",amount:"10000",source:src("settlement","paid1"),linked_source:src("invoice","invoice1")},
    {month:"2026-12",currency:"AUD",flow:"payments",classification:"modeled",amount:"70000",source:src("assumption","cost1")},
    {month:"2027-01",currency:"AUD",flow:"receipts",classification:"modeled",amount:"20000",source:src("crm_opportunity","opp1")},
    {month:"2027-01",currency:"AUD",flow:"payments",classification:"modeled",amount:"70000",source:src("assumption","cost2")},
  ]};
  const input={plan,evidence};
  const rest=await send("preview/provenance",input);
  assert.equal(rest.status,200);
  const value=await rest.json();
  assert.equal(value.evidence_admission.source_authority_verified,false);
  assert.equal(value.model.post_money,"5000000.00");
  const mcpToken=await sign("cap-mcp");
  const call=(args=input,token=mcpToken)=>mf.dispatchFetch(origin+"/mcp",{
    method:"POST",headers:{"cf-access-jwt-assertion":token,"content-type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"preview_evidenced_scenario",arguments:args}}),
  });
  const rpc=(await (await call()).json()).result;
  assert.equal(rpc.isError,false);
  assert.deepEqual(JSON.parse(rpc.content[0].text),value);
  assert.equal((await call(input,auth)).status,403);
  assert.equal((await send("preview/provenance",{...input,evidence:{...evidence,company_id:"other"}})).status,422);
  assert.equal((await send("preview/provenance",{...input,evidence:{...evidence,lines:evidence.lines.slice(1)}})).status,422);
  assert.equal((await (await send("scenarios")).json()).scenarios.length,0);
});

test("MCP reader and browser fail closed on combined or shared audiences", async () => {
  const next = options("distinct-audience");
  next.bindings.MCP_AUD = "cap-mcp";
  await mf.setOptions(next);
  const request = (jwt) => mf.dispatchFetch(origin + "/mcp", {
    method: "POST", headers: {"cf-access-jwt-assertion":jwt,"content-type":"application/json"},
    body: JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"}),
  });
  const combined = await sign(["cap", "cap-mcp"]);
  assert.equal((await request(combined)).status, 403);
  assert.equal((await send("company", null, combined)).status, 403);
  assert.equal((await request(await sign("cap-mcp"))).status, 200);
  next.bindings.MCP_AUD = next.bindings.ACCESS_AUD;
  await mf.setOptions(next);
  assert.equal((await request(auth)).status, 403);
  assert.equal((await send("company", null, auth)).status, 200);
});

// Actual MCP SDK transport against the bundled Worker, not a direct handler
// invocation. Sign assertions exactly as the ingress Access layer would;
// no provider login/registration or real company data occurs in this suite.
test("MCP SDK connects, invokes tools and reads real SQLite revisions across restart", async () => {
  const path = await mkdtemp(join(tmpdir(), "captable-sdk-"));
  const opts = options("sdk-sandbox");
  opts.bindings.MCP_AUD = "cap-mcp";
  opts.bindings.MCP_DRAFT_ENABLED = "true";
  opts.bindings.MCP_DRAFT_AUD = "cap-draft";
  opts.bindings.MCP_DRAFT_SUBJECTS = "admin-1";
  opts.durableObjectsPersist = path;
  let sandbox = new Miniflare(opts);
  const clients = [];
  const connect = async (jwt) => {
    const client = new Client({name:"captable-qualification",version:"1.0.0"});
    clients.push(client);
    const transport = new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
      requestInit: {headers: {"cf-access-jwt-assertion":jwt}},
      fetch: (url, init) => sandbox.dispatchFetch(url, init),
    });
    await client.connect(transport);
    return client;
  };
  const readToken = await sign("cap-mcp");
  const writerToken = await sign("cap-draft");
  const parse = (result) => JSON.parse(result.content[0].text);
  try {
    const reader = await connect(readToken);
    assert.equal(reader.getServerVersion().name, "twn-captable");
    assert.equal((await reader.listTools()).tools.length, 8);
    assert.equal(parse(await reader.callTool({name:"workspace_status"})).company, "Test company");
    assert.equal(parse(await reader.callTool({name:"preview_scenario",arguments:{plan}})).post_money, "5000000.00");
    assert.deepEqual(parse(await reader.callTool({name:"list_scenarios"})).scenarios, []);
    const writer = await connect(writerToken);
    assert.deepEqual((await writer.listTools()).tools.map(t=>t.name), ["save_draft_scenario"]);
    const draft = {scenarioId:"draft_sdk",expectedRevision:0,plan};
    assert.equal(parse(await writer.callTool({name:"save_draft_scenario",arguments:draft})).document.revision,1);
    assert.equal((await writer.callTool({name:"save_draft_scenario",arguments:draft})).isError,true);
    for (const client of clients.splice(0)) await client.close();
    await sandbox.dispose();
    sandbox = new Miniflare(opts);
    const reopened = await connect(readToken);
    const exact = parse(await reopened.callTool({name:"read_scenario_revision",arguments:{scenarioId:"draft_sdk",revision:1}}));
    assert.equal(exact.document.revision,1);
    assert.deepEqual(exact.document.plan.months, plan.months.map(month => ({...month, other_funding:"0"})));
    assert.equal(exact.document.actor_id,"admin-1");
  } finally {
    for (const client of clients) await client.close();
    await sandbox.dispose();
    await rm(path,{recursive:true,force:true});
  }
});

test("all durable module routes: typed creation, references, CAS, reports, auditing, actor and company isolation", async()=>{
  const opts=options("workspace-alpha");opts.bindings.COUNTRY="AU";opts.r2Buckets=["DOCUMENTS"];
  await mf.setOptions(opts);
  const add=async(kind,fields,token=auth)=>{const r=await send("workspace/"+kind,{op:"create",fields},token);assert.equal(r.status,200,await r.clone().text());return (await r.json()).record};
  const get=async(kind,token=auth)=>(await (await send("workspace/"+kind,null,token)).json());
  const holder=await add("stakeholders",{name:"Synthetic person",type:"Individual"});
  const cls=await add("share-classes",{name:"Ordinary",code:"ORD"});
  const ep=await add("equity-plans",{name:"Synthetic plan",pool:"100",shareClass:cls.id});
  await add("shares",{stakeholder:holder.id,shareClass:cls.id,quantity:"10"});
  await add("options",{stakeholder:holder.id,plan:ep.id,quantity:"2",exercisePrice:"0.5"});
  await add("transactions",{type:"Issue",stakeholder:holder.id,shareClass:cls.id,quantity:"10",effective:"2026-12-01",evidence:"Synthetic proposal"});
  await add("safes",{investor:holder.id,amount:"1000"});
  await add("convertible-notes",{investor:holder.id,principal:"2000"});
  await add("investments",{investor:holder.id,amount:"3000",stage:"Proposed"});
  const room=await add("data-rooms",{name:"Synthetic private room"});
  await add("esign",{title:"Synthetic signature prep",room:room.id,recipient:"fixture@example.org"});
  await add("updates",{title:"Synthetic update",body:"Test only"});
  await add("internal",{title:"Synthetic task",state:"Open"});
  await add("notifications",{frequency:"Daily",dueDates:"On"});
  await add("profile",{displayName:"Synthetic profile"});
  const req=await add("company-requests",{name:"Synthetic workspace",country:"AU",currency:"AUD"});
  assert.equal(req.status,"pending");
  const request=kind=>send("workspace/"+kind);
  for(const kind of ["stakeholders","share-classes","equity-plans","shares","options","transactions","safes","convertible-notes","investments","data-rooms","esign","updates","internal","notifications","profile","company-requests"])assert.equal((await get(kind)).records.length,1);
  const bad=await send("workspace/shares",{op:"create",fields:{stakeholder:crypto.randomUUID(),shareClass:cls.id,quantity:"1"}});assert.equal(bad.status,422);
  const update={op:"update",id:holder.id,expectedRevision:1,fields:{name:"Changed synthetic",type:"Individual"}};
  const race=await Promise.all([send("workspace/stakeholders",update),send("workspace/stakeholders",update)]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  assert.equal((await send("workspace/stakeholders",{op:"archive",id:holder.id,expectedRevision:2})).status,409);
  assert.equal((await get("reports")).counts.length,13);
  assert.ok((await get("audits")).events.some(e=>e.kind==="stakeholders"&&e.revision===2));
  const otherActor=await sign("cap",email,"5m","another-admin");
  assert.equal((await get("profile",otherActor)).records.length,0);
  assert.equal((await get("notifications",otherActor)).records.length,0);
  assert.equal((await get("company-requests",otherActor)).records.length,0);
  assert.equal((await (await send("ownership")).json()).snapshot,null);
  const filePath=origin+"/api/captable/v1/workspace/data-rooms/"+room.id+"/files";
  const upload=async()=>mf.dispatchFetch(filePath,{method:"POST",headers:{"cf-access-jwt-assertion":auth,"origin":origin,"content-type":"application/octet-stream","x-file-name":"fixture.txt","x-request-id":crypto.randomUUID()},body:new TextEncoder().encode("private synthetic bytes")});
  const saved=await upload();assert.equal(saved.status,201,await saved.clone().text());
  const file=await saved.json();
  assert.ok((await get("audits")).events.some(e=>e.action==="file_uploaded"&&e.record_id===file.id));
  assert.equal(file.size,23);
  const getFile=(url,token=auth)=>mf.dispatchFetch(url,{headers:{"cf-access-jwt-assertion":token}});
  const list=await (await getFile(filePath)).json();assert.equal(list.files[0].id,file.id);
  assert.equal(await (await getFile(filePath+"/"+file.id)).text(),"private synthetic bytes");
  assert.equal((await getFile(filePath+"/"+file.id,"")).status,403);
  const next=options("workspace-beta");next.bindings.COUNTRY="AU";next.r2Buckets=["DOCUMENTS"];await mf.setOptions(next);
  assert.equal((await get("stakeholders")).records.length,0);
  assert.equal((await getFile(filePath+"/"+file.id)).status,404);
  await mf.setOptions(opts);assert.equal((await get("stakeholders")).records[0].revision,2);
  assert.equal(await (await getFile(filePath+"/"+file.id)).text(),"private synthetic bytes");
});

test("true company creation, scoped selection, new book persistence and independent subjects",async()=>{
 const opts=options("legacy-company");opts.bindings.COUNTRY="AU";opts.bindings.MCP_AUD="cap-mcp";opts.bindings.ALLOW_COMPANY_CREATION="true";opts.r2Buckets=["DOCUMENTS"];
 await mf.setOptions(opts);
 const legacy=await send("workspace/stakeholders",{op:"create",fields:{name:"Legacy person",type:"Individual"}});assert.equal(legacy.status,200);
 const res=await send("companies",{op:"create",requestId:crypto.randomUUID(),name:"Synthetic company one",country:"US",currency:"USD"});
 assert.equal(res.status,201,await res.clone().text());
 const {company}=await res.json(),prefix="company/"+company.id+"/";
 assert.ok(company.id);
 assert.equal((await (await send(prefix+"company")).json()).name,"Synthetic company one");
 assert.deepEqual((await (await send(prefix+"workspace/stakeholders")).json()).records,[]);
 assert.equal((await send(prefix+"workspace/stakeholders",{op:"create",fields:{name:"New book person",type:"Individual"}})).status,200);
 assert.equal((await send(prefix+"scenarios/base",{plan:{...plan,currency:"USD"},expectedRevision:0})).status,200);
 assert.equal((await (await send(prefix+"scenarios/base")).json()).document.plan.currency,"USD");
 assert.equal((await (await send("scenarios/base")).json()).document,null);
 assert.equal((await (await send("workspace/stakeholders")).json()).records[0].fields.name,"Legacy person");
 const foreign=await sign("cap",email,"5m","other-owner");
 assert.equal((await (await send("companies",null,foreign)).json()).companies.length,0);
 assert.equal((await send(prefix+"workspace/stakeholders",null,foreign)).status,404);
 assert.equal((await send(prefix+"workspace/stakeholders",{op:"create",fields:{name:"Cross tenant",type:"Individual"}},foreign)).status,404);
 const bad=await send("companies",{op:"create",requestId:crypto.randomUUID(),id:company.id,name:"Overwrite",country:"AU",currency:"AUD"});
 assert.equal(bad.status,422);
 assert.equal((await send(prefix+"workspace/stakeholders",{op:"create",fields:{name:"Payload override",type:"Individual",companyId:"legacy-company"}})).status,422);
 const mcp=await sign("cap-mcp");
 assert.equal((await send(prefix+"company",null,mcp)).status,403);
 const rpc=await mf.dispatchFetch(origin+"/mcp",{method:"POST",headers:{"cf-access-jwt-assertion":mcp,"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"list_scenarios",arguments:{}}})});
 assert.equal(JSON.parse((await rpc.json()).result.content[0].text).scenarios.length,0);
 const room=(await (await send(prefix+"workspace/data-rooms",{op:"create",fields:{name:"Owned room"}})).json()).record;
 const path=origin+"/api/captable/v1/"+prefix+"workspace/data-rooms/"+room.id+"/files";
 const saved=await mf.dispatchFetch(path,{method:"POST",headers:{"cf-access-jwt-assertion":auth,"origin":origin,"content-type":"application/octet-stream","x-file-name":"owned.txt","x-request-id":crypto.randomUUID()},body:"owned bytes"});
 assert.equal(saved.status,201);
 const file=await saved.json();
 const bucket=await mf.getR2Bucket("DOCUMENTS");
 assert.equal(await (await bucket.get("captable/v1/"+company.id+"/rooms/"+room.id+"/"+file.id)).text(),"owned bytes");
 assert.equal(await bucket.get("captable/v1/legacy-company/rooms/"+room.id+"/"+file.id),null);
 assert.equal((await mf.dispatchFetch(path+"/"+file.id,{headers:{"cf-access-jwt-assertion":foreign}})).status,404);
 assert.equal((await mf.dispatchFetch(origin+"/api/captable/v1/workspace/data-rooms/"+room.id+"/files/"+file.id,{headers:{"cf-access-jwt-assertion":auth}})).status,404);
 opts.bindings.ALLOW_COMPANY_CREATION="false";await mf.setOptions(opts);
 assert.equal((await send("companies",{op:"create",requestId:crypto.randomUUID(),name:"Disabled",country:"AU",currency:"AUD"})).status,403);
 assert.equal((await (await send(prefix+"workspace/stakeholders")).json()).records.length,1);
});

test("company request is actor-scoped, hidden until configured, restartable and exactly replayed",async()=>{
 const path=await mkdtemp(join(tmpdir(),"captable-company-retry-"));
 const opts=options("company-retry");opts.bindings.COUNTRY="AU";opts.bindings.ALLOW_COMPANY_CREATION="true";opts.durableObjectsPersist=path;
 let runner=new Miniflare(opts);
 const http=(path,data,token=auth)=>runner.dispatchFetch(origin+"/api/captable/v1/"+path,{method:data?"POST":"GET",headers:{"cf-access-jwt-assertion":token,"origin":origin,"content-type":"application/json"},...(data?{body:JSON.stringify(data)}:{})});
 try{
  let ns=await runner.getDurableObjectNamespace("BOOKS");
  let dir=ns.getByName("captable:companies:v1:company-retry");
  const actor="admin-1",input={op:"create",requestId:crypto.randomUUID(),name:"Retry company",country:"AU",currency:"AUD"};
  // Model interruption after a real directory transaction, before book setup.
  const reservation=await dir.directory(actor,input);
  assert.equal(reservation.ready,false);
  const id=reservation.company.id;
  const book=ns.getByName("captable:v1:"+id);
  // Actual setup rejection on an invalid config must never publish reservation.
  await assert.rejects(()=>book.configureCompany({...reservation.company,currency:"XXX"}));
  assert.equal((await (await http("companies")).json()).companies.length,0);
  assert.equal((await http("company/"+id+"/company")).status,404);
  await runner.dispose();runner=new Miniflare(opts);
  // Concurrent exact HTTP retries after restart configure same book and both
  // return the one immutable UUID, never deduplicate by name.
  const retry=await Promise.all([http("companies",input),http("companies",input)]);
  assert.deepEqual(retry.map(r=>r.status),[201,201]);
  const pair=await Promise.all(retry.map(r=>r.json()));
  assert.deepEqual(pair.map(r=>r.company.id),[id,id]);
  // Lost response after commit: ignore one response, retry the original ID.
  await http("companies",input);
  assert.equal((await (await http("companies",input)).json()).company.id,id);
  assert.equal((await (await http("companies")).json()).companies.length,1);
  assert.equal((await http("companies",{...input,name:"Different"})).status,409);
  const second=(await (await http("companies",{...input,requestId:crypto.randomUUID()})).json()).company;
  assert.notEqual(second.id,id);
  assert.equal((await (await http("companies")).json()).companies.length,2);
  const foreign=await sign("cap",email,"5m","other-owner");
  const theirs=(await (await http("companies",input,foreign)).json()).company;
  assert.notEqual(theirs.id,id);
  assert.deepEqual((await (await http("companies",null,foreign)).json()).companies.map(c=>c.id),[theirs.id]);
  assert.equal((await http("company/"+id+"/company",null,foreign)).status,404);
 }finally{await runner.dispose();await rm(path,{recursive:true,force:true})}
});

test("R2 interrupted uploads are invisible until atomic receipt; same retry recovers bytes and audit across restart",async()=>{
 const path=await mkdtemp(join(tmpdir(),"captable-files-retry-"));
 const opts=options("document-retry");opts.bindings.COUNTRY="AU";opts.durableObjectsPersist=join(path,"do");opts.r2Persist=join(path,"r2");opts.r2Buckets=["DOCUMENTS"];
 let runner=new Miniflare(opts);
 const api=origin+"/api/captable/v1/";
 const headers={"cf-access-jwt-assertion":auth,"origin":origin,"content-type":"application/json"};
 const get=(p,token=auth)=>runner.dispatchFetch(api+p,{headers:{"cf-access-jwt-assertion":token}});
 try{
  const r=await runner.dispatchFetch(api+"workspace/data-rooms",{method:"POST",headers,body:JSON.stringify({op:"create",fields:{name:"Interrupted room"}})});
  const room=(await r.json()).record.id, actor="admin-1";
  const filePath="workspace/data-rooms/"+room+"/files",data=new TextEncoder().encode("immutable fixture");
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
  const requestId=crypto.randomUUID(),name="fixture.txt",details={requestId,name,digest,size:data.length};
  let ns=await runner.getDurableObjectNamespace("BOOKS"),book=ns.getByName("captable:v1:document-retry");
  const reservation=await book.documentRecords(actor,room,{op:"reserve",...details});
  const id=reservation.file.id,key="captable/v1/document-retry/rooms/"+room+"/"+id;
  let bucket=await runner.getR2Bucket("DOCUMENTS");
  await bucket.put(key,data,{customMetadata:{name,sha256:digest}});
  // After actual R2 PUT but before metadata/audit commit, a guessed URL and
  // list both refuse visibility, even with valid bytes and custom metadata.
  assert.deepEqual((await (await get(filePath)).json()).files,[]);
  assert.equal((await get(filePath+"/"+id)).status,404);
  const fake=crypto.randomUUID();await bucket.put("captable/v1/document-retry/rooms/"+room+"/"+fake,data,{customMetadata:{name,sha256:digest}});
  assert.equal((await get(filePath+"/"+fake)).status,404);
  assert.equal((await (await get("workspace/audits")).json()).events.filter(e=>e.action==="file_uploaded").length,0);
  await runner.dispose();runner=new Miniflare(opts);
  const upload=(id=requestId,body=data,filename=name)=>runner.dispatchFetch(api+filePath,{method:"POST",headers:{"cf-access-jwt-assertion":auth,"origin":origin,"content-type":"application/octet-stream","x-file-name":filename,"x-request-id":id},body});
  const retries=await Promise.all([upload(),upload()]);
  assert.deepEqual(retries.map(r=>r.status),[201,201]);
  assert.deepEqual((await Promise.all(retries.map(r=>r.json()))).map(f=>f.id),[id,id]);
  assert.equal((await upload(requestId,new TextEncoder().encode("changed fixture"))).status,409);
  assert.equal((await upload(requestId,data,"different.txt")).status,409);
  await upload(); // lost response, no new receipt
  const files=(await (await get(filePath)).json()).files;
  assert.equal(files.length,1);assert.equal(files[0].id,id);assert.equal(files[0].sha256,digest);
  assert.equal((await (await get("workspace/audits")).json()).events.filter(e=>e.action==="file_uploaded").length,1);
  assert.equal(await (await get(filePath+"/"+id)).text(),"immutable fixture");
  // Tamper bytes while spoofing the original checksum metadata and same size.
  // The API checks exact data, not R2 metadata, and never overwrites/deletes.
  bucket=await runner.getR2Bucket("DOCUMENTS");const changed=new Uint8Array(data);changed[0]^=1;
  await bucket.put(key,changed,{customMetadata:{name,sha256:digest}});
  assert.equal((await get(filePath+"/"+id)).status,503);
  assert.equal((await upload()).status,503);
  assert.deepEqual(new Uint8Array(await(await bucket.get(key)).arrayBuffer()),changed);
  assert.equal((await (await get("workspace/audits")).json()).events.filter(e=>e.action==="file_uploaded").length,1);
  assert.equal((await get(filePath+"/"+id,"")).status,403);
 }finally{await runner.dispose();await rm(path,{recursive:true,force:true})}
});

test("actual historical securities register records typed stakeholder/class/plan/grant, issue/transfer/cancel/exercise and reconciles exact quantities",async()=>{
 const opts=options("registered-company");opts.bindings.COUNTRY="AU";opts.bindings.SECURITIES_REGISTER_WRITES="true";
 await mf.setOptions(opts);
 const evidence={evidenceReference:"Synthetic approved source",evidenceDate:"2026-10-01"};
 const act=(op,fields,requestId=crypto.randomUUID(),token=auth)=>send("securities/register",{op,requestId,fields:{...evidence,...fields}},token);
 const get=async()=>{const r=await send("securities/register");assert.equal(r.status,200);return r.json()};
 const record=async(op,fields)=>{const r=await act(op,fields);assert.equal(r.status,200,await r.clone().text());return r.json()};
 const holder=(await record("recordStakeholder",{name:"Shareholder A",email:"a@example.org",stakeholderType:"INDIVIDUAL",currentRelationship:"FOUNDER",country:"AU"})).recordId;
 const recipient=(await record("recordStakeholder",{name:"Shareholder B",email:"b@example.org",stakeholderType:"INDIVIDUAL",currentRelationship:"INVESTOR",country:"AU"})).recordId;
 assert.equal((await act("recordStakeholder",{name:"Duplicate email",email:"A@example.org",stakeholderType:"INDIVIDUAL",currentRelationship:"FOUNDER",country:"AU"})).status,409);
 const cls=(await record("recordShareClass",{name:"Ordinary",classType:"COMMON",initialSharesAuthorized:"9007199254741999",boardApprovalDate:"2026-01-01",stockholderApprovalDate:"2026-01-02",votesPerShare:"1",parValue:"0",pricePerShare:"1.000001",seniority:"0",conversionRights:"CONVERTS_TO_FUTURE_ROUND",liquidationPreferenceMultiple:"0",participationCapMultiple:"0"})).recordId;
 const planId=(await record("recordPlan",{name:"Plan",shareClassId:cls,boardApprovalDate:"2026-02-01",planEffectiveDate:"2026-02-02",initialSharesReserved:"100",defaultCancellationBehavior:"RETURN_TO_POOL"})).recordId;
 const grantId=(await record("recordGrant",{grantId:"G-001",stakeholderId:holder,equityPlanId:planId,type:"NSO",quantity:"80",exercisePrice:"0.5",cliffYears:"0",vestingYears:"1",issueDate:"2026-03-01",expirationDate:"2027-03-01",vestingStartDate:"2026-03-01",boardApprovalDate:"2026-02-28"})).recordId;
 assert.equal((await act("recordGrant",{grantId:"G-002",stakeholderId:holder,equityPlanId:planId,type:"NSO",quantity:"21",exercisePrice:"0.5",cliffYears:"0",vestingYears:"1",issueDate:"2026-03-01",expirationDate:"2027-03-01",vestingStartDate:"2026-03-01",boardApprovalDate:"2026-02-28"})).status,422);
 const issueFields={certificateId:"CS-001",stakeholderId:holder,shareClassId:cls,quantity:"9007199254740993",pricePerShare:"1.000001",effectiveDate:"2026-04-01",boardApprovalDate:"2026-03-31"};
 const issueId=crypto.randomUUID();
 const issueRace=await Promise.all([act("recordIssue",issueFields,issueId),act("recordIssue",issueFields,issueId)]);
 assert.deepEqual(issueRace.map(r=>r.status),[200,200]);
 const [one,two]=await Promise.all(issueRace.map(r=>r.json()));assert.equal(one.recordId,two.recordId);
 assert.equal((await act("recordIssue",{...issueFields,quantity:"1"},issueId)).status,409);
 assert.equal((await act("recordIssue",{...issueFields,certificateId:"CS-002",quantity:"907"})).status,422);
 assert.equal((await act("recordIssue",{...issueFields,quantity:"1"})).status,409);
 const transfer=(await record("recordTransfer",{sourceLotId:one.recordId,stakeholderId:recipient,certificateId:"CS-003",quantity:"30",effectiveDate:"2026-05-01"})).recordId;
 await record("recordCancellation",{sourceLotId:transfer,quantity:"5",effectiveDate:"2026-05-02"});
 assert.equal((await act("recordCancellation",{sourceLotId:transfer,quantity:"26",effectiveDate:"2026-05-03"})).status,422);
 assert.equal((await act("recordCancellation",{sourceLotId:transfer,quantity:"1",effectiveDate:"2026-04-30"})).status,422);
 assert.equal((await act("recordExercise",{grantRecordId:grantId,certificateId:"CS-004",quantity:"50",vestedApprovedQuantity:"20",effectiveDate:"2026-10-01"})).status,422);
 await record("recordExercise",{grantRecordId:grantId,certificateId:"CS-004",quantity:"20",vestedApprovedQuantity:"20",effectiveDate:"2026-10-01"});
 const state=await get();
 assert.equal(state.reconciliation.internalConsistent,true);assert.equal(state.reconciliation.activeShares,"9007199254741008");
 assert.equal(state.holdings.find(x=>x.stakeholderId===recipient).quantity,"25");
 assert.equal(state.holdings.find(x=>x.stakeholderId===holder).quantity,"9007199254740983");
 assert.equal(state.grants[0].remaining,"60");assert.equal(state.events.filter(e=>e.action==="recordIssue").length,1);
 const status=await (await send("securities/register/request/"+issueId)).json();assert.equal(status.recorded,true);assert.equal(status.receipt.recordId,one.recordId);
 const otherActor=await sign("cap",email,"5m","other-recording-admin");
 assert.equal((await (await send("securities/register/request/"+issueId,null,otherActor)).json()).recorded,false);
 assert.ok((await (await send("workspace/audits")).json()).events.some(e=>e.action==="recordExercise"));
 assert.equal((await act("recordIssue",{...issueFields,certificateId:"X",stakeholderId:crypto.randomUUID(),quantity:"1"})).status,422);
 const other=options("registered-isolated");other.bindings.SECURITIES_REGISTER_WRITES="true";await mf.setOptions(other);
 assert.deepEqual((await get()).holdings,[]);assert.equal((await act("recordCancellation",{sourceLotId:transfer,quantity:"1",effectiveDate:"2026-05-03"})).status,422);
 opts.bindings.SECURITIES_REGISTER_WRITES="false";await mf.setOptions(opts);
 assert.equal((await get()).reconciliation.activeShares,"9007199254741008");
 assert.equal((await act("recordCancellation",{sourceLotId:transfer,quantity:"1",effectiveDate:"2026-05-03"})).status,403);
});
