# Initial company records — deployment and verification (bed72c1)

Historical receipt for the initial slice. The officeholder/financial follow-up is documented in [`officeholders-finance-verification.md`](officeholders-finance-verification.md). That follow-up replaces the overview, expands officeholder records, and reuses the production build-log path; use its evidence for current behavior.

Operately: `captable-de-us-the-app-us-CPxAN97J07CRqHeAkeRKYp` (in progress; broad AU/US coverage is not complete).

## Delivered

- `/[publicId]/records`, linked from the sidebar.
- Company-admin working registrations, officer appointments/cessations, manually confirmed deadlines, completion/reopening/not-applicable controls, CSV exports.
- Removed unsupported AU legal text, s.254 legend descriptions and new AU BRN/TFN selections. Stored records/enums retained.
- Roadmap: `business-workspace.md` distinguishes entity records, inventoryfold, equity, Rust finance, commercial records and payroll.

## Executed remotely on mini2 CT9991

- `prisma validate`: passed.
- Database backup: `/srv/logs/before-business-records.dump` before applying the additive records SQL.
- Applied `prisma/migrations/20261129010000_business_records/migration.sql` using `prisma db execute`; generated Prisma client. Earlier deployment used db:push, so migration-history reconciliation is still needed before relying on migrate deploy. No reset/reseed was run.
- `pnpm exec vitest run src/lib/business-records/rules.test.ts`: **24 passed**, including invalid dates, AU/US identifier options, server input validation, strict rejection of injected company IDs, ABN/ACN checksum cases, EIN format and CSV quoting/formula neutralization. Final output: `/srv/logs/records-tests-final.log`.
- Production `pnpm build`: succeeded. Final log `/srv/logs/build-records-final.log`, exit code 0. Restarted `captable.service` onto that build.

## Real-browser evidence (Chrome/CDP, public HTTPS origin)

AU company:
- Added a clearly marked temporary QA officer and confirmed deadline through actual forms.
- Marked deadline done; persisted after page navigation/reload.
- Invalid ABN rejected server-side (400).
- Cessation before appointment rejected (400); valid cessation saved through the form, retaining appointment and cessation dates on the same row.
- Registration status defaults to unknown, not verified/registered.
- Officer CSV downloaded through the UI: **173 bytes**, header + QA officer row with both dates.
- AU reference page renders withdrawal/review-required text without the former Division 913 claim.

US behavior:
- Existing seeded companies have random incorporation country values (Hoppe is MO), not verified US business profiles. They were **not relabelled** to make tests pass.
- Created an isolated, temporary US LLC test company, with one administrator and one restricted-role membership on existing test users.
- Verified US EIN/state-tax/state-registration options and state/federal/FinCEN reference sections.
- Registration saved through actual form and displayed with country US.
- Registration CSV downloaded through UI: **118 bytes**, header + QA registration row.

Access controls:
- Anonymous overview: 401.
- Restricted role: overview and registration write both 401; final records page displays administrator restriction instead of retrying indefinitely.
- Cross-company attempt to change the AU deadline: 404; subsequent AU read confirmed deadline remained done.
- Forged company ID on an export did not expose the other company's officer.

Authorized AU and US browser runs produced **zero console errors and zero JS exceptions**. Negative API tests intentionally produce 400/401/404 network failures; restricted-role tRPC denial produces an expected console diagnostic. The restricted member's default existing dashboard landing also produced an UNAUTHORIZED server-render 500; that pre-existing route's error handling was outside the initial slice. The later financial-overview replacement now renders an explicit administrator restriction instead; see the follow-up receipt. Direct records navigation handles the restriction correctly.

Browser reports/screenshots and downloaded CSVs are retained under `/home/ctown/.cache/agent-notes/records-*` and `downloads/` on the agent host, not committed profiles/credentials.

## Deployment cleanup

- Disabled `OPSFOLD_URL=http://127.0.0.1:8099` in deployed env; public internal page now says no internal stack configured, rather than presenting fixture valuations as company records. A real opsfold endpoint is still required.
- Deleted only exact QA officer/deadline/registration rows and the isolated QA company/members/role. Post-cleanup DB counts: **5 companies, 7 users, 25 members**, zero records left in the three new tables.
- Restored CT memory to **4096 MB / 1024 MB swap**; `captable.service` active. Builds require temporarily raising memory to 8192 MB / 2048 MB swap.

## Not complete

No live inventoryfold/opsfold integration; no automatic filings or legal/tax applicability decisions; no complete statutory member/options registers; no beneficial-ownership determination; no audited edit/correction workflow; no completed banking/payroll/accounting integration. New records use the existing coarse company-update permission. Full AU/US business coverage remains in progress.
