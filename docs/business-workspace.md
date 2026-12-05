# Business workspace: Australia and the United States

Owner direction: this is an internal business tool, not a SaaS storefront. It must work for a small owner-operated business as well as a startup or established business. A cap table is one workspace, not the whole product.

## Experience

Start with **My business**: what needs doing, who runs it, registrations, money, customers/suppliers, stock/assets, people, documents, ownership. Use plain labels and progressive disclosure. Hide fundraising jargon until the business uses equity plans or raises capital. Do not imply a sole trader has shares, an officer register, or ASIC company-review obligations.

The current company onboarding still assumes an incorporated company; sole trader, trust and partnership workflows are **not implemented**. Country alone is not enough: entity type, registration state(s), workforce, industry, size, listing status and activities determine applicable obligations. Different operating registrations may coexist with the incorporation jurisdiction.

## Ownership of records

| Area | Intended source of truth | What this app should do |
|---|---|---|
| Legal entity, registrations, appointments | Company records, with notice/adviser provenance | Capture and review; later reconcile to authoritative registries |
| Stock, parts, equipment, locations, movements, BOM | inventoryfold | Link company and locations to stable inventory IDs, show operational records; never duplicate stock balances |
| Equity/shareholder records | Existing captable, intended opsfold port subject to build/live verification | Issue/transfer workflows, classes, ownership, grants, approvals |
| Cash and posted financial records | Rust payments / Formance, only after actual contracts are verified | Display authoritative values; request supported commands; never compute financial decisions in TypeScript |
| Valuation, cash and funding assumptions | Local Rust planning engine, separate from actual accounting/bank records | Preview/save named assumptions and revisions; never substitute forecasts for actual balances |
| Customers, suppliers, commercial orders | Existing internal business systems (Open Mercato integration to be verified) | Link identities; avoid inventing another CRM |
| Work/approvals | Operately or an explicitly agreed internal workflow owner | Link actions and evidence, not duplicate task systems silently |

`sync_om_tenants.sh` refers to **Open Mercato**, not OpenMeter. Earlier PR/document claims to the contrary were incorrect. No metering or payments integration has been demonstrated by the captable fixture.

## Coverage and delivery order

| Priority | Capability | AU considerations to verify | US considerations to verify | Current state |
|---|---|---|---|---|
| 1 | Entity profile and registrations | ABN/ACN, business names, GST status; no invented generic nine-digit BRN | EIN, state registrations, foreign qualification | Country/currency groundwork; new working registration records |
| 1 | People who run the business | Directors/secretaries, consents, director-ID handling and privacy | Officers/directors, entity/state-specific roles | Director/secretary/alternate appointments, written powers/proposed end, consent updates and AU ID confirmation; independent cessations; not a complete statutory register |
| 1 | Action calendar | ASIC review/solvency, change notices, ATO notices | State annual reports, tax/registry notices | New manually confirmed deadlines with source and completion status; no automatic filing |
| 1 | Stock/equipment | Stock control versus capital assets; tax/accounting treatment belongs in financial backend | Same separation, US tax treatment varies | inventoryfold not connected |
| 2 | Ownership and governance | Members/options registers, transfers, beneficial status, approvals, ESS | Stock/membership ledger, grants, federal/state securities, 409A/3921 where applicable | Existing equity screens; statutory completeness and legal content not validated |
| 2 | Documents and decisions | Minutes, consents, resolutions, retention, access controls | Minutes, operating agreements/bylaws, consents | Existing document surfaces; uploads/signing still need live verification |
| 2 | Customers and suppliers | Quotes, orders, invoices, purchase orders, GST evidence | Sales tax jurisdiction, exemption documentation | Integration discovery required; no new billing/pricing surface |
| 1 | Business financial planning | AUD valuation/cashflow/funding assumptions, provenance, no implied bank integration | USD equivalents; no complex securities/tax valuation claims | Rust engine, independent scenario comparison, cash tax-basis/other-funding assumptions, valuation bridge, primary-round planning and revision histories; see research below |
| 2 | Money and accounting | GST/BAS, reconciliation, fixed assets, depreciation | Federal/state/local tax, reconciliation, fixed assets | Rust-owned financial integration not implemented |
| 3 | People and payroll | STP, PAYG, super, leave, workers compensation | Payroll, federal/state withholding, benefits, workers compensation | Not implemented; integrate specialist systems, do not fake payroll compliance |
| 3 | Established-business controls | Groups/entities, consolidated reporting, approvals, audit, residency/privacy | Multi-state/group reporting, segregation of duties, audit | Not implemented for this slice |
| 3 | Risk and operating permissions | Industry licences, insurance, safety, privacy/security | State/industry licences, insurance, safety, privacy/security | Needs applicability assessment |

