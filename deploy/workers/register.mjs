import { z } from "zod";
import {
  identifierTypesFor,
  obligationGuidance,
  officeholderGuidance,
} from "../../src/lib/business-records/rules";
import {
  officerSchema,
  identifierSchema,
  obligationSchema,
  obligationStatusSchema,
  officerEvidenceSchema,
  recordDateSchema,
} from "../../src/trpc/routers/records-router/schema";

const actions = {
  addOfficer: ["officers", officerSchema],
  addIdentifier: ["identifiers", identifierSchema],
  addObligation: ["obligations", obligationSchema],
  setObligationStatus: ["obligations", obligationStatusSchema],
  ceaseOfficer: [
    "officers",
    z.object({ id: z.string().uuid(), resignedAt: recordDateSchema }).strict(),
  ],
  updateOfficerEvidence: ["officers", officerEvidenceSchema],
};
export function register(store, env, actor, command) {
  const db = store.sql;
  db.exec(
    "CREATE TABLE IF NOT EXISTS company_register(id TEXT PRIMARY KEY, kind TEXT, data TEXT, actor TEXT, updated TEXT)",
  );
  const country = env.COUNTRY;
  if (!command) {
    const overview = {
      company: {
        name: env.COMPANY_NAME,
        incorporationCountry: country,
        incorporationType: env.COMPANY_TYPE || "Unspecified",
      },
      identifierTypes: identifierTypesFor(country),
      guidance: obligationGuidance(country),
      officeholderGuidance: officeholderGuidance(country),
      asOfDate: new Date().toISOString().slice(0, 10),
      officers: [],
      identifiers: [],
      obligations: [],
    };
    for (const row of db.exec(
      "SELECT kind,data FROM company_register ORDER BY updated DESC",
    ))
      overview[row.kind].push(JSON.parse(row.data));
    overview.obligations.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
    return overview;
  }
  const { op, input } = command;
  const bad = (error) => ({ error });
  if (
    env.MODE !== "live" ||
    typeof op !== "string" ||
    !Object.hasOwn(actions, op)
  )
    return bad("Unsupported action");
  const [kind, schema] = actions[op],
    result = schema.safeParse(input);
  if (!result.success) return bad(result.error.issues[0].message);
  const data = result.data;
  return store.transactionSync(() => {
    const get = (id, group) =>
      JSON.parse(
        db
          .exec(
            "SELECT data FROM company_register WHERE id=? AND kind=?",
            id,
            group,
          )
          .toArray()[0]?.data || "null",
      );
    const prior = data.id ? get(data.id, kind) : null;
    if (data.id && !prior) return bad("Record not found");
    if (op === "addIdentifier") {
      if (!identifierTypesFor(country).some((t) => t.value === data.type))
        return bad("Unsupported jurisdiction");
      data.country = country;
    }
    if (op === "addObligation") {
      data.kind = "manual";
      data.status = "open";
    }
    if (op === "setObligationStatus")
      data.completedAt =
        data.status === "done" ? new Date().toISOString() : null;
    if (op === "addOfficer" && data.appointingDirectorId) {
      const d = get(data.appointingDirectorId, "officers");
      if (
        d?.role !== "director" ||
        d.appointedAt > data.appointedAt ||
        (d.resignedAt && d.resignedAt < data.appointedAt)
      )
        return bad("Select a serving director");
    }
    if (
      op === "ceaseOfficer" &&
      (prior.resignedAt || data.resignedAt < prior.appointedAt)
    )
      return bad("Check the existing appointment dates");
    if (op === "updateOfficerEvidence") {
      if (
        data.directorIdConfirmed &&
        !["director", "alternate_director"].includes(prior.role)
      )
        return bad("Director record required");
      if (
        prior.role !== "alternate_director" &&
        (data.proposedEndAt || data.appointmentTerms)
      )
        return bad("Alternate director required");
      if (data.proposedEndAt && data.proposedEndAt < prior.appointedAt)
        return bad("Check proposed end date");
    }
    const row = { id: crypto.randomUUID(), ...prior, ...data };
    db.exec(
      "INSERT INTO company_register VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,actor=excluded.actor,updated=excluded.updated",
      row.id,
      kind,
      JSON.stringify(row),
      actor,
      new Date().toISOString(),
    );
    return { id: row.id };
  });
}
