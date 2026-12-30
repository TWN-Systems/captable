import { useQuery } from "@tanstack/react-query";
import { request } from "./bridge.jsx";

const steps = [
  { kind: "equity-plans", href: "equity-plans", title: "Prepare your equity plan", description: "Record the pool, terms and vesting arrangements." },
  { kind: "share-classes", href: "share-classes", title: "Define the underlying shares", description: "Review the rights and classes behind the plan." },
  { kind: "stakeholders", href: "stakeholders", title: "Identify participants", description: "Keep the people receiving equity in your stakeholder register." },
  { kind: "options", href: "securities/options", title: "Prepare option grants", description: "Record proposed grants and their exercise and vesting terms." },
  { kind: "shares", href: "securities/shares", title: "Prepare share records", description: "Review proposed direct equity interests and supporting records." },
  { kind: "data-rooms", href: "documents/data-rooms", title: "Gather approvals and documents", description: "Collect plan rules, valuation evidence and board approvals." },
  { kind: "transactions", href: "securities/transactions", title: "Reconcile transactions", description: "Track exercises, transfers and other recorded events." },
];

const planningKinds=new Set(["equity-plans","share-classes","stakeholders","options","shares"]);
const companyPrefix=()=>location.pathname.match(/^\/company\/[0-9a-f-]{36}(?:\/|$)/)?.[0]?.replace(/\/$/,"")||"/company";
function stepHref(step,canPlan){
  const suffix=planningKinds.has(step.kind)&&(canPlan||step.kind==="options")
    ? "?view="+(canPlan?"planning":"register")+"&context=au-esop" : "";
  return companyPrefix()+"/"+step.href+suffix;
}
const recordKeys={"equity-plans":"plans","share-classes":"classes",stakeholders:"stakeholders",options:"grants",shares:"lots",transactions:"events"};
function Step({ step, ledger, canPlan }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ["workspace", step.kind],
    queryFn: () => request("workspace/" + step.kind),
    retry: false,enabled:step.kind==="data-rooms",
  });
  const status=step.kind==="data-rooms"?{data,isPending,isError}:ledger;
  const records=step.kind==="data-rooms"?status.data?.records:status.data?.[recordKeys[step.kind]];
  const count=Array.isArray(records)?records.length:null;
  return (
    <a className="flex items-start justify-between gap-4 rounded-lg border p-4 transition-colors hover:bg-muted/50 focus-visible:outline focus-visible:outline-2" href={stepHref(step,canPlan)}>
      <div className="min-w-0">
        <h2 className="font-medium">{!canPlan&&planningKinds.has(step.kind)?"Review recorded "+(step.kind==="options"?"option grants":step.kind.replaceAll("-"," ")):step.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{!canPlan&&planningKinds.has(step.kind)?"Read existing recorded evidence. Private planning drafts are restricted to eligible roles.":step.description}</p>
        <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">
          {status.isPending ? "Checking records…" : status.isError || count === null ? "Records unavailable" : count === 0 ? "No recorded entries yet" : count + (count === 1 ? " recorded entry" : " recorded entries")}
        </p>
      </div>
      <span aria-hidden="true" className="shrink-0 text-lg text-muted-foreground">↗</span>
    </a>
  );
}

export default function AuEsop({company}) {
  const canPlan=["owner","editor"].includes(company.memberPolicy);
  const ledger=useQuery({queryKey:["securities-register"],queryFn:()=>request("securities/register"),retry:false});
  return (
    <section className="mx-auto w-full max-w-5xl space-y-6 py-3">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Australian employee equity</h1>
        <p className="text-sm text-muted-foreground">Set up your scheme, prepare grants and keep approvals and reporting evidence together.</p>
        <div className="flex flex-wrap gap-2">
          <a href={stepHref(steps[0],canPlan)} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Open equity plans</a>
          <a href={stepHref(steps[3],canPlan)} className="rounded-md border px-4 py-2 text-sm font-medium">{canPlan?"Prepare grant records":"View recorded options"}</a>
        </div>
        {!canPlan&&<p className="text-sm text-muted-foreground">Your role can review recorded evidence but cannot access or save private grant drafts.</p>}
      </header>
      <div className="space-y-2">
        <h2 className="text-base font-semibold">Your workflow</h2>
        <p className="text-xs text-muted-foreground">Counts reflect recorded register entries (or private data rooms), not proposed drafts, eligibility or scheme completion.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {steps.map(step => <Step key={step.kind} step={step} ledger={ledger} canPlan={canPlan} />)}
        </div>
      </div>
      <div className="rounded-lg border p-4 space-y-3">
        <h2 className="font-semibold">Reporting and review</h2>
        <p className="text-sm text-muted-foreground">Review scheme-specific tax treatment, disclosure and reporting requirements before issuing interests. Draft records are not securities issuances or filings.</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <a className="underline underline-offset-4" href={companyPrefix()+"/reports"}>Company reports</a>
          <a className="underline underline-offset-4" href={companyPrefix()+"/audits"}>Audit history</a>
          <a className="underline underline-offset-4" href={companyPrefix()+"/documents/esign"}>Signature evidence</a>
          <a className="underline underline-offset-4" href="https://www.ato.gov.au/businesses-and-organisations/corporate-tax-measures-and-assurance/employee-share-schemes/employers" target="_blank" rel="noreferrer">ATO employer guidance</a>
          <a className="underline underline-offset-4" href="https://www.ato.gov.au/businesses-and-organisations/corporate-tax-measures-and-assurance/employee-share-schemes/in-detail/employer-reporting-requirements/reporting-requirements-for-employers" target="_blank" rel="noreferrer">ATO reporting requirements</a>
          <a className="underline underline-offset-4" href="https://www.asic.gov.au/about-asic/news-centre/find-a-media-release/2022-releases/22-370mr-asic-provides-legislative-relief-to-facilitate-employee-share-schemes" target="_blank" rel="noreferrer">ASIC employee share scheme relief</a>
        </div>
      </div>
    </section>
  );
}
