# Research-driven corrections and business-planning improvements

Task: `captable-de-us-the-app-us-CPxAN97J07CRqHeAkeRKYp`. Follow-up to `61ab337`; the full Australian/business-workspace task remains In progress. This document distinguishes official facts, product decisions, executed evidence and unresolved scope.

## What the deeper research changed

### 1. The former alternate-director workflow was wrong

[ASIC — Alternate company directors](https://www.asic.gov.au/for-business-and-companies/companies/company-officeholder-rules-and-changes/alternate-company-directors), section **Removing an alternate director**, expressly says: “If you remove the appointing director, this does not remove the alternate director”. The app had forced the alternate's cessation before its appointor's. That was an invented constraint, not a safety feature, and is **withdrawn and removed**.

- Parent cessation is independent. No block, cascade, inferred cessation or rewriting of existing appointment dates.
- An alternate with no separately recorded cessation remains in the records, with a visible review warning when its appointor has a cessation recorded.
- Retrospective entry can reference a former director who served on the recorded appointment date. Checks are scoped to this company and compare the recorded date range, not simply `resignedAt IS NULL` today. Date-only records do not establish within-day ordering or independently verify authority.
- ASIC requires written appointments with the appointing director, proposed end if any, and terms/powers. These now have explicit fields and CSV columns, including later evidence/terms updates. A proposed end is **not** silently converted to an actual cessation.
- Guidance separates appointment/arrangement-change notices (ASIC describes 28 days) from cessation notices where a proposed end was or was not recorded. The app does not lodge notices or fabricate confirmed deadlines.
- Required full identity details belong in the secure written appointment. This slice deliberately does not add birth dates, former-name histories or actual director-ID numbers to a coarse-permission working-records page. It is not a complete statutory/ASIC filing record or a privacy-compliance certificate.

Do not automatically reverse any historical cessation because this restriction was wrong: a recorded cessation might still reflect a real separate decision. Review evidence. No owner officer data was altered to manufacture this fix.

### 2. General minimum-director guidance missed the CSF exception

[ASIC — Company officeholders](https://www.asic.gov.au/for-business-and-companies/companies/company-building-blocks/company-officeholders-directors-and-secretaries), **Proprietary companies**, specifically treats companies with crowd-sourced funding shareholders: at least two directors, with a majority normally living in Australia. The generic one-director note now includes this exception. Public-company and secretary residency guidance remains linked to the same authority. We do **not** infer ordinary residence from a two-letter country field or claim a complete eligibility check.

Appointment labels now distinguish scheduled appointment/cessation and recorded cessation, rather than calling every unceased future appointment “Active”. This is date-record presentation, not a legal determination.

### 3. Cashflow, profit and funding must not be conflated

[Business.gov.au — Cash flow statement](https://business.gov.au/finance/cash-flow/set-up-a-cash-flow-statement) distinguishes forecast estimates from actual cash and requires stating GST inclusion/exclusion. Its [cashflow guide](https://business.gov.au/guide/guide-to-managing-cash-flow) calls out timing, taxes, employee costs, seasonality and checking plans against results. The [profit-and-loss guide](https://business.gov.au/finance/financial-tools-and-templates/set-up-a-profit-and-loss-statement) treats profit separately.

Product changes:
- Cash-input tax basis is explicit: inclusive, exclusive, not applicable, or not recorded. No automatic GST/sales-tax computation or country-as-tax-registration inference. Old plans retain **unknown**, not a fabricated tax basis.
- Separate monthly **other planned funding inflow** for loan/grant/contribution assumptions. These are not customer receipts, actual bank credits, verified grants or new equity ownership. Associated debt service, fees and tax cashflows must be included by the operator; no amortization or eligibility calculation is implied.
- The former “operating net” label was too strong because cash payments can include tax, capex and debt service. The UI now says **net cash before new financing**, explicitly not profit/certified operating cashflow. The legacy wire-field name remains for compatibility.
- Base cash excludes the modelled priced-equity round but includes separately entered other funding; conditional cash adds the equity target less fees at close month-end. No within-month solvency guarantee.

### 4. A single overwritten case is not useful scenario planning

[Business.gov.au — Pitch for venture capital](https://business.gov.au/finance/funding/pitch-for-venture-capital) calls for realistic/achievable financial projections grounded in financial information. [Choose your funding](https://business.gov.au/finance/funding/choose-your-funding) distinguishes debt, equity, bootstrapping and other funding sources. [Value your business](https://business.gov.au/finance/funding/value-your-business) says no single valuation method fits every business; it discusses records, market comparisons, assets, ROI and future profit.

These do **not** prescribe this app's specific model or a market multiple. The engineering choice is independently saved named scenarios, not a claim that the government endorses a formula:
- Duplicate/select/save base, downside, upside or other named assumptions; up to 32 cases per company, each with its own immutable-by-application revision history and optimistic conflict checks.
- Comparison shows each case's currency, forecast period, cash-tax basis, valuation, ending cash with/without the equity raise, shortfall month and dilution. No combined totals, likelihood weighting, automatic “best” case or FX conversion.
- Rust marks cases directly comparable only when currency, period and a **recorded** tax basis match. Unknown/different basis or period/currency triggers a visible warning. This flag is only dimensional compatibility, not proof the assumptions are correct.
- Manual/evidenced equity estimates remain available where a revenue multiple is inappropriate. The simplified multiple bridge remains expressly limited; no new DCF/comparable benchmark, statutory tax valuation or venture-market price is invented.
- Legacy base files stay in place and old clients omitting scenario ID still address base. Missing-case reads and cancelled previews do not create saved scenarios.

## Evidence

### Sources

12 successfully retrieved government/ASIC/ATO pages; two guessed Business.gov.au paths returned404 and were **not used as evidence**. Correct links were discovered from the actual site navigation. The machine-readable [source receipts](business-workspace-sources.json) contain requested/final URLs, status, retrieval timestamp and source-byte SHA256; full text extracts remain in `/home/ctown/.cache/agent-notes/research-business-depth/`.

Annual-review and ESS pages were also retrieved for the wider gap review. Neither their retrieval nor page rendering proves complete annual-review/ESS functionality. In particular, an ordinary financial-plan estimate is not an Australian ESS valuation safe harbour or US409A substitute.

### Automated and deployment

- Prisma validate passed; additive proposed-end/terms migration applied after `/srv/logs/before-business-depth.dump`; generated Prisma client. No reset/reseed. Earlier migration-history reconciliation still remains.
- **35 Vitest tests passed**, including proposed-end validation, role-specific terms, lifecycle labels, omission-versus-explicit-clearing semantics and source-guidance corrections. `/srv/logs/business-depth-rules-tests-final.log`.
- **39 Rust tests passed**:26 domain and13 storage/catalog. Includes exact arithmetic, financing/dilution separation, legacy defaults/base-path compatibility, independent cases/revisions, matching/different currency/period/tax basis, 32-case bound, corrupt history, tenant/path isolation and concurrent/stale writes. `/srv/logs/business-depth-rust-tests.log`.
- Native release build and production Next build passed, final exit0; service restarted. Native/initial full receipt `/srv/logs/business-finance-build.log` and `.exit`; final frontend/API refinement receipt `/srv/logs/build-records-final.log` and `.exit` (0). The39 Rust results stand because their inputs were unchanged; not rerun for TS-only refinement. This is74 targeted tests, not the entire repository suite. Rustfmt/clippy remain unavailable, not claimed.

### Actual Chrome on public HTTPS

Financial forms:
- Saved base with explicit inclusive cash-tax basis and50,000 other funding in month one; after opening-cash revision to120,000, base ending cash60,000, conditional equity ending cash1,010,000. New equity investor20.00%: the other funding did not acquire equity. Net before new financing−55,000 average.
- Duplicated/saved an independent downside:−45,000 ending cash, then changed its first-month payment to save downside revision2 at−65,000. Base stayed revision2/60,000; its two history entries were not overwritten. Matching AUD/period/tax cases reported compatible.
- Saved a separate USD sensitivity. All three persisted, explicit comparison warning appeared, no cross-currency sum. Starting/cancelling another case left the catalog at three.
- Preview did not persist; legacy default-base read and funding-route reload worked. Positive run had zero console errors, exceptions or resource errors. Screenshot `business-scenarios.png`, report `business-depth-browser-result.json` in agent notes.

Officeholder forms:
- Recorded director/chair, secretary and alternate, with written powers and proposed end. Ceased the appointing director **without** first ceasing the alternate. Alternate cessation stayednull, link/terms/proposed end remained and review warning appeared.
- Entered another historical alternate with an appointment date during the former director's recorded service; four rows retained. Rejected a proposed appointment after that director's recorded cessation400.
- A separate compatibility run used an actually past-ended parent (appointed2026-10-01, ceased2026-11-01), then successfully entered the alternate retrospectively at2026-10-15. An older evidence payload omitting the new fields preserved proposed end2027-12-31 and written powers. Explicitnull/empty clearing removed those two fields without recording a cessation. This matters: omission must not silently destroy new data. `alternate-evidence-compat-result.json`, zero console/resource errors or exceptions.
- Updated original alternate's written powers and proposed end to2028-01-31; actual cessation remainednull. Actual expanded CSV downloaded/inspected: **964 bytes**, four rows, new columns. No JS exceptions; the intentional invalid request produced the expected400 diagnostic. `alternate-research-result.json` and `alternate-research.png`.

New-boundary negatives:
- Anonymous scenario catalog401; restricted catalog/save401; actual QA case ID read under another company returned no document and an empty catalog.
- Stale named-scenario save409; negative other funding400; invalid tax basis400; scenario path traversal400. Proposed end before appointment400. Cross-company alternate-terms mutation404. No JS exceptions; denial resource diagnostics expected. `business-depth-security-result.json`.

### Cleanup / operational state

Primary QA company, two memberships, custom role, four officer rows and five revision files across three scenarios removed. The later two-officer compatibility fixture and its recreated company/memberships/role were also removed; its financial directory was absent. Existing database retained **5 companies,7 users,25 members**, zero officers. No real company data relabelled or financial assumptions seeded. Final Chrome navigation resolved to the actual AU company `12c1ja0o6iuc` (TWN Group): empty plan, empty scenario catalog, source guide present, no JS exceptions/console/resource errors. `business-depth-final-public-result.json` and screenshot. Its literal text probe expected the older phrase “No financial plan saved” and returnedfalse; the actual captured text says “No saved assumptions yet.” Empty-state evidence is the captured page and API `document:null` / `scenarios:[]`, not that stale wording probe. CT9991 restored **4096MB RAM/1024MB swap**, service active. Private planning files still need backup separately from Postgres; a pg_dump alone is insufficient.

## Still not delivered

No bank/accounting/payroll/inventory feed, actual-versus-forecast import/reconciliation, debt amortization, full three-statement model, investor CRM, DCF/market-comparable valuation, term-sheet/preference/SAFE/option-pool model, ASIC lodgement, complete statutory register, immutable officer correction events or fully granular privacy/permissions/retention. An evidence-reference field does not upload/validate documents. Australian ESS, state-specific US requirements, entity applicability and banking need separate authoritative implementation/acceptance; these findings are not blanket compliance. See `../business-workspace.md`.
