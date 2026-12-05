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
  return { label: "Base case", currency: ["AUD", "USD"].includes(currency) ? currency : "AUD", tax_basis: "not_recorded", start_month: month, reference: "", opening_cash: "", valuation_method: "equity_estimate", equity_estimate: "", annual_revenue: "0", revenue_multiple: "0", debt: "0", target_raise: "0", committed_raise: "0", raise_fees: "0", close_month: "", months: [{ month, receipts: "0", payments: "0", other_funding: "0" }] };
}

export function FinanceWorkspace({ companyName, currency, publicId, title = "Business overview" }: { companyName: string; currency: string; publicId: string; title?: string }) {
  const [scenarioId, setScenarioId] = useState("base");
  const [draftOrigin, setDraftOrigin] = useState<string | null>(null);
  const overview = api.finance.overview.useQuery({ scenarioId }, { retry: false });
  const catalog = api.finance.scenarios.useQuery(undefined, { retry: false, enabled: Boolean(overview.data?.available) });
  const scenarios = catalog.data?.data?.scenarios ?? [];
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
    setBaseRevision(saved?.document?.revision ?? 0); setDraftOrigin(null); setPreview(null); setError("");
  }
  function newScenario() {
    if (draft && !window.confirm("Discard unsaved changes and start another scenario?")) return;
    setDraftOrigin(draftOrigin ?? scenarioId);
    setScenarioId(`scenario-${crypto.randomUUID()}`);
    const plan = saved?.document?.plan ? structuredClone(saved.document.plan) : newPlan(currency);
    setDraft({ ...plan, label: saved?.document ? `${plan.label} — alternative` : "New scenario" });
    setBaseRevision(0); setPreview(null); setError("");
  }
  function cancelDraft() {
    if (draftOrigin) setScenarioId(draftOrigin);
    setDraftOrigin(null); setDraft(null); setPreview(null); setError("");
  }
  function update(key: keyof Omit<FinancePlan, "months">, value: string) {
    setDraft(current => current ? { ...current, [key]: value } : current); setPreview(null);
  }
  async function submit(event: FormEvent, persist: boolean) {
    event.preventDefault(); if (!draft) return;
    setError("");
    try {
      const request = { plan: draft, expectedRevision: baseRevision, scenarioId };
      if (persist) {
        await saveMutation.mutateAsync(request);
        setDraft(null); setDraftOrigin(null); setPreview(null);
        await Promise.all([utils.finance.overview.invalidate(), utils.finance.scenarios.invalidate()]);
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
    <details className="rounded-lg border p-4 text-sm"><summary className="cursor-pointer font-medium">Planning guidance and limits</summary><p className="mt-2">Cashflow is not profit. Record timing, seasonality, tax and employee costs; test less favourable assumptions as separate scenarios. No single valuation method fits every business, and this app does not supply a market multiple or certified valuation. Equity is only one funding option.</p><div className="mt-2 flex flex-wrap gap-3 underline"><a href="https://business.gov.au/finance/cash-flow/set-up-a-cash-flow-statement" target="_blank" rel="noreferrer">Cashflow statement guidance</a><a href="https://business.gov.au/guide/guide-to-managing-cash-flow" target="_blank" rel="noreferrer">Manage cashflow</a><a href="https://business.gov.au/finance/funding/value-your-business" target="_blank" rel="noreferrer">Business valuation methods</a><a href="https://business.gov.au/finance/funding/choose-your-funding" target="_blank" rel="noreferrer">Funding options</a></div></details>
    {overview.error && <p role="alert" className="rounded border p-4">Financial plans are restricted to company administrators, or the planning engine is unavailable. {overview.error.message}</p>}
    {overview.isLoading && <p>Loading business plan…</p>}
    {overview.data && !overview.data.available && <p role="status" className="rounded border p-4">Financial planning is not configured on this deployment. No financial figures have been substituted.</p>}
    {catalog.error && <p role="alert" className="rounded border p-3">Scenario catalog could not be loaded: {catalog.error.message}</p>}
    {overview.data?.available && <section className="space-y-3 rounded-lg border p-5">
      <div className="flex flex-wrap items-end gap-3"><div className="min-w-64 flex-1"><Field label="Saved planning scenario"><select className={inputClass} name="scenario" value={scenarioId} disabled={busy || catalog.isFetching} onChange={event => {
        if (draft && !window.confirm("Discard unsaved scenario changes?")) return;
        setScenarioId(event.target.value); setDraftOrigin(null); setDraft(null); setPreview(null); setError("");
      }}>
        {!scenarios.some(row => row.id === "base") && <option value="base">{catalog.isFetching ? "Loading scenarios…" : "Base plan (not saved)"}</option>}
        {scenarios.map(row => <option value={row.id} key={row.id}>{row.label} · {row.currency} · revision {row.revision}</option>)}
        {scenarioId !== "base" && !scenarios.some(row => row.id === scenarioId) && <option value={scenarioId}>New scenario (unsaved)</option>}
      </select></Field></div><Button type="button" variant="outline" onClick={newScenario} disabled={busy || overview.isFetching || scenarios.length >= 32}>{saved?.document ? "Duplicate as new scenario" : "New separate scenario"}</Button></div>
      <p className="text-sm text-muted-foreground">Keep base, downside and upside assumptions independently. Duplication copies assumptions, not actual transactions. Each scenario has its own revision history; up to 32 saved scenarios.</p>
      {scenarios.length > 1 && <>
        <h2 className="text-lg font-medium">Scenario comparison</h2>
        <p role="status" className="text-sm">{catalog.data?.data?.comparison_compatible ? "Currency, forecast periods and recorded tax basis match. Compare your assumptions, not a guaranteed outcome." : "Currencies, forecast periods or tax bases differ or are unconfirmed: these figures are not directly comparable. No currency conversion or combined total has been calculated."}</p>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{["Scenario / period", "Equity estimate", "End cash: no equity raise", "End cash: full equity raise", "First shortfall: no equity / full equity", "New investors"].map(label => <th className="whitespace-nowrap border-b p-3" key={label}>{label}</th>)}</tr></thead><tbody>{scenarios.map(row => <tr key={row.id}><td className="border-b p-3"><strong>{row.label}</strong><p className="whitespace-nowrap text-xs">{row.currency} · {row.start_month} → {row.end_month}</p><p className="text-xs">Tax basis: {row.tax_basis.replaceAll("_", " ")}</p></td>{[row.equity_value, row.closing_cash, row.closing_cash_with_raise].map((value, i) => <td key={i} className="whitespace-nowrap border-b p-3">{money(row.currency, value)}</td>)}<td className="whitespace-nowrap border-b p-3">{row.first_shortfall ?? "None in horizon"} / {row.first_shortfall_with_raise ?? "None in horizon"}</td><td className="border-b p-3">{row.new_investor_percent}%</td></tr>)}</tbody></table></div>
      </>}
    </section>}
    {error && <p role="alert" className="rounded border border-destructive p-3 text-destructive">{error}</p>}
    {overview.data?.available && <section className="space-y-3 rounded-lg border p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-medium">{saved?.document?.plan.label ?? "Start your business plan"}</h2><p className="text-sm text-muted-foreground">{saved?.document ? `Saved revision ${saved.document.revision} · ${saved.document.plan.start_month} · ${saved.document.plan.currency}` : "No saved assumptions yet. Add your opening cash, forecast and valuation basis."}</p></div><Button variant="outline" disabled={busy || Boolean(draft)} onClick={edit}>{saved?.document ? "Edit assumptions / create revision" : "Create financial plan"}</Button></div>
      {saved?.document && <><p className="text-sm">Source / assumptions: {saved.document.plan.reference}</p><p className="text-sm">Tax basis: {saved.document.plan.tax_basis.replaceAll("_", " ")}{saved.document.plan.tax_basis === "not_recorded" ? " — review before relying on the cash projection" : ""}</p></>}
    </section>}
    {draft && <form className="space-y-5 rounded-lg border p-5" onSubmit={event => submit(event, true)}>
      <h2 className="text-lg font-medium">Planning assumptions</h2>
      <p className="text-sm text-muted-foreground">Enter every amount in the selected currency, without currency symbols or thousands separators. Changing currency relabels the assumptions; it does not convert them.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Scenario name"><input className={inputClass} name="label" value={draft.label} onChange={event => update("label", event.target.value)} required /></Field>
        <Field label="Currency"><select className={inputClass} name="currency" value={draft.currency} onChange={event => update("currency", event.target.value)}><option>AUD</option><option>USD</option></select></Field>
        <Field label="Tax basis of cash assumptions"><select className={inputClass} name="tax_basis" value={draft.tax_basis} onChange={event => update("tax_basis", event.target.value)}><option value="not_recorded">Not recorded — review required</option><option value="inclusive">Tax-inclusive cash amounts (AU: GST included)</option><option value="exclusive">Tax-exclusive amounts; tax cashflows entered separately</option><option value="not_applicable">Tax not applicable (confirm with adviser)</option></select></Field>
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
        <p className="text-sm text-muted-foreground">Enter consecutive months beginning at the start month. Receipts/payments are cash movements, not accounting revenue/profit. Include tax, payroll, debt service and capital spending in your assumptions. Other planned funding records loan, grant or non-share-issuing contribution inflows separately from customer receipts; enter repayments, interest and tax remittances in cash payments yourself. There is no loan schedule, grant eligibility decision or automatic tax calculation. Do not double-count the modelled equity raise in receipts or other funding. Month-end projection does not detect intra-month shortfalls.</p>
        {draft.months.map((row, index) => <div className="grid items-end gap-3 rounded border p-3 md:grid-cols-5" key={index}>
          <Field label="Month"><input className={inputClass} name={`month_${index}`} type="month" value={row.month} required onChange={event => { setDraft({ ...draft, months: draft.months.map((r, i) => i === index ? { ...r, month: event.target.value } : r) }); setPreview(null); }} /></Field>
          {(["receipts", "payments", "other_funding"] as const).map(key => <Field key={key} label={key === "receipts" ? "Cash receipts (not new funding)" : key === "payments" ? "Cash payments" : "Other planned funding inflow"}><input className={inputClass} name={`${key}_${index}`} inputMode="decimal" value={row[key]} required onChange={event => { setDraft({ ...draft, months: draft.months.map((r, i) => i === index ? { ...r, [key]: event.target.value } : r) }); setPreview(null); }} /></Field>)}
          <Button type="button" variant="ghost" disabled={draft.months.length === 1 || busy} onClick={() => { setDraft({ ...draft, months: draft.months.filter((_, i) => i !== index) }); setPreview(null); }}>Remove month</Button>
        </div>)}
        <Button type="button" variant="outline" disabled={draft.months.length >= 24 || busy} onClick={() => { setDraft({ ...draft, months: [...draft.months, { month: "", receipts: "0", payments: "0", other_funding: "0" }] }); setPreview(null); }}>Add forecast month</Button>
      </fieldset>
      <div className="flex flex-wrap gap-3"><Button type="button" variant="outline" disabled={busy} onClick={event => submit(event, false)}>Preview scenario</Button><Button type="submit" disabled={busy}>Save new revision</Button><Button type="button" variant="ghost" disabled={busy} onClick={cancelDraft}>Cancel</Button></div>
    </form>}
    {model && <>
      <section className="space-y-3"><h2 className="text-lg font-medium">{preview ? "Unsaved scenario preview" : "Saved financial plan"}</h2>
        <p className="text-sm text-muted-foreground">{shownPlan?.label} · {shownPlan?.currency} · month-end planning model, not actual financial performance</p>
        <div className="grid gap-3 md:grid-cols-3">
          <Tile title="Opening cash assumption" value={money(model.currency, model.opening_cash)} note="User-provided, not reconciled to a bank" />
          <Tile title="Pre-money equity valuation" value={money(model.currency, model.equity_value)} note={model.enterprise_value ? `Enterprise value ${money(model.currency, model.enterprise_value)}, plus cash, less debt` : "Equity estimate recorded with your assumptions"} />
          <Tile title="Cash shortfall — without equity raise" value={model.first_shortfall ?? "None in forecast"} note="First month with a negative closing cash projection" />
          <Tile title="Average net cash before new financing" value={money(model.currency, model.average_monthly_operating_net)} note="Receipts less payments, excluding new funding. Not profit or certified operating cashflow; rounded toward zero to the cent." />
          <Tile title="Lowest cash — without equity raise" value={money(model.currency, model.lowest_cash)} note="Minimum of opening and forecast closing cash" />
          <Tile title="Cash at forecast end — without equity raise" value={money(model.currency, model.closing_cash)} note="Forecast, not a live bank balance" />
        </div>
      </section>
      <section className="space-y-3 rounded-lg border p-5"><h2 className="text-lg font-medium">Funding scenario</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <Tile title="Post-money equity value" value={money(model.currency, model.post_money)} note="Pre-money equity value + target raise, before fees" />
          <Tile title="New investor ownership" value={`${model.new_investor_percent}%`} note={`Existing holders retain ${model.existing_holder_percent}% collectively; rounded to 0.01%`} />
          <Tile title="Funding still to secure" value={money(model.currency, model.funding_gap)} note="Target less indicated commitments; none treated as received" />
          <Tile title="Net target proceeds" value={money(model.currency, model.net_proceeds)} note="Target less fees, assumed at close month-end" />
          <Tile title="Cash shortfall — with full equity raise" value={model.first_shortfall_with_raise ?? "None in forecast"} note="Conditional on receiving the full target on the assumed date" />
        </div>
      </section>
      <section className="space-y-3"><h2 className="text-lg font-medium">Cashflow forecast</h2>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{["Month", "Receipts", "Payments", "Net before financing", "Other funding", "Closing cash (no equity raise)", "Net equity proceeds", "Closing cash (with equity raise)"].map(label => <th className="whitespace-nowrap border-b p-3" key={label}>{label}</th>)}</tr></thead><tbody>{model.projections.map(row => <tr key={row.month}><td className="whitespace-nowrap p-3">{row.month}</td>{([row.receipts, row.payments, row.operating_net, row.other_funding, row.closing_cash, row.financing, row.closing_cash_with_raise]).map((value, index) => <td key={index} className="whitespace-nowrap border-b p-3">{money(model.currency, value)}</td>)}</tr>)}</tbody></table></div>
      </section>
    </>}
    {saved && saved.history.length > 0 && <section className="space-y-3"><h2 className="text-lg font-medium">Assumption & valuation history</h2><p className="text-sm text-muted-foreground">Last 20 saved revisions. Saving preserves earlier assumptions; these are planning records, not statutory accounting records.</p>{saved.history.map(row => <div key={row.revision} className="rounded border p-3 text-sm"><strong>Revision {row.revision} · {row.label}</strong> · Equity {money(row.currency, row.equity_value)}<p className="text-muted-foreground">{row.reference}</p></div>)}</section>}
  </div>;
}