## Delivered company-records slice

`/[publicId]/records`: company-update permission required for both reads and writes, with membership checked on every call. Registration types follow **incorporationCountry**, not postal country. ABN/ACN checksum and EIN shape validation are server-side checks, **not registry verification**. Personal TFNs and SSNs are not requested. Officers have appointment and cessation dates; cessation retains the row. Reminders require an explicit due date and notice/adviser reference. Mark done, reopen and not applicable are supported; no automatic sync or deletion of historical obligations exists.

CSV exports are internal working appointment/registration records, not certified or complete statutory registers. Cells are quoted and spreadsheet formulas neutralized. No share-percentage heuristic is presented as beneficial ownership: indirect/control interests need a separate reviewed model.

Limitations: no edit/correction workflow for registrations yet; no immutable event trail for these new records; existing company-update permission is the coarse access boundary. Production readiness requires finer permissions, audited corrections, retention controls and tests against those controls. This is not the entire AU/US coverage promised by the earlier Done status.

## Delivered business-overview and officeholder follow-up

The overview now starts with real user-entered planning assumptions or an empty state, not hardcoded amount-raised/share/valuation totals. Valuation, monthly cashflow, conditional funding, commitments/gap, fees, dilution and saved assumption history are Rust-owned. Up to32 independent saved cases per company, AUD/USD, recorded cash-tax basis and other planned funding. Comparison flags mismatched/unknown tax basis, period or currency, without sums or FX. No bank feed, intra-month runway, loan amortization or complex-security modelling is implied. Funding & valuation is also available under Funding navigation.

Officeholders include secretary, director, alternate/appointing-director link, written powers/proposed end, governance designations, consent evidence/status updates, and AU director-ID requirement confirmation without storing the actual ID. Deeper ASIC research corrected an earlier invented restriction: parent cessation does not force/cascade alternate cessation. Historical appointment dates, not current-only status, determine whether an appointor can be referenced. Other business/external roles are explicitly not misrepresented as ASIC offices. These records are not legal/registry verification or automated filings.

Current: [`research/business-workspace-depth.md`](research/business-workspace-depth.md), with primary-source findings, explicit withdrawal of the former cessation restriction,74 targeted test receipts and real scenario/appointment browser evidence. [`officeholders-finance-verification.md`](officeholders-finance-verification.md) is the historical61ab337 receipt, not current legal guidance. See [`../finance-engine/README.md`](../finance-engine/README.md) for planning formulas, storage and deployment requirements.

## inventoryfold integration prerequisites

At inspection, `TWN-Systems/inventoryfold/README.md` explicitly says `legacy/` does not compile and `src/` is intentionally empty; do not infer that a working service exists from the legacy route names. Pin and verify a running revision before coding a production adapter.

Required before connecting:
1. Agree stable legal-entity/company IDs, ownership/tenant mapping and location relationships.
2. Verify service authentication/authorization and tenant scoping for every inventory endpoint.
3. Establish supported live contracts for stock, equipment, parts, movements and links back to source records. Import real data through that contract, not a display-only fixture.
4. Keep counts/operational state in inventoryfold; cost basis, depreciation and valuation must come from the agreed Rust finance authority. Stock is not automatically share value.
5. Show source, retrieval time, stale/unavailable state and reconciliation discrepancies. No synthetic company figures on normal production screens.

## Authority links and research boundaries

- ASIC company annual review: https://www.asic.gov.au/for-business-and-companies/companies/company-annual-review — annual statements, details updates and solvency resolutions; confirm notice dates and exceptions rather than inventing deadlines from anniversaries.
- ATO GST registration: https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/registering-for-gst — threshold and activity exceptions; BAS periods and notice dates must be confirmed separately.
- ABR ABN format: https://abr.business.gov.au/Help/AbnFormat — offline checksum, not proof of registration.
- US SBA compliance guide: https://www.sba.gov/business-guide/manage-your-business/stay-legally-compliant — discovery reference; not a substitute for each state's actual rules.
- IRS business resources: https://www.irs.gov/businesses/small-businesses-self-employed
- FinCEN current BOI guidance: https://www.fincen.gov/boi — applicability must follow current rules, entity origin and exemptions, not a hardcoded ownership threshold or fabricated filing date.

The prior AU ESOP page contained unsupported legal claims (including Division 913 and s.254 descriptions). It has been withdrawn and replaced by review-required reference links; legend labels now require legal/tax review. Do not treat them as compliance-ready templates. Unsupported generic BRN and personal TFN options have been removed from new AU stakeholder selections, without deleting stored records.
