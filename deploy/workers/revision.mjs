// Exact, read-only access to one immutable scenario revision in its company DO.
// Caller is the authenticated, company-bound Worker; company ID is not a tool argument.
export function readScenarioRevision(store, env, scenarioId, revision, evaluate) {
  if (env.MODE !== "live")
    return { error: "Workspace not live", status: 423 };
  if (typeof scenarioId !== "string" ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(scenarioId) ||
      !Number.isSafeInteger(revision) || revision < 1)
    return { error: "Invalid scenario or revision", status: 400 };

  const row = store.sql.exec(
    "SELECT document FROM revisions WHERE scenario=? AND version=?",
    scenarioId, revision,
  ).toArray()[0];
  if (!row) return { error: "Revision not found", status: 404 };
  const document = JSON.parse(row.document);
  if (document?.revision !== revision)
    throw new Error("Invalid stored revision");
  const forecast = JSON.parse(
    evaluate(env.COMPANY_ID, "forecast", JSON.stringify(document.plan)),
  );
  if (!forecast.model || forecast.error)
    throw new Error("Invalid stored forecast");
  // Model is recomputed with the current finance engine, not a historical model snapshot.
  return { scenarioId, document, model: forecast.model };
}
