import {qaRecords,serveQaEvidence} from "./qa-evidence.mjs";
import qaCapture from "./qa-capture.txt";
import {fundraisingRegister} from "./fundraising-register.mjs";
import {companyUpdates,serveCompanyUpdates} from "./company-updates.mjs";
import { teamRole,teamIdentity,teamOperation,canAccessRoute,serveTeamAccept,serveTeamRoute,isTeamRoute } from "./team.mjs";
import {notifications} from "./notifications.mjs";
import {signingRecords,serveSigning,documentIndexRecords,serveDocumentIndex} from "./esign.mjs";
import {billingStore,billingConfigured,serveBilling,serveBillingWebhook,serveBankAccounts,receivingConfigured} from "./billing.mjs";
import {profileSettings,serveProfileSettings} from "./company-profile.mjs";
import {workspaceMcpModes,workspaceMcpConfig,workspaceMcpGrant,workspaceMcpAllowed,workspaceMcpDraft,serveWorkspaceMcp} from "./mcp-workspace.mjs";
import { readInternalData } from "./internal-data.mjs";
import { securitiesLedger } from "./securities-ledger.mjs";
import { directory,validCompanyConfig } from "./companies.mjs";
import { serveDocuments } from "./documents.mjs";
import { workspace, documentRecords } from "./workspace.mjs";
import { register } from "./register.mjs";
import { readScenarioRevision } from "./revision.mjs";
import { draftAudience, draftActor, exclusiveAudience } from "./draft.mjs";
import { serve } from "./mcp.mjs";
import { avatar, client, style } from "./build/ui.js";
import { DurableObject } from "cloudflare:workers";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { initSync, evaluate } from "./build/captable_edge.js";
import wasm from "./build/captable_edge_bg.wasm";
initSync({ module: wasm });

const valid = (id) =>
  typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id);
const keys = new Map();
async function principal(req, env, allowMember=false) {
  const issuer = env.ACCESS_ISSUER;
  if (
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) ||
    !env.ACCESS_AUD ||
    !env.CAPTABLE_ADMINS ||
    !valid(env.COMPANY_ID) ||
    !["preview", "live", "import"].includes(env.MODE) ||
    (env.MODE !== "preview" && env.COMPANY_ID === "unassigned") ||
    new URL(req.url).origin !== "https://" + env.CAPTABLE_HOST
  )
    return;
  const assertion = req.headers.get("cf-access-jwt-assertion");
  if (!assertion) return;
  if (!keys.has(issuer))
    keys.set(
      issuer,
      createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs")),
    );
  const { payload } = await jwtVerify(assertion, keys.get(issuer), {
    issuer,
    audience: env.ACCESS_AUD,
    algorithms: ["RS256"],
    requiredClaims: ["email", "sub", "iat", "exp"],
  });
  if (!exclusiveAudience(payload.aud, env.ACCESS_AUD)) return;
  const admins = env.CAPTABLE_ADMINS.toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (
    typeof payload.email === "string" && payload.email.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email) &&
    (allowMember||admins.includes(payload.email.toLowerCase())) &&
    valid(payload.sub)
  )
    return {actor:payload.sub,email:payload.email,admin:admins.includes(payload.email.toLowerCase()),issuer};
}

