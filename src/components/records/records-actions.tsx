"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/trpc/react";
import { IDENTIFIER_STATUSES, OFFICER_ROLES, ASIC_OFFICES, DIRECTOR_DESIGNATIONS, ROLE_LABELS, appointmentState } from "@/lib/business-records/rules";

const date = (value: Date | string | null) => value ? new Date(value).toISOString().slice(0, 10) : "—";
const fieldClass = "h-10 rounded-md border bg-background px-3 text-sm";
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex flex-col gap-1 text-sm">{label}{children}</label>;
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-4 rounded-lg border p-5"><h2 className="text-lg font-medium">{title}</h2>{children}</section>;
}
const value = (form: HTMLFormElement, key: string) => String(new FormData(form).get(key) ?? "").trim();

export function RecordsPanel() {
  const overview = api.records.overview.useQuery(undefined, { retry: false });
  const utils = api.useUtils();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const addOfficer = api.records.addOfficer.useMutation();
  const addIdentifier = api.records.addIdentifier.useMutation();
  const addObligation = api.records.addObligation.useMutation();
  const setStatus = api.records.setObligationStatus.useMutation();
  const ceaseOfficer = api.records.ceaseOfficer.useMutation();
  const updateEvidence = api.records.updateOfficerEvidence.useMutation();
  const [evidenceId, setEvidenceId] = useState<string | null>(null);
  const [ceasingId, setCeasingId] = useState<string | null>(null);
  const [officerRole, setOfficerRole] = useState<string>("director");
  const [formKind, setFormKind] = useState<"officer" | "identifier" | "obligation" | null>(null);

  async function change(action: () => Promise<unknown>, form?: HTMLFormElement) {
    setError(""); setBusy(true);
    try {
      await action();
      form?.reset(); setFormKind(null); setCeasingId(null); setEvidenceId(null);
      await utils.records.overview.invalidate();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the record"); }
    finally { setBusy(false); }
  }

  async function download(key: "officers" | "identifiers") {
    setError(""); setBusy(true);
    try {
      const result = await utils.records.register.fetch({ key });
      const url = URL.createObjectURL(new Blob([result.csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url; link.download = result.filename;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Export failed"); }
    finally { setBusy(false); }
  }

  const data = overview.data;
  if (overview.error) return <p role="alert">Company records are restricted to company administrators. {overview.error.message}</p>;
  if (!data) return <p>Loading company records…</p>;

  function submit(event: FormEvent<HTMLFormElement>, kind: "officer" | "identifier" | "obligation") {
    event.preventDefault();
    const form = event.currentTarget;
    if (kind === "officer") void change(() => addOfficer.mutateAsync({
      name: value(form, "name"), role: value(form, "role") as typeof OFFICER_ROLES[number],
      appointedAt: value(form, "appointedAt"), residenceCountry: value(form, "residenceCountry").toUpperCase() || undefined,
      email: value(form, "email") || undefined, addressForService: value(form, "addressForService") || undefined,
      designation: (value(form, "designation") || undefined) as typeof DIRECTOR_DESIGNATIONS[number] | undefined,
      consentStatus: value(form, "consentStatus") as "not_recorded" | "pending" | "on_file",
      consentReference: value(form, "consentReference") || undefined,
      directorIdConfirmed: new FormData(form).get("directorIdConfirmed") === "on",
      appointingDirectorId: value(form, "appointingDirectorId") || undefined,
      proposedEndAt: value(form, "proposedEndAt") || undefined,
      appointmentTerms: value(form, "appointmentTerms") || undefined,
    }), form);
    else if (kind === "identifier") void change(() => addIdentifier.mutateAsync({
      type: value(form, "type") as "abn", value: value(form, "value"),
      status: value(form, "status") as typeof IDENTIFIER_STATUSES[number],
    }), form);
    else void change(() => addObligation.mutateAsync({
      title: value(form, "title"), authority: value(form, "authority"), dueAt: value(form, "dueAt"),
      reference: value(form, "reference"), notes: value(form, "notes"),
    }), form);
  }

  return <div className="space-y-6">
    <header><h1 className="text-2xl font-semibold">Company records</h1>
      <p className="text-muted-foreground">{data.company.name} · {data.company.incorporationCountry} · {data.company.incorporationType}</p>
      <p className="mt-2 text-sm">Who runs your business, its registrations, and the dates you need to act on.</p>
    </header>
    {error && <p role="alert" className="rounded border border-destructive p-3 text-sm text-destructive">{error}</p>}
    <Section title="Upcoming work">
      <p className="text-sm text-muted-foreground">Add deadlines from a notice or your adviser. These reminders do not lodge anything or determine which laws apply to your business.</p>
      <Button variant="outline" disabled={busy} onClick={() => setFormKind(formKind === "obligation" ? null : "obligation")}>Add a confirmed deadline</Button>
      {formKind === "obligation" && <form onSubmit={event => submit(event, "obligation")} className="grid gap-3 md:grid-cols-2">
        <Field label="What needs doing"><input className={fieldClass} name="title" required maxLength={200} /></Field>
        <Field label="Authority / organisation"><input className={fieldClass} name="authority" maxLength={200} /></Field>
        <Field label="Confirmed due date"><input className={fieldClass} type="date" name="dueAt" required /></Field>
        <Field label="Notice or adviser confirming this date"><input className={fieldClass} name="reference" required maxLength={2000} /></Field>
        <Field label="Notes"><input className={fieldClass} name="notes" maxLength={2000} /></Field>
        <Button type="submit" disabled={busy}>Save deadline</Button>
      </form>}
      {!data.obligations.length && <p className="text-sm text-muted-foreground">No confirmed deadlines yet.</p>}
      {data.obligations.map(item => <article key={item.id} className="space-y-2 rounded border p-3">
        <h3 className="font-medium">{item.title}</h3>
        <p className="text-sm">{item.authority || "Internal"} · Due {date(item.dueAt)} · <strong>{item.status.replaceAll("_", " ")}</strong></p>
        <p className="text-sm text-muted-foreground">Confirmed by: {item.reference}</p>
        {item.notes && <p className="text-sm">{item.notes}</p>}
        {item.completedAt && <p className="text-sm">Completed {date(item.completedAt)}</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => change(() => setStatus.mutateAsync({ id: item.id, status: item.status === "done" ? "open" : "done" }))}>{item.status === "done" ? "Reopen" : "Mark done"}</Button>
          {item.status === "open" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => change(() => setStatus.mutateAsync({ id: item.id, status: "not_applicable" }))}>Not applicable</Button>}
          {item.status === "not_applicable" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => change(() => setStatus.mutateAsync({ id: item.id, status: "open" }))}>Reopen</Button>}
        </div>
      </article>)}
      <details><summary className="cursor-pointer text-sm font-medium">What might your business need to track?</summary>
        <div className="mt-3 space-y-3">{data.guidance.map(item => <div key={item.title}><a className="text-sm underline" href={item.url} target="_blank" rel="noreferrer">{item.title}</a><p className="text-sm text-muted-foreground">{item.note}</p></div>)}</div>
      </details>
    </Section>
    <Section title="Business registrations">
      <p className="text-sm text-muted-foreground">Internal records, not registry verification. Do not enter personal TFNs, SSNs or other personal tax identifiers.</p>
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => setFormKind(formKind === "identifier" ? null : "identifier")}>Add business registration</Button><Button variant="ghost" disabled={busy} onClick={() => download("identifiers")}>Export registrations CSV</Button></div>
      {formKind === "identifier" && <form onSubmit={event => submit(event, "identifier")} className="grid gap-3 md:grid-cols-2">
        <Field label="Registration type"><select className={fieldClass} name="type">{data.identifierTypes.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}</select></Field>
        <Field label="Number or registration detail"><input className={fieldClass} name="value" required maxLength={200} /></Field>
        <Field label="Recorded status (unverified)"><select className={fieldClass} name="status" defaultValue="unknown">{IDENTIFIER_STATUSES.map(status => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></Field>
        <Button type="submit" disabled={busy}>Save registration</Button>
      </form>}
      {!data.identifiers.length && <p className="text-sm text-muted-foreground">No registrations recorded yet.</p>}
      {data.identifiers.map(item => <div key={item.id} className="rounded border p-3 text-sm"><strong>{item.type.toUpperCase()}</strong> · {item.value} · {item.status?.replaceAll("_", " ")} (unverified) · {item.country}</div>)}
    </Section>
    <Section title={data.company.incorporationCountry === "AU" ? "Directors and company secretaries" : "Directors and officers"}>
      <p className="text-sm text-muted-foreground">Record each office separately when a person is both director and secretary. Chair and managing director are governance designations; agents, auditors and public officers are separate roles, not ASIC company offices. Exports are working records, not a filing.</p>
      {data.officeholderGuidance && <details className="rounded border p-3 text-sm"><summary className="cursor-pointer font-medium">ASIC offices, residency, consent and director ID</summary><p className="mt-2">{data.officeholderGuidance.note}</p><p className="mt-2">{data.officeholderGuidance.alternateNote}</p><a href={data.officeholderGuidance.url} className="underline" target="_blank" rel="noreferrer">ASIC officeholder guidance</a> · <a href={data.officeholderGuidance.alternateUrl} className="underline" target="_blank" rel="noreferrer">Alternate director guidance</a></details>}
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => setFormKind(formKind === "officer" ? null : "officer")}>Add officer</Button><Button variant="ghost" disabled={busy} onClick={() => download("officers")}>Export officers CSV</Button></div>
      {formKind === "officer" && <form onSubmit={event => submit(event, "officer")} className="grid gap-3 md:grid-cols-2">
        <Field label="Full name"><input className={fieldClass} name="name" required maxLength={200} /></Field>
        <Field label="Office / business role"><select className={fieldClass} name="role" value={officerRole} onChange={event => setOfficerRole(event.target.value)}><optgroup label={data.company.incorporationCountry === "AU" ? "ASIC company offices" : "Company offices"}>{ASIC_OFFICES.map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}</optgroup><optgroup label="Other business / external roles">{OFFICER_ROLES.filter(role => !(ASIC_OFFICES as readonly string[]).includes(role)).map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}</optgroup></select></Field>
        {["director", "alternate_director"].includes(officerRole) && <><Field label="Governance designation (optional)"><select className={fieldClass} name="designation">{DIRECTOR_DESIGNATIONS.map(item => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></Field>{data.company.incorporationCountry === "AU" && <Field label="Director ID requirement checked (do not enter the ID)"><input type="checkbox" name="directorIdConfirmed" /></Field>}</>}
        {officerRole === "alternate_director" && <>
          <Field label="Appointing director"><select className={fieldClass} name="appointingDirectorId" required><option value="">Choose the director at the appointment date</option>{data.officers.filter(row => row.role === "director").map(row => <option key={row.id} value={row.id}>{row.name}{row.resignedAt ? ` · cessation ${date(row.resignedAt)}` : ""}</option>)}</select></Field>
          <Field label="Proposed end date (if written into appointment)"><input className={fieldClass} type="date" name="proposedEndAt" /></Field>
          <Field label="Written appointment terms / powers"><input className={fieldClass} name="appointmentTerms" maxLength={2000} /></Field>
          <p className="text-sm text-muted-foreground">Keep the signed written appointment and required identity details securely. Reference it here; do not enter director IDs or dates of birth. A proposed end date is not a recorded cessation or proof of notice to ASIC.</p>
        </>}
        <Field label="Signed appointment / consent evidence"><select className={fieldClass} name="consentStatus" defaultValue="not_recorded"><option value="not_recorded">Not recorded</option><option value="pending">Pending</option><option value="on_file">Signed evidence on file</option></select></Field>
        <Field label="Evidence reference (required when on file)"><input className={fieldClass} name="consentReference" maxLength={2000} /></Field>
        <Field label="Appointment date"><input className={fieldClass} type="date" name="appointedAt" required /></Field>
        <Field label="Residence country (two-letter code)"><input className={fieldClass} name="residenceCountry" maxLength={2} placeholder="AU" /></Field>
        <Field label="Address for service"><input className={fieldClass} name="addressForService" maxLength={2000} /></Field>
        <Field label="Email"><input className={fieldClass} type="email" name="email" maxLength={254} /></Field>
        <Button type="submit" disabled={busy}>Save officer</Button>
      </form>}
      {!data.officers.length && <p className="text-sm text-muted-foreground">No officers recorded yet.</p>}
      {data.officers.map(item => <article key={item.id} className="space-y-2 rounded border p-3 text-sm">
        <p><strong>{item.name}</strong> · {ROLE_LABELS[item.role] ?? item.role}{item.designation && item.designation !== "none" ? ` · ${item.designation.replaceAll("_", " ")}` : ""} · Appointed {date(item.appointedAt)}{item.resignedAt ? ` · Cessation date ${date(item.resignedAt)}` : ""} · {appointmentState(item.appointedAt ? date(item.appointedAt) : null, item.resignedAt ? date(item.resignedAt) : null, data.asOfDate)}</p>
        <p>{[item.residenceCountry, item.email, item.addressForService].filter(Boolean).join(" · ")}</p>
        <p>Consent / appointment evidence: {item.consentStatus.replaceAll("_", " ")}{item.consentReference ? ` · ${item.consentReference}` : ""}</p>
        {data.company.incorporationCountry === "AU" && ["director", "alternate_director"].includes(item.role) && <p>Director ID requirement: {item.directorIdConfirmed ? "recorded as checked (not verified)" : "not confirmed"}</p>}
        {item.appointingDirectorId && <><p>Appointing director: {data.officers.find(row => row.id === item.appointingDirectorId)?.name ?? "See appointment reference"}</p>
          {data.officers.find(row => row.id === item.appointingDirectorId)?.resignedAt && !item.resignedAt && <p className="rounded border p-2">The appointing director has a cessation recorded. This alternate has not been automatically ceased. Review the written appointment and ASIC guidance; record any separate cessation explicitly.</p>}
          <p>Proposed end: {date(item.proposedEndAt)} · Terms/powers: {item.appointmentTerms || "not recorded"}</p></>}
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEvidenceId(evidenceId === item.id ? null : item.id)}>Update appointment evidence</Button>
        {evidenceId === item.id && <form className="grid gap-3 md:grid-cols-2" onSubmit={event => { event.preventDefault(); const form = event.currentTarget; void change(() => updateEvidence.mutateAsync({ id: item.id, consentStatus: value(form, "consentStatus") as "not_recorded" | "pending" | "on_file", consentReference: value(form, "consentReference") || undefined, directorIdConfirmed: new FormData(form).get("directorIdConfirmed") === "on", proposedEndAt: item.role === "alternate_director" ? value(form, "proposedEndAt") || null : undefined, appointmentTerms: item.role === "alternate_director" ? value(form, "appointmentTerms") : undefined })); }}>
          <Field label="Signed appointment / consent evidence"><select className={fieldClass} name="consentStatus" defaultValue={item.consentStatus}><option value="not_recorded">Not recorded</option><option value="pending">Pending</option><option value="on_file">Signed evidence on file</option></select></Field>
          <Field label="Evidence reference"><input className={fieldClass} name="consentReference" defaultValue={item.consentReference ?? ""} maxLength={2000} /></Field>
          {data.company.incorporationCountry === "AU" && ["director", "alternate_director"].includes(item.role) && <Field label="Director ID requirement checked (do not enter ID)"><input type="checkbox" name="directorIdConfirmed" defaultChecked={item.directorIdConfirmed} /></Field>}
          {item.role === "alternate_director" && <><Field label="Proposed end date"><input className={fieldClass} type="date" name="proposedEndAt" defaultValue={item.proposedEndAt ? date(item.proposedEndAt) : ""} /></Field><Field label="Written appointment terms / powers"><input className={fieldClass} name="appointmentTerms" defaultValue={item.appointmentTerms ?? ""} maxLength={2000} /></Field></>}
          <Button type="submit" disabled={busy}>Save evidence update</Button>
        </form>}
        {!item.resignedAt && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setCeasingId(ceasingId === item.id ? null : item.id)}>Record cessation</Button>}
        {ceasingId === item.id && <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); const form = event.currentTarget; void change(() => ceaseOfficer.mutateAsync({ id: item.id, resignedAt: value(form, "resignedAt") })); }}>
          <Field label="Cessation date"><input className={fieldClass} name="resignedAt" type="date" required min={date(item.appointedAt)} /></Field><Button type="submit" disabled={busy}>Save cessation</Button>
        </form>}
      </article>)}
    </Section>
    <Section title="Stock, equipment and assets">
      <p className="text-sm">inventoryfold is the intended source for stock, equipment, parts and movements. Company records should link to those records, not duplicate quantities or invent asset valuations.</p>
      <p className="text-sm text-muted-foreground">Not connected. No inventory figures are shown here. Company-to-inventory identity mapping, permissions and a running inventoryfold service are still required.</p>
    </Section>
  </div>;
}
