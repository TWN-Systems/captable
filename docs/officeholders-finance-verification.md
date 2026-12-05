# Initial officeholder coverage and financial planning — historical receipt (61ab337)

**Correction:** deeper ASIC research found the forced alternate-before-appointor cessation workflow below was wrong. ASIC expressly says the alternate remains unless separately removed. That restriction has been removed; do not copy it as a legal/safety rule. Independent scenarios, tax-basis handling and other funding now also supersede the single-plan limitation. Current research, implementation and acceptance: [`research/business-workspace-depth.md`](research/business-workspace-depth.md).

Operately: `captable-de-us-the-app-us-CPxAN97J07CRqHeAkeRKYp` (broader Australian/business-workspace task remains **In progress**). Follow-up to the initial company-records slice in `bed72c1`; review branch `feat/business-records`, draft PR https://github.com/TWN-Systems/captable/pull/3.

## Delivered

- ASIC company-office choices: **director, alternate director, company secretary**. The same person can have separate director and secretary appointments. Chair/managing/executive/non-executive director are governance designations, not invented ASIC offices. Public officer (ATO), agent, auditor, liquidator, receiver, trustee and other business roles are separately labelled.
- Signed-consent/appointment evidence status and reference, director-ID requirement confirmation **without collecting the actual director ID**, residence country, appointing-director link for alternates, and updated CSV columns. Evidence can be updated without duplicating an appointment. Confirmation/residency/evidence are user records, not verification.
- Server checks that an alternate's appointing director is an active director in the same company and was appointed no later than the alternate. Row locks serialize this with director cessation. The initial forced alternate-before-director cessation ordering was an error, now withdrawn and removed by the linked research follow-up. Historical rows/links are retained; each cessation is independent.
- Business overview replaces the hardcoded amount-raised/stakeholder/share/valuation cards. It starts with an explicit empty state, not fictitious financial records.
- AUD/USD cash assumptions, 1–24-month receipts/payments forecast, base and conditional funding projections, first negative closing-cash month, average operating net and lowest/end cash.
- Equity-estimate or revenue-multiple enterprise-to-equity valuation, pre/post-money, simple primary-round dilution, target/indicated commitments/gap/fees/close-month/net proceeds. Preview, save/reload and assumption/valuation revision history; funding route and navigation.
- Financial validation/calculation/persistent planning revisions live in Rust. TypeScript is a permission-checked local-process bridge and presentation layer. No ledger posting, money movement, automatic security issuance or TypeScript money arithmetic. See [`finance-engine/README.md`](../finance-engine/README.md) for formulas, rounding, protocol, storage and deployment constraints.

## Authoritative officeholder references

