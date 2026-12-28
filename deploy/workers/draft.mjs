// Source-only, default-off planning draft admission. This is not an equity,
// register, filing, payment or membership authority.
const subject = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(s);
const draftId = (s) => typeof s === "string" && /^draft_[A-Za-z0-9_-]{1,94}$/.test(s);

export function draftAudience(env) {
  const aud = env.MCP_DRAFT_AUD;
  if (env.MODE !== "live" || env.MCP_DRAFT_ENABLED !== "true" ||
      typeof aud !== "string" || !aud || !env.MCP_AUD || !env.ACCESS_AUD ||
      aud === env.MCP_AUD || aud === env.ACCESS_AUD ||
      typeof env.MCP_DRAFT_SUBJECTS !== "string")
    return null;
  const subjects = env.MCP_DRAFT_SUBJECTS.split(",").map(s=>s.trim());
  if (!subjects.length || subjects.some(s=>!subject(s))) return null;
  return {aud, subjects};
}
export function draftActor(config, identity) {
  return config && subject(identity?.actor) && config.subjects.includes(identity.actor)
    ? {actor:identity.actor} : null;
}
export function exclusiveAudience(aud, expected) {
  return aud === expected || (Array.isArray(aud) && aud.length === 1 && aud[0] === expected);
}
export function validDraftArgs(args) {
  return args && typeof args === "object" && !Array.isArray(args) &&
    Object.keys(args).length === 3 && draftId(args.scenarioId) &&
    Number.isSafeInteger(args.expectedRevision) && args.expectedRevision >= 0 &&
    args.expectedRevision < Number.MAX_SAFE_INTEGER &&
    args.plan && typeof args.plan === "object" && !Array.isArray(args.plan) &&
    Object.hasOwn(args,"scenarioId") && Object.hasOwn(args,"expectedRevision") &&
    Object.hasOwn(args,"plan");
}
export async function saveDraft(book, env, verifiedActor, args, evaluate) {
  // The caller derives verifiedActor from independently verified Access claims,
  // never the tool arguments. Recheck enabled mode and subject allowlist here.
  if (!draftActor(draftAudience(env), verifiedActor))
    return {error:"Draft writing disabled or not authorised",status:403};
  if (!validDraftArgs(args)) return {error:"Invalid draft arguments",status:400};
  const forecast = JSON.parse(evaluate(env.COMPANY_ID,"forecast",JSON.stringify(args.plan)));
  if (forecast.error || !forecast.model || forecast.plan?.currency !== env.CURRENCY)
    return {error:"Invalid forecast or company currency",status:422};
  // The existing company DO serialises revision CAS; never recreate a second ledger.
  return book().scenario(args.scenarioId,{
    expected:args.expectedRevision,
    actor:verifiedActor.actor,
    forecast,
  });
}
