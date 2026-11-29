import type { Metadata } from "next";

export const metadata: Metadata = { title: "Australian employee equity — review required" };

export default function LegalAuEsopPage() {
  return <div className="space-y-6 text-sm leading-relaxed">
    <header><h1 className="text-lg font-medium">Australian employee equity</h1>
      <p className="text-muted-foreground">Reference links only. This app does not currently provide a legally reviewed Australian employee share scheme template, valuation method or reporting workflow.</p>
    </header>
    <section className="space-y-3">
      <h2 className="font-medium">Before granting shares or options</h2>
      <p>Confirm the scheme terms, approvals, disclosure requirements, tax treatment, valuation evidence and reporting obligations with Australian legal and tax advisers. Requirements depend on the entity, scheme and participants; US forms are not interchangeable with Australian obligations.</p>
      <ul className="ml-5 list-disc space-y-2">
        <li><a className="underline" href="https://www.ato.gov.au/" target="_blank" rel="noreferrer">ATO</a>: consult current employee share scheme guidance, including any concessions, valuations, statements and employer reporting that apply.</li>
        <li><a className="underline" href="https://www.asic.gov.au/" target="_blank" rel="noreferrer">ASIC</a>: consult current employee share scheme and company disclosure guidance.</li>
        <li><a className="underline" href="https://www.asx.com.au/" target="_blank" rel="noreferrer">ASX</a>: listed entities must check the applicable listing rules and disclosures with their advisers.</li>
      </ul>
    </section>
    <section className="space-y-2"><h2 className="font-medium">What the app does not establish</h2>
      <p>Saving a grant, selecting a legend, or displaying a valuation does not establish compliance, tax eligibility, beneficial ownership or completion of a filing. Earlier text on this page was not verified and has been withdrawn; do not rely on it for decisions.</p>
    </section>
  </div>;
}
