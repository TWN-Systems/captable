"use client";

import Link from "next/link";
import { useState, type ReactNode, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import type { FinancePlan, FinanceReply } from "@/lib/business-finance/types";
import { api } from "@/trpc/react";

const inputClass = "h-10 w-full rounded-md border bg-background px-3 text-sm";
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex flex-col gap-1 text-sm">{label}{children}</label>;
}
function Tile({ title, value, note }: { title: string; value: string; note: string }) {
  return <div className="rounded-lg border p-4"><p className="text-sm text-muted-foreground">{title}</p><p className="mt-2 text-2xl font-semibold">{value}</p><p className="mt-1 text-xs text-muted-foreground">{note}</p></div>;
}
// String presentation only. Never convert financial amounts to JS numbers.
const money = (currency: string, value: string) => `${currency === "AUD" ? "A$" : "US$"} ${value.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
function newPlan(currency: string): FinancePlan {
  const month = new Date().toISOString().slice(0, 7);
  return { label: "Base case", currency: ["AUD", "USD"].includes(currency) ? currency : "AUD", start_month: month, reference: "", opening_cash: "", valuation_method: "equity_estimate", equity_estimate: "", annual_revenue: "0", revenue_multiple: "0", debt: "0", target_raise: "0", committed_raise: "0", raise_fees: "0", close_month: "", months: [{ month, receipts: "0", payments: "0" }] };
}

export function FinanceWorkspace({ companyName, currency, publicId, title = "Business overview" }: { companyName: string; currency: string; publicId: string; title?: string }) {
  const overview = api.finance.overview.useQuery(undefined, { retry: false });
  const utils = api.useUtils();
  const previewMutation = api.finance.preview.useMutation();
  const saveMutation = api.finance.save.useMutation();
  const [draft, setDraft] = useState<FinancePlan | null>(null);
  const [baseRevision, setBaseRevision] = useState(0);
  const [preview, setPreview] = useState<FinanceReply | null>(null);
  const [error, setError] = useState("");
  const busy = previewMutation.isPending || saveMutation.isPending;
  const saved = overview.data?.data;
  const model = preview?.model ?? saved?.model;
  const shownPlan = preview ? draft : saved?.document?.plan;

  function edit() {
    setDraft(saved?.document?.plan ? structuredClone(saved.document.plan) : newPlan(currency));
    setBaseRevision(saved?.document?.revision ?? 0); setPreview(null); setError("");
  }
  function update(key: keyof Omit<FinancePlan, "months">, value: string) {
    setDraft(current => current ? { ...current, [key]: value } : current); setPreview(null);
  }
  async function submit(event: FormEvent, persist: boolean) {
    event.preventDefault(); if (!draft) return;
    setError("");
    try {
      const request = { plan: draft, expectedRevision: baseRevision };
      if (persist) {
        await saveMutation.mutateAsync(request);
        setDraft(null); setPreview(null); await utils.finance.overview.invalidate();
      } else setPreview(await previewMutation.mutateAsync(request));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Financial planning request failed"); }
  }
  function amountField(key: keyof Omit<FinancePlan, "months">, label: string) {
    return <Field label={label}><input className={inputClass} name={key} inputMode="decimal" value={draft?.[key] ?? ""} onChange={event => update(key, event.target.value)} required /></Field>;
  }

  return <div className="space-y-6">
    <header className="space-y-2"><h1 className="text-2xl font-semibold">{title}</h1><p className="text-muted-foreground">{companyName} · cash planning, valuation and funding</p>
      <p className="text-sm">Planning assumptions, not bank balances, accounts, a certified valuation or a funding commitment. No bank or accounting feed is connected.</p>
      <div className="flex flex-wrap gap-4 text-sm underline"><Link href={`/${publicId}/records`}>People & company records</Link><Link href={`/${publicId}/captable`}>Ownership & cap table</Link><Link href={`/${publicId}/fundraise/planning`}>Funding & valuation</Link></div>
    </header>
    {overview.error && <p role="alert" className="rounded border p-4">Financial plans are restricted to company administrators, or the planning engine is unavailable. {overview.error.message}</p>}
    {overview.isLoading && <p>Loading business plan…</p>}
    {overview.data && !overview.data.available && <p role="status" className="rounded border p-4">Financial planning is not configured on this deployment. No financial figures have been substituted.</p>}
    {error && <p role="alert" className="rounded border border-destructive p-3 text-destructive">{error}</p>}
    {overview.data?.available && <section className="space-y-3 rounded-lg border p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-medium">{saved?.document?.plan.label ?? "Start your business plan"}</h2><p className="text-sm text-muted-foreground">{saved?.document ? `Saved revision ${saved.document.revision} · ${saved.document.plan.start_month} · ${saved.document.plan.currency}` : "No saved assumptions yet. Add your opening cash, forecast and valuation basis."}</p></div><Button variant="outline" disabled={busy} onClick={edit}>{saved?.document ? "Edit assumptions / create revision" : "Create financial plan"}</Button></div>
      {saved?.document && <p className="text-sm">Source / assumptions: {saved.document.plan.reference}</p>}
    </section>}
    {draft && <form className="space-y-5 rounded-lg border p-5" onSubmit={event => submit(event, true)}>
      <h2 className="text-lg font-medium">Planning assumptions</h2>
      <p className="text-sm text-muted-foreground">Enter every amount in the selected currency, without currency symbols or thousands separators. Changing currency relabels the assumptions; it does not convert them.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Scenario name"><input className={inputClass} name="label" value={draft.label} onChange={event => update("label", event.target.value)} required /></Field>
        <Field label="Currency"><select className={inputClass} name="currency" value={draft.currency} onChange={event => update("currency", event.target.value)}><option>AUD</option><option>USD</option></select></Field>
        <Field label="Forecast start month"><input className={inputClass} type="month" name="start_month" value={draft.start_month} onChange={event => update("start_month", event.target.value)} required /></Field>
        {amountField("opening_cash", "Cash at the start of that month")}
        <Field label="Source / assumption notes (required)"><input className={inputClass} name="reference" value={draft.reference} onChange={event => update("reference", event.target.value)} required maxLength={2000} /></Field>
      </div>
      <fieldset className="space-y-3"><legend className="font-medium">Valuation</legend>
        <p className="text-sm text-muted-foreground">Use an evidenced equity estimate, or explore an enterprise-value revenue multiple bridged to equity using opening cash and debt. This is an assumption-based model, not a formal valuation.</p>
        <Field label="Valuation method"><select className={inputClass} name="valuation_method" value={draft.valuation_method} onChange={event => update("valuation_method", event.target.value)}><option value="equity_estimate">Pre-money equity estimate</option><option value="revenue_multiple">Annual revenue multiple → enterprise value → equity</option></select></Field>
        <div className="grid gap-3 md:grid-cols-3">{draft.valuation_method === "equity_estimate" ? amountField("equity_estimate", "Pre-money equity valuation") : <>{amountField("annual_revenue", "Annual revenue assumption")}{amountField("revenue_multiple", "Enterprise value / revenue multiple")}{amountField("debt", "Debt deducted from enterprise value")}</>}</div>
      </fieldset>
      <fieldset className="space-y-3" id="funding"><legend className="font-medium">Funding round</legend>
        <p className="text-sm text-muted-foreground">Primary priced-equity scenario only: no SAFEs, notes, option-pool top-up, secondary sales or preference waterfall. Indicated commitments are not received cash. Full target proceeds enter the with-funding scenario at month-end only.</p>
        <div className="grid gap-3 md:grid-cols-2">{amountField("target_raise", "Target new equity funding (0 for no round)")}{amountField("committed_raise", "Indicated commitments toward target")}{amountField("raise_fees", "Estimated raise fees")}
          <Field label="Assumed funding close month"><input className={inputClass} name="close_month" type="month" value={draft.close_month} onChange={event => update("close_month", event.target.value)} /></Field>
        </div>
      </fieldset>
      <fieldset className="space-y-3"><legend className="font-medium">Monthly cash forecast</legend>
        <p className="text-sm text-muted-foreground">Enter consecutive months beginning at the start month. Receipts/payments are cash movements, not accounting revenue/profit. Include tax, payroll, debt service and capital spending in your assumptions. Do not include the modelled raise in operating receipts. Month-end projection does not detect intra-month shortfalls.</p>
        {draft.months.map((row, index) => <div className="grid items-end gap-3 rounded border p-3 md:grid-cols-4" key={index}>
          <Field label="Month"><input className={inputClass} name={`month_${index}`} type="month" value={row.month} required onChange={event => { setDraft({ ...draft, months: draft.months.map((r, i) => i === index ? { ...r, month: event.target.value } : r) }); setPreview(null); }} /></Field>
          {(["receipts", "payments"] as const).map(key => <Field key={key} label={key === "receipts" ? "Cash receipts" : "Cash payments"}><input className={inputClass} name={`${key}_${index}`} inputMode="decimal" value={row[key]} required onChange={event => { setDraft({ ...draft, months: draft.months.map((r, i) => i === index ? { ...r, [key]: event.target.value } : r) }); setPreview(null); }} /></Field>)}
          <Button type="button" variant="ghost" disabled={draft.months.length === 1 || busy} onClick={() => { setDraft({ ...draft, months: draft.months.filter((_, i) => i !== index) }); setPreview(null); }}>Remove month</Button>
        </div>)}
        <Button type="button" variant="outline" disabled={draft.months.length >= 24 || busy} onClick={() => { setDraft({ ...draft, months: [...draft.months, { month: "", receipts: "0", payments: "0" }] }); setPreview(null); }}>Add forecast month</Button>
      </fieldset>
      <div className="flex flex-wrap gap-3"><Button type="button" variant="outline" disabled={busy} onClick={event => submit(event, false)}>Preview scenario</Button><Button type="submit" disabled={busy}>Save new revision</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => { setDraft(null); setPreview(null); setError(""); }}>Cancel</Button></div>
    </form>}
    {model && <>
      <section className="space-y-3"><h2 className="text-lg font-medium">{preview ? "Unsaved scenario preview" : "Saved financial plan"}</h2>
        <p className="text-sm text-muted-foreground">{shownPlan?.label} · {shownPlan?.currency} · month-end planning model, not actual financial performance</p>
        <div className="grid gap-3 md:grid-cols-3">
          <Tile title="Opening cash assumption" value={money(model.currency, model.opening_cash)} note="User-provided, not reconciled to a bank" />
          <Tile title="Pre-money equity valuation" value={money(model.currency, model.equity_value)} note={model.enterprise_value ? `Enterprise value ${money(model.currency, model.enterprise_value)}, plus cash, less debt` : "Equity estimate recorded with your assumptions"} />
          <Tile title="Cash shortfall — without raise" value={model.first_shortfall ?? "None in forecast"} note="First month with a negative closing cash projection" />
          <Tile title="Average monthly operating net" value={money(model.currency, model.average_monthly_operating_net)} note="Cash receipts less cash payments; rounded toward zero to the cent" />
          <Tile title="Lowest cash — without raise" value={money(model.currency, model.lowest_cash)} note="Minimum of opening and forecast closing cash" />
          <Tile title="Cash at forecast end — without raise" value={money(model.currency, model.closing_cash)} note="Forecast, not a live bank balance" />
        </div>
      </section>
      <section className="space-y-3 rounded-lg border p-5"><h2 className="text-lg font-medium">Funding scenario</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <Tile title="Post-money equity value" value={money(model.currency, model.post_money)} note="Pre-money equity value + target raise, before fees" />
          <Tile title="New investor ownership" value={`${model.new_investor_percent}%`} note={`Existing holders retain ${model.existing_holder_percent}% collectively; rounded to 0.01%`} />
          <Tile title="Funding still to secure" value={money(model.currency, model.funding_gap)} note="Target less indicated commitments; none treated as received" />
          <Tile title="Net target proceeds" value={money(model.currency, model.net_proceeds)} note="Target less fees, assumed at close month-end" />
          <Tile title="Cash shortfall — with full raise" value={model.first_shortfall_with_raise ?? "None in forecast"} note="Conditional on receiving the full target on the assumed date" />
        </div>
      </section>
      <section className="space-y-3"><h2 className="text-lg font-medium">Cashflow forecast</h2>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{["Month", "Receipts", "Payments", "Operating net", "Closing cash (no raise)", "Net financing", "Closing cash (with raise)"].map(label => <th className="whitespace-nowrap border-b p-3" key={label}>{label}</th>)}</tr></thead><tbody>{model.projections.map(row => <tr key={row.month}><td className="whitespace-nowrap p-3">{row.month}</td>{([row.receipts, row.payments, row.operating_net, row.closing_cash, row.financing, row.closing_cash_with_raise]).map((value, index) => <td key={index} className="whitespace-nowrap border-b p-3">{money(model.currency, value)}</td>)}</tr>)}</tbody></table></div>
      </section>
    </>}
    {saved && saved.history.length > 0 && <section className="space-y-3"><h2 className="text-lg font-medium">Assumption & valuation history</h2><p className="text-sm text-muted-foreground">Last 20 saved revisions. Saving preserves earlier assumptions; these are planning records, not statutory accounting records.</p>{saved.history.map(row => <div key={row.revision} className="rounded border p-3 text-sm"><strong>Revision {row.revision} · {row.label}</strong> · Equity {money(row.currency, row.equity_value)}<p className="text-muted-foreground">{row.reference}</p></div>)}</section>}
  </div>;
}