ASIC pages fetched during implementation:
- [Company officeholders: directors and secretaries](https://www.asic.gov.au/for-business-and-companies/companies/company-building-blocks/company-officeholders-directors-and-secretaries)
- [Alternate company directors](https://www.asic.gov.au/for-business-and-companies/companies/company-officeholder-rules-and-changes/alternate-company-directors)

The first states proprietary/public director and secretary requirements, Australian residence requirements, retained signed consent and director-ID obligations. The UI links the source and describes general requirements, but **does not infer legal compliance from country counts**. Residence-country text is not evidence of ordinary residence, legal eligibility or director-ID compliance. External administration/agent/auditor records are not professional-registration validation or ASIC lodgements.

The self-reference is a scalar in Prisma because the existing Postgres `relationMode = "prisma"` rejects the cyclic relation's supported referential actions. The additive SQL migration installs a no-action self-FK and index; company scoping and appointment checks remain server-side. Do not replace the SQL migration with an assumption that db:push recreates this FK. Deployment migration history still needs reconciliation; no reset/reseed was used.

## Automated verification — remote, no local dependency/build tree

- `pnpm exec prisma validate`: passed after the scalar-link schema fix.
- `pnpm exec vitest run src/lib/business-records/rules.test.ts`: **30 passed**, including ASIC-role distinction, alternate link requirement, director-only designations, consent references and evidence-update schema, plus previous country/date/checksum/CSV/strict-input coverage. Final receipt `/srv/logs/officeholder-tests-final.log`.
- Rust `cargo test`: **29 passed** (23 financial-domain, six storage). Includes exact money/rounding, valuation, cash timing/fees, no implied funding, invalid/overflow inputs, unknown fields, independent tenants, corrupt history, stale writes and concurrent save single-winner. Receipt `/srv/logs/finance-tests.log`. No repeated test run was needed after unchanged Rust inputs.
- Rust `cargo build --locked --release`: passed; native executable built remotely. Rustfmt/clippy executables are not installed, so those checks were not run.
- Final `pnpm build`: **exit 0**, including Next TypeScript checks and new `/[publicId]/fundraise/planning` route. `/srv/logs/build-records-final.log` and `.exit`; service restarted and active. Existing Sentry/OpenTelemetry critical-dependency warnings remain, not a clean-warning claim.

## Real Chrome flows on public HTTPS

Isolated temporary AU QA company; no relabelling/reseeding of owner companies:

1. New overview had no plan/demo totals. Actual form preview did not save. Save revision 1, navigate/reload funding route, edit and save revision 2; both history entries retained.
2. Recorded cash 100,000, monthly receipts 10,000/20,000 and payments 70,000/70,000, equity estimate 4,000,000, target 1,000,000, commitments 250,000, fees 50,000, closing in month two. Returned **post-money 5,000,000; new investors 20.00%; gap 750,000; net proceeds 950,000; no-funding cash −10,000; conditional funding cash 940,000**. First no-funding shortfall was the second month, not hidden by assumed funding.
3. Revision 2 opening cash 120,000 recalculated base closing cash to 10,000. A separate **USD preview** with annual revenue 1,000,000 × 3.5 and debt 200,000 returned enterprise value **3,500,000**, equity **3,420,000**, post-money **4,420,000**. Cancel/preview left the saved AUD equity-estimate revision 2 unchanged. Final scenario heading measured 16px; month cells nowrap.
4. Added the same QA person as director/chair and secretary, then a linked alternate through actual forms. Updated alternate consent from pending to on-file and director-ID confirmation through the evidence form, with three appointments retained.
5. Historical test of the **incorrect, now-removed restriction**: director cessation with an active alternate rejected **400**. This measured software behavior, not legal correctness. After actual-form cessation of alternate then director, **all three rows remained**; alternate link and consent evidence remained, secretary active. A new alternate for the ceased director rejected **400**.
6. Downloaded expanded officer CSV through the actual button: **653 bytes**, three rows, consent/ID/designation/appointing-director columns and cessation dates inspected.
7. Stale financial save **409**, fractional-minor-unit assumption **400**; revision/history remained 2/[2,1]. Anonymous and restricted finance reads/writes **401**. Another company's admin saw no QA plan; forged top-level financial company selection rejected **400**.
8. New evidence endpoint: anonymous **401**, restricted member **401**, other-company appointment update **404**.
9. Final country-qualified controls: actual AU company showed the director-ID confirmation checkbox; the existing MO company did not show the checkbox or ASIC guidance. No company jurisdiction was changed and no appointment was submitted. Actual AU owner financial plan remained empty after QA cleanup. This run had zero console errors/exceptions/resource errors.
10. Restricted member's default overview now renders the explicit administrator restriction, rather than the old server-render `UNAUTHORIZED` failure. Expected denied-query console diagnostics remain; there were no JS exceptions. Positive financial flows had zero console errors, exceptions or resource errors. Negative flows intentionally produce 400/401/404/409 diagnostics.

Evidence under `/home/ctown/.cache/agent-notes/`: `finance-browser-result.json`, `finance-method-result.json`, `finance-security-result.json`, `officeholders-browser-result.json`, `officeholder-evidence-result.json`, `officeholder-evidence-security-result.json`, `officeholder-country-final-result.json`; final screenshots `finance-overview-final.png`, `officeholder-evidence.png`; downloaded `downloads/officers-working-records.csv`. These are QA fixtures/results, not live company finances or regulatory verification.

Exact QA company, two memberships, custom role, three officer rows and its two private planning-revision files removed. Existing database retained **5 companies, 7 users, 25 members**, zero officers; no actual financial plan seeded. Backup before schema change: `/srv/logs/before-officeholder-details.dump`. Runtime private plan directory/file modes measured **0700/0600**. CT9991 returned to **4096 MB RAM / 1024 MB swap**, service active.

## Limits / remaining scope

Not a full ASIC statutory register, certified valuation, automatic compliance determination or filing service. Evidence edits are current-state updates with updated timestamps, not immutable correction events; granular permissions, full audit/retention/export/correction controls remain. Consent references do not upload/validate documents. No verified bank/accounting/payroll/inventory/payments feed. One active plan with previews/revisions, not independently saved parallel scenario branches or investor CRM. No FX conversion, intra-month cash/solvency analysis, SAFEs/notes/pool top-ups/preferences or automatic issue/transfer. Wider business-workspace and AU/US applicability work remains open in `docs/business-workspace.md`.