function reply(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
const fail = (status, error) => reply({ error }, status);
const empty = () => ({
  document: null,
  model: null,
  history: [],
  scenarios: [],
  comparison_compatible: true,
});

function summary(id, { revision, plan }, model) {
  const { label, currency, tax_basis, start_month, reference } = plan;
  const {
    equity_value,
    post_money,
    closing_cash,
    first_shortfall,
    first_shortfall_with_raise,
    new_investor_percent,
  } = model;
  const { month: end_month, closing_cash_with_raise } =
    model.projections.at(-1);
  return {
    id,
    revision,
    label,
    currency,
    tax_basis,
    start_month,
    reference,
    equity_value,
    post_money,
    closing_cash,
    first_shortfall,
    first_shortfall_with_raise,
    new_investor_percent,
    end_month,
    closing_cash_with_raise,
  };
}

export class CompanyBook extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS revisions(
      scenario TEXT NOT NULL, version INTEGER NOT NULL, document TEXT NOT NULL, summary TEXT NOT NULL,
      PRIMARY KEY(scenario, version))`);
  }

  qaEvidence(identity,command){return qaRecords(this.ctx.storage,identity,command);}
  fundraisingRegister(actor,command=null){return fundraisingRegister(this.ctx.storage,this.companyEnv(),actor,command);}
  directory(actor, command) { return directory(this.ctx.storage,actor,command); }
  team(base,company,identity,command,admins){return teamOperation(this.ctx.storage,base,company,identity,command,admins);}
  updates(actor,role,grantId,id,command,approved){return companyUpdates(this.ctx.storage,actor,role,grantId,id,command,approved);}
  teamRole(base,company,identity){return teamRole(this.ctx.storage,base,company,identity);}
  teamIdentity(base,company,identity){return teamIdentity(this.ctx.storage,base,company,identity);}
  notifications(actor,role,command,grantId){return notifications(this.ctx.storage,actor,role,command,grantId);}
  signing(identity,command){return signingRecords(this.ctx.storage,this.companyEnv().COMPANY_ID,identity,command);}
  documentIndex(command){return documentIndexRecords(this.ctx.storage,command);}
  billing(command){return billingStore(this.ctx.storage,command);}
  profile(actor,kind,command){return profileSettings(this.ctx.storage,this.companyEnv(),actor,kind,command);}
  workspaceMcpGrant(actor,command=null){return workspaceMcpGrant(this.ctx.storage,this.companyEnv(),actor,command);}
  workspaceMcpAllowed(actor,mode){return workspaceMcpAllowed(this.ctx.storage,this.companyEnv(),actor,mode);}
  workspaceMcpDraft(actor,args){return workspaceMcpDraft(this.ctx.storage,this.companyEnv(),actor,args);}

  configureCompany(meta) {
    if(!validCompanyConfig(meta))throw Error("Invalid company configuration");
    const config={COMPANY_ID:meta.id,COMPANY_NAME:meta.name,COUNTRY:meta.country,CURRENCY:meta.currency,MODE:"live"};
    const store=this.ctx.storage;
    return store.transactionSync(()=>{
      const prior=store.kv.get("company_config");
      if(prior&&JSON.stringify(prior)!==JSON.stringify(config))throw Error("Company configuration mismatch");
      if(!prior)store.kv.put("company_config",config);
      return true;
    });
  }
  companyEnv(){return {...this.env,...(this.ctx.storage.kv.get("company_config")||{})};}
  register(actor, command) {
    return register(this.ctx.storage, this.companyEnv(), actor, command);
  }
  snapshot() {
    return this.ctx.storage.kv.get("source") ?? null;
  }

  restore(source, actor) {
    const storage = this.ctx.storage;
    if (
      this.env.MODE !== "import" ||
      source?.companyId !== this.env.COMPANY_ID ||
      source.name !== this.env.COMPANY_NAME ||
      source.currency !== this.env.CURRENCY ||
      !Array.isArray(source.scenarios) ||
      source.scenarios.length > 32 ||
      !Array.isArray(source.shares) ||
      !Array.isArray(source.records) ||
      source.records.some(
        (r) =>
          r?.companyId !== source.companyId ||
          !valid(r.id) ||
          typeof r.kind !== "string" ||
          typeof r.title !== "string" ||
          (r.detail !== null && typeof r.detail !== "string"),
      )
    )
      return { error: "Company or format mismatch", status: 422 };
    const projection = JSON.parse(
      evaluate(source.companyId, "ownership", JSON.stringify(source.shares)),
    );
    if (projection.error) return { error: projection.error, status: 422 };
    const seen = new Set(),
      rows = [];
    for (const item of source.scenarios) {
      if (
        !valid(item?.id) ||
        seen.has(item.id) ||
        !Array.isArray(item.documents) ||
        !item.documents.length
      )
        return { error: "Invalid scenario", status: 422 };
      seen.add(item.id);
      for (const [index, doc] of item.documents.entries()) {
        if (
          doc?.revision !== index + 1 ||
          !valid(doc.actor_id) ||
          typeof doc.saved_at !== "string" ||
          !/^\d{1,12}$/.test(doc.saved_at) ||
          !doc.plan
        )
          return { error: "Invalid revision chain", status: 422 };
        const result = JSON.parse(
          evaluate(source.companyId, "forecast", JSON.stringify(doc.plan)),
        );
        if (!result.model) return { error: "Invalid forecast", status: 422 };
        rows.push([
          item.id,
          doc.revision,
          JSON.stringify(doc),
          JSON.stringify(
            summary(item.id, { ...doc, plan: result.plan }, result.model),
          ),
        ]);
      }
    }
    return storage.transactionSync(() => {
      if (
        this.snapshot() ||
        storage.sql.exec("SELECT 1 FROM revisions LIMIT 1").toArray().length
      )
        return { error: "Destination is not empty", status: 409 };
      for (const row of rows) {
        storage.sql.exec("INSERT INTO revisions VALUES(?,?,?,?)", ...row);
        const saved = storage.sql
          .exec(
            "SELECT document FROM revisions WHERE scenario=? AND version=?",
            row[0],
            row[1],
          )
          .one();
        if (saved.document !== row[2]) throw Error("Readback mismatch");
      }
      const receipt = {
        actor,
        at: new Date().toISOString(),
        scenarios: seen.size,
        revisions: rows.length,
        shares: source.shares.length,
        records: source.records.length,
      };
      const saved = {
        receipt,
        projection,
        shares: source.shares,
        records: source.records,
      };
      storage.kv.put("source", saved);
      if (JSON.stringify(this.snapshot()) !== JSON.stringify(saved))
        throw Error("Snapshot mismatch");
      return receipt;
    });
  }

  securitiesRegister(actor,command=null){return securitiesLedger(this.ctx.storage,this.companyEnv(),actor,command,this.snapshot());}
  documentRecords(actor,room,command) { return documentRecords(this.ctx.storage,actor,room,command); }
  workspace(actor, kind, command) {
    const result=workspace(this.ctx.storage,this.companyEnv(),actor,kind,command);
    if(kind==="reports"&&!command&&!result.error){
      const snapshot=this.snapshot();
      result.ownershipSnapshot=snapshot?{available:true,projection:snapshot.projection,receipt:snapshot.receipt,scope:"imported source only"}:{available:false};
    }
    return result;
  }

  revision(id, version) {
    return readScenarioRevision(this.ctx.storage, this.companyEnv(), id, version, evaluate);
  }

  list() {
    const scenarios = this.ctx.storage.sql
      .exec(`SELECT r.summary FROM revisions r JOIN
      (SELECT scenario, max(version) AS version FROM revisions GROUP BY scenario)
      USING (scenario, version) ORDER BY scenario`)
      .toArray()
      .map((row) => JSON.parse(row.summary));
    const comparison_compatible = scenarios.every(
      (s) =>
        s.tax_basis !== "not_recorded" &&
        ["currency", "tax_basis", "start_month", "end_month"].every(
          (k) => s[k] === scenarios[0][k],
        ),
    );
    return { ...empty(), scenarios, comparison_compatible };
  }

  scenario(id, change) {
    const store = this.ctx.storage;
    return store.transactionSync(() => {
      const latest = store.sql
        .exec(
          "SELECT version,document FROM revisions WHERE scenario=? ORDER BY version DESC LIMIT 1",
          id,
        )
        .toArray()[0];
      let document, model;
      if (change) {
        const { expected, actor, forecast } = change;
        if (expected !== (latest?.version ?? 0))
          return { error: "Revision conflict", status: 409 };
        if (
          !latest &&
          store.sql
            .exec("SELECT COUNT(DISTINCT scenario) AS n FROM revisions")
            .one().n >= 32
        )
          return { error: "Scenario limit reached", status: 422 };
        document = {
          revision: expected + 1,
          actor_id: actor,
          saved_at: String(Math.floor(Date.now() / 1000)),
          plan: forecast.plan,
        };
        model = forecast.model;
        store.sql.exec(
          "INSERT INTO revisions VALUES(?,?,?,?)",
          id,
          document.revision,
          JSON.stringify(document),
          JSON.stringify(summary(id, document, model)),
        );
      } else {
        if (!latest) return empty();
        document = JSON.parse(latest.document);
        model = JSON.parse(
          evaluate(
            this.companyEnv().COMPANY_ID,
            "forecast",
            JSON.stringify(document.plan),
          ),
        ).model;
        if (!model || document.revision !== latest.version)
          throw Error("Invalid stored revision");
      }
      const history = store.sql
        .exec(
          "SELECT summary,document ->> '$.saved_at' AS saved_at FROM revisions WHERE scenario=? ORDER BY version DESC LIMIT 20",
          id,
        )
        .toArray()
        .map(({ summary, saved_at }) => {
          const { revision, label, equity_value, currency, reference } =
            JSON.parse(summary);
          return {
            revision,
            label,
            equity_value,
            currency,
            reference,
            saved_at,
          };
        });
      return { ...empty(), document, model, history };
    });
  }
}

async function body(req) {
  const reader = req.body?.getReader();
  if (!reader) throw fail(400, "Missing input");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    raw = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(raw + decoder.decode());
    if ((size += value.byteLength) > 131072) {
      await reader.cancel();
      throw fail(413, "Input too large");
    }
    raw += decoder.decode(value, { stream: true });
  }
}

async function handle(req, env) {
  const path=new URL(req.url).pathname;
  const base=env.COMPANY_ID;
  const billingBook=()=>env.BOOKS.getByName("captable:billing:v1:"+base);
  // Exact webhook path, cryptographic provider authentication inside the handler.
  // No Access/route exception or provider binding is enabled by this source.
  if(path==="/api/captable/v1/billing/webhook")return serveBillingWebhook(req,env,billingBook);
  const scopedMode=Object.hasOwn(workspaceMcpModes,path)?workspaceMcpModes[path]:null;
  if(scopedMode){
    const config=workspaceMcpConfig(env);
    if(!config?.[scopedMode])return fail(403,"Scoped Access capability is not configured");
    const identity=await principal(req,{...env,ACCESS_AUD:config[scopedMode]}).catch(()=>null);
    if(!identity?.admin)return fail(403,"Forbidden");
    const resolve=async(id,actor)=>{
      if(actor!==identity.actor)return null;
      if(id===base){const book=env.BOOKS.getByName("captable:v1:"+id,{locationHint:"oc"});return {book,env,readSecuritiesRegister:actor=>book.securitiesRegister(actor,null)};}
      const directory=env.BOOKS.getByName("captable:companies:v1:"+base);
      const meta=await directory.directory(actor,{op:"get",id});
      if(!meta||meta.role!=="owner"||await directory.teamRole(base,id,identity)!=="owner")return null;
      const book=env.BOOKS.getByName("captable:v1:"+meta.id,{locationHint:"oc"});
      await book.configureCompany(meta);
      return {book,env:{...env,COMPANY_ID:meta.id,COMPANY_NAME:meta.name,CURRENCY:meta.currency,COUNTRY:meta.country},readSecuritiesRegister:actor=>book.securitiesRegister(actor,null)};
    };
    return serveWorkspaceMcp(req,body,scopedMode,identity,resolve,true);
  }
  const mcp=path==="/mcp";
  // A misconfigured shared audience would let a browser or MCP caller
  // cross the financial operation boundary. Fail closed before opening a book.
  if (mcp && (!env.MCP_AUD || !env.ACCESS_AUD || env.MCP_AUD === env.ACCESS_AUD))
    return fail(403, "Forbidden");
  let identity = await principal(
    req,
    mcp ? { ...env, ACCESS_AUD: env.MCP_AUD } : env,!mcp
  ).catch(() => null);
  // Existing reader audience is unchanged; only a distinct, explicitly
  // enabled exclusive audience and verified immutable subject can write drafts.
  let draft = null;
  if (mcp && !identity) {
    const config = draftAudience(env);
    if (config) {
      const candidate = await principal(req, { ...env, ACCESS_AUD: config.aud }).catch(() => null);
      draft = draftActor(config, candidate);
      if (draft) identity = candidate;
    }
  }
  if (!identity) return fail(403, "Forbidden");
  const { actor, email } = identity;
  const url = new URL(req.url);
  const adminEmails=env.CAPTABLE_ADMINS.split(",").map(s=>s.trim()).filter(Boolean);
  const directoryBook=()=>env.BOOKS.getByName("captable:companies:v1:"+base);
  const baseRole=identity.admin?"owner":mcp?null:await directoryBook().teamRole(base,base,identity);
  if(!mcp&&url.pathname==="/api/captable/v1/team/accept"){
    if(env.MODE!=="live")return fail(423,"Workspace not live");
    return serveTeamAccept(req,body,directoryBook(),identity,base,adminEmails);
  }
  const companiesRoute=url.pathname==="/api/captable/v1/companies";
  const companyApi=url.pathname.match(/^\/api\/captable\/v1\/company\/([0-9a-f-]{36})(\/.*)$/);
  if(companiesRoute){
    if(env.MODE!=="live")return fail(423,"Workspace not live");
    if(req.method==="GET")return reply({...await directoryBook().directory(actor,null),base:baseRole?{name:env.COMPANY_NAME,country:env.COUNTRY,currency:env.CURRENCY}:null,creationEnabled:identity.admin&&env.ALLOW_COMPANY_CREATION==="true"});
    if(req.method!=="POST")return fail(405,"Method not allowed");
    if(!identity.admin||env.ALLOW_COMPANY_CREATION!=="true")return fail(403,"Company creation is not enabled");
    if(req.headers.get("origin")!==url.origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return fail(403,"Forbidden");
    let input;try{input=await body(req)}catch(e){return e instanceof Response?e:fail(400,"Invalid JSON")}
    if(input?.op!=="create")return fail(400,"Invalid company command");
    const reservation=await directoryBook().directory(actor,input);
    if(!reservation||reservation.error)return fail(reservation?.status||422,reservation?.error||"Invalid company request");
    const meta=reservation.company;
    // Configure is an idempotent immutable operation. A failed response or
    // interrupted setup leaves the reservation hidden until the exact retry
    // configures the same book and commits readiness.
    try{
      await env.BOOKS.getByName("captable:v1:"+meta.id).configureCompany(meta);
      const completed=await directoryBook().directory(actor,{op:"ready",requestId:input.requestId,companyId:meta.id});
      if(completed.error)return fail(completed.status,completed.error);
      return reply({company:completed.company},201);
    }catch{return fail(503,"Company setup interrupted; retry the same request");}
  }
  let role=baseRole;
  if(companyApi){
    if(env.MODE!=="live")return fail(404,"Company not found");
    const meta=await directoryBook().directory(actor,{op:"get",id:companyApi[1]});
    if(!meta)return fail(404,"Company not found");
    await env.BOOKS.getByName("captable:v1:"+meta.id).configureCompany(meta);
    role=meta.role;
    env={...env,COMPANY_ID:meta.id,COMPANY_NAME:meta.name,CURRENCY:meta.currency,COUNTRY:meta.country,MODE:"live",MEMBER_ROLE:meta.role};
    url.pathname="/api/captable/v1"+companyApi[2];
  }
  const book = () =>
    env.BOOKS.getByName("captable:v1:" + env.COMPANY_ID, {
      locationHint: "oc",
    });
  if (mcp) return serve(req, body, book, env, evaluate, draft);
  const apiRoot="/api/captable/v1";
  let member=null;
  if(url.pathname.startsWith(apiRoot+"/")){
    const relative=url.pathname.slice(apiRoot.length);
    if(!role)return fail(403,"Company membership required");
    member=await directoryBook().teamIdentity(base,env.COMPANY_ID,identity);
    role=member?.role;
    if(!role||!canAccessRoute(role,req.method,relative))return fail(403,"Company membership or role required");
    env={...env,MEMBER_ROLE:role};
    if(isTeamRoute(relative)){if(env.MODE!=="live")return fail(423,"Workspace not live");return serveTeamRoute(req,body,relative,directoryBook(),book(),identity,base,env.COMPANY_ID,role,adminEmails,member.grantId||null);}
    const scopedIdentity={...identity,role,grantId:member.grantId||null};
    if(/^\/qa-evidence(?:\/(?:capability|review|[0-9a-f]{64}))?$/.test(relative)){const stillMember=async()=>{const current=await directoryBook().teamIdentity(base,env.COMPANY_ID,identity);return current?.role===scopedIdentity.role&&(current.grantId||null)===scopedIdentity.grantId;};return serveQaEvidence(req,env,scopedIdentity,book,relative,base,stillMember);}

    if(/^\/updates(?:\/[0-9a-f-]{36})?$/.test(relative)){if(env.MODE!=="live")return fail(423,"Workspace not live");return serveCompanyUpdates(req,body,relative,directoryBook(),book(),identity,base,env.COMPANY_ID,adminEmails);}
    if(/^\/signing(?:\/[0-9a-f-]{36}(?:\/(?:document|signed-pdf|pdf-preview))?)?$/.test(relative))return serveSigning(req,env,scopedIdentity,book,url.pathname,body);
    if(/^\/document-index(?:\/[0-9a-f-]{36}(?:\/pdf-preview)?|\/rooms\/[0-9a-f-]{36})?$/.test(relative))return serveDocumentIndex(req,env,scopedIdentity,book,url.pathname);
    if(["/billing","/billing/checkout","/billing/portal"].includes(relative))return serveBilling(req,env,{actor,role,ledger:billingBook,route:relative.slice(1),companyPrefix:companyApi?"/company/"+env.COMPANY_ID:"/company"});
    if(["/bank-accounts","/bank-accounts/manage"].includes(relative))return serveBankAccounts(req,env,{actor,role,route:relative.slice(1)});
    const pm=relative.match(/^\/settings\/(company|profile)(\/image)?$/);
    if(pm)return serveProfileSettings(req,env,actor,email,book,pm[1],Boolean(pm[2]),body);
    if(relative==="/developer"){
      if(env.MODE!=="live"||role!=="owner")return fail(403,"Forbidden");
      if(req.method==="GET")return reply(await book().workspaceMcpGrant(actor,null));
      if(req.method!=="POST")return fail(405,"Method not allowed");
      if(req.headers.get("origin")!==url.origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return fail(403,"Forbidden");
      let input;try{input=await body(req)}catch(e){return e instanceof Response?e:fail(400,"Invalid JSON")}
      if(!input)return fail(422,"Missing grant command");
      const result=await book().workspaceMcpGrant(actor,input);
      return result.error?fail(result.status,result.error):reply(result);
    }
  }else if(req.method==="GET"&&!baseRole&&(url.pathname==="/"||url.pathname==="/company"||url.pathname==="/company/")){
    const list=await directoryBook().directory(actor,null),first=list.companies[0];
    return new Response(null,{status:302,headers:{Location:first?"/company/"+first.id+(first.role==="signer"?"/documents/esign":""):"/company/invite","Cache-Control":"private, no-store"}});
  }

  if(url.pathname==="/api/captable/v1/internal/opsfold"){if(req.method!=="GET")return fail(405,"Method not allowed");return reply(await readInternalData(env,env.COMPANY_ID));}
  const securitiesReceipt=url.pathname.match(/^\/api\/captable\/v1\/securities\/register\/request\/([0-9a-f-]{36})$/);
  if(securitiesReceipt){
    if(req.method!=="GET")return fail(405,"Method not allowed");
    if(env.MODE!=="live")return fail(423,"Workspace not live");
    return reply(await book().securitiesRegister(actor,{op:"requestStatus",requestId:securitiesReceipt[1]}));
  }
  if(url.pathname==="/api/captable/v1/fundraising/register"){
    if(env.MODE!=="live"||role!=="owner")return fail(403,"Forbidden");
    if(req.method==="GET")return reply(await book().fundraisingRegister(actor,null));
    if(req.method!=="POST")return fail(405,"Method not allowed");
    if(req.headers.get("origin")!==url.origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return fail(403,"Forbidden");
    let input;try{input=await body(req)}catch(e){return e instanceof Response?e:fail(400,"Invalid JSON")}
    if(input===null)return fail(422,"Missing fundraising command");
    const result=await book().fundraisingRegister(actor,input);
    return result.error?fail(result.status,result.error):reply(result);
  }
  if(url.pathname==="/api/captable/v1/securities/register"){
    if(env.MODE!=="live")return fail(423,"Workspace not live");
    if(req.method==="GET"){const value=await book().securitiesRegister(actor,null);return reply({...value,writeEnabled:value.writeEnabled&&role==="owner"});}
    if(req.method!=="POST")return fail(405,"Method not allowed");
    if(req.headers.get("origin")!==url.origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return fail(403,"Forbidden");
    let input;try{input=await body(req)}catch(e){return e instanceof Response?e:fail(400,"Invalid JSON")}
    if(!input?.op||input.op==="requestStatus")return fail(400,"Invalid register command");
    const result=await book().securitiesRegister(actor,input);
    return result.error?fail(result.status,result.error):reply(result);
  }
  const documentMatch=url.pathname.match(/^\/api\/captable\/v1\/workspace\/data-rooms\/([0-9a-f-]{36})\/files(?:\/([0-9a-f-]{36}))?$/);
  if(documentMatch) return serveDocuments(req,env,actor,book,documentMatch);
  const root = "/api/captable/v1";
  const match = url.pathname.match(
    /^\/api\/captable\/v1\/scenarios\/([A-Za-z0-9_-]{1,100})$/,
  );
  const workspaceMatch = url.pathname.match(/^\/api\/captable\/v1\/workspace\/([a-z-]{1,40})$/);
  const revisionMatch = url.pathname.match(
    /^\/api\/captable\/v1\/scenarios\/([A-Za-z0-9_-]{1,100})\/revisions\/([1-9][0-9]*)$/,
  );
  const live = env.MODE === "live";
  const preview = env.MODE === "preview";
  if (req.method === "GET") {
    const headers = {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"+(live&&env.QA_WIDGET_ENABLED==="true"?" blob:; media-src blob:":"")+"; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      "Referrer-Policy": "no-referrer",
    };
    const asset = (content, type) =>
      new Response(content, {
        headers: { ...headers, "Content-Type": type + "; charset=utf-8" },
      });
    if (url.pathname === "/placeholders/user.svg")
      return asset(avatar, "image/svg+xml");
    if (
      url.pathname === "/" ||
      /^\/company(?:\/[a-z0-9-]+)*\/?$/.test(url.pathname)
    )
      return asset(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CapTable · TWN Group</title><link rel="stylesheet" href="/style.css"></head><body data-mode="${live ? "live" : "preview"}"><div id="app"></div><script defer src="/app.js"></script>${live&&env.QA_WIDGET_ENABLED==="true"?`<script defer src="/qa-capture.js" data-upload="/api/captable/v1/qa-evidence" data-release="${/^[A-Za-z0-9._:+-]{0,80}$/.test(env.QA_RELEASE||"")?(env.QA_RELEASE||""):""}"></script>`:""}</body></html>`,
        "text/html",
      );
    if (url.pathname === "/qa-capture.js"&&live&&env.QA_WIDGET_ENABLED==="true") return asset(qaCapture, "text/javascript");
    if (url.pathname === "/app.js") return asset(client, "text/javascript");
    if (url.pathname === "/style.css") return asset(style, "text/css");
    if (workspaceMatch) {
      const result=await book().workspace(actor,workspaceMatch[1],null);
      return result.error ? fail(result.status,result.error) : reply(result);
    }
    if (url.pathname === root + "/company")
      return reply({
        live,
        email,
        clientScope:Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(actor))),b=>b.toString(16).padStart(2,"0")).join(""),
        name: env.COMPANY_NAME,
        currency: env.CURRENCY,
        country: env.COUNTRY,
        identityAuthority: companyApi?"Cloudflare Access + company membership":"Cloudflare Access",
        memberRole:companyApi?role:identity.admin?"administrator":role,
        memberPolicy:role,
        billingConfigured: billingConfigured(env),
        bankAccountsConfigured:receivingConfigured(env),
        teamManagementConfigured:live&&Boolean(role),
        documentStorageConfigured: Boolean(env.DOCUMENTS),
      });
    if (url.pathname === root + "/ownership"){
      const ledger=preview?null:await book().securitiesRegister(actor,null);
      return reply({
        snapshot:preview?null:((await book().snapshot())?.projection??null),
        recorded:ledger?.reconciliation?.journalEntries>0?{activeShares:ledger.reconciliation.activeShares,internalConsistent:ledger.reconciliation.internalConsistent,journalEntries:ledger.reconciliation.journalEntries,scope:ledger.reconciliation.scope}:null,
      });
    }
    if (live && url.pathname === root + "/register")
      return reply(await book().register(actor, null));
    if (url.pathname === root + "/records")
      return reply({
        records: preview ? null : ((await book().snapshot())?.records ?? null),
      });
    if (url.pathname === root + "/migration")
      return reply({
        receipt: preview ? null : ((await book().snapshot())?.receipt ?? null),
      });
    if (preview && (match || url.pathname === root + "/scenarios"))
      return reply(empty());
  }

  if (req.method === "GET") {
    if (revisionMatch) {
      if (!live) return fail(423, "Workspace not live");
      const version = Number(revisionMatch[2]);
      if (!Number.isSafeInteger(version)) return fail(400, "Invalid revision");
      const result = await book().revision(revisionMatch[1], version);
      return result.error ? fail(result.status, result.error) : reply(result);
    }
    if (url.pathname === root + "/scenarios") return reply(await book().list());
    if (match) return reply(await book().scenario(match[1], null));
    return fail(404, "Unknown route");
  }
  if (req.method !== "POST") return fail(405, "Method not allowed");
  if (
    req.headers.get("origin") !== url.origin ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return fail(403, "Forbidden");
  if (workspaceMatch) {
    if(!live) return fail(423,"Workspace not live");
    let input;
    try{input=await body(req)}catch(e){return e instanceof Response?e:fail(400,"Invalid JSON")}
    const result=await book().workspace(actor,workspaceMatch[1],input);
    return result.error?fail(result.status,result.error):reply(result);
  }
  if (live && url.pathname === root + "/register") {
    let action;
    try {
      action = await body(req);
    } catch {
      return fail(400, "Invalid action");
    }
    if (!action?.op) return fail(400, "Missing action");
    const result = await book().register(actor, action);
    return result.error ? fail(422, result.error) : reply(result);
  }
  if (url.pathname === root + "/migration" && env.MODE === "import" && !companyApi) {
    let source;
    try {
      source = await body(req);
    } catch {
      return fail(400, "Invalid or oversized snapshot");
    }
    if (env.SNAPSHOTS) {
      if (source?.from !== "r2" || Object.keys(source).length !== 1)
        return fail(400, "Use bound snapshot");
      const object = await env.SNAPSHOTS.get(
        "captable/v1/" + env.COMPANY_ID + ".json",
      );
      if (!object || object.size > 131072)
        return fail(422, "Missing or oversized snapshot");
      source = await object.json();
    }
    const receipt = await book().restore(source, actor);
    return receipt.error ? fail(receipt.status, receipt.error) : reply(receipt);
  }
  if (url.pathname === root + "/preview/provenance") {
    if (!live) return fail(423, "Workspace not live");
    let input;
    try {
      input = await body(req);
    } catch (e) {
      return e instanceof Response ? e : fail(400, "Invalid JSON");
    }
    const result = JSON.parse(
      evaluate(env.COMPANY_ID, "forecast_with_provenance", JSON.stringify(input)),
    );
    return result.error ? fail(422, result.error) : reply(result);
  }
  if (match && !live)
    return fail(423, "Saving disabled until migration is verified");
  const ownership = url.pathname === root + "/ownership/preview";
  if (!match && !ownership && url.pathname !== root + "/preview")
    return fail(404, "Unknown route");
  let input;
  try {
    input = await body(req);
  } catch (e) {
    return e instanceof Response ? e : fail(400, "Invalid JSON");
  }
  const fields = ownership
    ? ["shares"]
    : match
      ? ["plan", "expectedRevision"]
      : ["plan"];
  if (
    !input ||
    typeof input !== "object" ||
    Object.keys(input).length !== fields.length ||
    !fields.every((k) => Object.hasOwn(input, k))
  )
    return fail(400, "Invalid request fields");
  const result = JSON.parse(
    evaluate(
      env.COMPANY_ID,
      ownership ? "ownership" : "forecast",
      JSON.stringify(ownership ? input.shares : input.plan),
    ),
  );
  if (result.error) return fail(422, result.error);
  if (ownership) return reply(result);
  if (!match) return reply({ ...empty(), model: result.model });
  const expected = input.expectedRevision;
  if (
    !Number.isSafeInteger(expected) ||
    expected < 0 ||
    expected >= Number.MAX_SAFE_INTEGER
  )
    return fail(400, "Invalid revision");
  const saved = await book().scenario(match[1], {
    expected,
    actor,
    forecast: result,
  });
  return saved.error ? fail(saved.status, saved.error) : reply(saved);
}
export default {
  async fetch(req, env) {
    try {
      return await handle(req, env);
    } catch {
      return fail(503, "CapTable unavailable");
    }
  },
};
