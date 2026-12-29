import { draftAudience, draftActor, validDraftArgs, saveDraft } from "./draft.mjs";
const readCatalog = {
  workspace_status: [
    "Show company name, currency and planning availability",
    {},
  ],
  list_scenarios: ["Compare saved financial planning scenarios", {}],
  read_scenario: [
    "Read a saved forecast, assumptions and recent revision history",
    { scenarioId: { type: "string", pattern: "^[A-Za-z0-9_-]{1,100}$" } },
  ],
  read_scenario_revision: [
    "Read an exact saved scenario revision; forecast is recomputed using the current engine",
    {
      scenarioId: { type: "string", pattern: "^[A-Za-z0-9_-]{1,100}$" },
      revision: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
    },
  ],
  ownership_summary: [
    "Summarise active shares by class without holder details",
    {},
  ],
  company_records: ["List company record summaries", {}],
  preview_evidenced_scenario: [
    "Preview monthly cash forecast with typed caller-asserted provenance and exact arithmetic; no source verification or save",
    { plan: {type:"object"}, evidence: {type:"object"} },
  ],
  preview_scenario: [
    "Calculate a forecast from a FinancePlan without saving it. Money fields are decimal strings.",
    { plan: { type: "object" } },
  ],
};
const draftCatalog = {
  save_draft_scenario: [
    "Save a planning draft under draft_ prefix using expected revision CAS; never issues securities or changes ownership",
    {
      scenarioId: {type:"string",pattern:"^draft_[A-Za-z0-9_-]{1,94}$"},
      expectedRevision: {type:"integer",minimum:0,maximum:Number.MAX_SAFE_INTEGER-1},
      plan: {type:"object"},
    },
  ],
};
export async function serve(req, body, book, env, evaluate, verifiedDraftActor = null) {
  const writer = Boolean(verifiedDraftActor);
  if (writer && !draftActor(draftAudience(env), verifiedDraftActor))
    return new Response(null,{status:403});
  const catalog = writer ? draftCatalog : readCatalog;
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const origin = req.headers.get("origin");
  if (origin !== null && origin !== new URL(req.url).origin)
    return new Response(null, { status: 403 });
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    return new Response(null, { status: 415 });
  let call;
  try {
    call = await body(req);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (call?.jsonrpc !== "2.0" || typeof call.method !== "string")
    return new Response(null, { status: 400 });
  if (call.id === undefined) return new Response(null, { status: 202 });
  const reply = (result, error) =>
    Response.json(
      { jsonrpc: "2.0", id: call.id, result, error },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  if (call.method === "initialize") {
    const version = call.params?.protocolVersion;
    return reply({
      protocolVersion: ["2025-03-26", "2025-06-18", "2025-11-25"].includes(
        version,
      )
        ? version
        : "2025-11-25",
      serverInfo: { name: "twn-captable", version: "1.0.0" },
      capabilities: { tools: {} },
    });
  }
  if (call.method === "ping") return reply({});
  if (call.method === "tools/list")
    return reply({
      tools: Object.entries(catalog).map(
        ([name, [description, properties]]) => ({
          name,
          description,
          inputSchema: {
            type: "object",
            properties,
            required: Object.keys(properties),
            additionalProperties: false,
          },
          annotations: {
            readOnlyHint: !writer,
            destructiveHint: false,
            openWorldHint: false,
          },
        }),
      ),
    });
  if (call.method !== "tools/call")
    return reply(undefined, { code: -32601, message: "Method not found" });
  const { name, arguments: args = {} } = call.params ?? {};
  if (
    typeof name !== "string" ||
    !Object.hasOwn(catalog, name) ||
    !args ||
    typeof args !== "object" ||
    Array.isArray(args) ||
    Object.keys(args).length !== Object.keys(catalog[name][1]).length ||
    Object.keys(args).some((k) => !Object.hasOwn(catalog[name][1], k)) ||
    (["read_scenario", "read_scenario_revision"].includes(name) &&
      (typeof args.scenarioId !== "string" ||
        !/^[A-Za-z0-9_-]{1,100}$/.test(args.scenarioId))) ||
    (name === "read_scenario_revision" &&
      (!Number.isSafeInteger(args.revision) || args.revision < 1)) ||
    (writer && !validDraftArgs(args))
  )
    return reply(undefined, {
      code: -32602,
      message: "Invalid tool or arguments",
    });
  const respond = (value, isError = false) =>
    reply({
      content: [{ type: "text", text: JSON.stringify(value) }],
      isError,
    });
  if (writer) {
    const result = await saveDraft(book, env, verifiedDraftActor, args, evaluate);
    return respond(result, Boolean(result.error));
  }
  if (name === "workspace_status")
    return respond({
      company: env.COMPANY_NAME,
      currency: env.CURRENCY,
      mode: env.MODE,
    });
  if (name === "preview_scenario") {
    const result = JSON.parse(
      evaluate(env.COMPANY_ID, "forecast", JSON.stringify(args.plan)),
    );
    return respond(result.model || result, Boolean(result.error));
  }
  if (env.MODE !== "live")
    return respond({ error: "Workspace not live" }, true);
  if (name === "preview_evidenced_scenario") {
    const result = JSON.parse(evaluate(env.COMPANY_ID, "forecast_with_provenance", JSON.stringify(args)));
    return respond(result, Boolean(result.error));
  }
  if (name === "list_scenarios") return respond(await book().list());
  if (name === "read_scenario")
    return respond(await book().scenario(args.scenarioId, null));
  if (name === "read_scenario_revision") {
    const result = await book().revision(args.scenarioId, args.revision);
    return respond(result, Boolean(result.error));
  }
  const source = await book().snapshot();
  if (name === "company_records") {
    const reg = await book().register("read", null);
    return respond({
      officers: reg.officers.length,
      identifiers: reg.identifiers.length,
      obligations: reg.obligations.map(({ title, dueAt, status }) => ({
        title,
        dueAt,
        status,
      })),
      imported: source?.records?.length || 0,
    });
  }
  if (!source) return respond({ available: false });

  const classes = new Map();
  for (const row of source.projection.holdings)
    classes.set(
      row.shareClassId,
      (classes.get(row.shareClassId) || 0n) + BigInt(row.quantity),
    );
  return respond({
    activeShares: source.projection.activeShares,
    classes: Array.from(classes, ([id, n]) => ({ id, quantity: String(n) })),
  });
}
