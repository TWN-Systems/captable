# Recorded fundraising instruments

The original Prisma schema defines SAFE type/template/cap/discount/MFN/pro rata,
convertible-note types/caps/rates/accrual schedules, and investment amount,
shares, date, investor and share class. The native SAFE routes use stored
contracts; convertible-note and investment pages were still work-in-progress.
No executable conversion valuation, interest day-count or contract-specific
waterfall rules exist in the upstream code. This Worker lane records the actual
reviewed terms and evidence rather than inventing legal or financial rules.

## Internal workflows

- New separate SAFE, note and investment draft records; the old generic private
  workspace drafts remain accessible and are not automatically promoted.
- Company-local canonical stakeholder/share-class IDs, sourced from the actual
  securities ledger. Missing or foreign references are rejected. The base
  provider identity policy must stay owner/admin scoped.
- Record documented commitments and already-reviewed historical executions.
  Date and evidence reference are mandatory; optionally bind a committed
  data-room file ID and its exact stored SHA-256 receipt. This records the
  source reference, not independent signature/approval verification.
- Amend documented commitments or active SAFE/note terms with immutable
  revision history. Cancel or expire using dated evidence; active investment
  cancellation cannot change ownership in this register.
- Record full historical SAFE/note settlement against a company-local existing
  issuance or exact evidenced cash amount. Investment execution requires an
  already-recorded issuance with matching shareholder/class/quantity/date.
  Each issuance event can be linked only once across this register; partial
  and mixed settlement allocation is intentionally refused until an explicit
  source-backed allocation contract exists.
- Calculate price × recorded shares and exact differences against recorded
  capital using six-decimal fixed-point BigInt; never binary float. Difference
  requires recorded explanatory evidence notes. No valuation cap/discount
  conversion or accrued-interest calculation is invented. Monetary totals
  group by instrument kind and state (not cash received, not market value).
- Idempotency, expected revision CAS, immutable prior and after term snapshots,
  and common audit row are all committed in the same company BOOKS transaction.
  The browser keeps only an ambiguous request ID in session storage and checks
  recorded status on reload; it never stores instrument/owner data there.

## Integrate with the existing Worker

Add the exported `fundraisingRegister(store, env, actor, command=null)` as a
CompanyBook RPC using `this.ctx.storage` and `this.companyEnv()`. No new Durable
Object class/migration or public bucket. Set `FUNDRAISING_REGISTER_WRITES=true`
only after sandbox qualification; default-disabled otherwise. Mount
`/api/captable/v1/fundraising/register` after the existing company and role
scope selection. GET returns records, aggregate summaries, canonical investor
and class display references and eligible recorded issuance references. POST
uses the same origin JSON guard and owner authorization as other company
records; supports read-only `history` and `requestStatus` commands alongside
the typed transitions. Do not expose write operations through generic MCP
draft tokens or signer/viewer roles. If needed, a separately-granted scoped
reader may return summary counts/capital alone, excluding raw evidence.

Render `FundraisingPage` in the three paths with `kind="safe" | "note" |
"investment"`, existing company view data and the existing generic draft
module as `drafts`. The tab preserves old planning drafts. No checkout, contract
delivery, signature, issuance or transfer provider is invoked; those are
separate authorized workflows. This is not a legal certification or
independent source verification.

## Verification

Run after bundling against the actual authoritative securities ledger:
```sh
CHROMIUM_EXECUTABLE=/path/to/chromium node --test fundraising-register.test.mjs
```

Executed 2/2 test groups using real Workerd SQLite DO, committed private R2
document receipts, synthetic signed Access assertions and the actual existing
securities ledger. Coverage includes canonical investor/class refs and
cross-company refusal, prior drafts preservation, SAFE commitment/activation/
amendment/conversion, note interest structure and cash settlement, investment
exact consideration of 9,007,199,254,740,993 shares at 0.000001, reused issuance
refusal, idempotent concurrent writes and restart, default-off, invalid evidence,
and actual Chromium all three pages with lost-response SAFE creation,
reload/readback and immutable history. No production company data read,
written or migrated. No live provider mutation.
