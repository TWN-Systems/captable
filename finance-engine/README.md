# Company financial planning engine

Rust-owned **assumptions and scenarios**, not an accounting ledger, payment service or bank integration. It never writes a balance or posts money. Formance remains the intended ledger of record; this crate does not replace or mirror it.

The Next.js server checks company membership and company-update permission, then invokes this local executable with a trusted company ID and actor ID. TypeScript displays returned strings and requests changes; financial validation, arithmetic and persistent planning revisions belong here.

## Build / deployment

```sh
cd finance-engine
cargo test --locked
CARGO_TARGET_DIR=/absolute/path/to/build/finance-engine cargo build --locked --release
```

Set server-only environment variables, then restart Next:

```
CAPTABLE_FINANCE_BINARY=/absolute/path/to/build/finance-engine/release/captable-finance
CAPTABLE_FINANCE_DATA_DIR=/absolute/path/to/private/persistent/planning-data
```

Current CT9991 deployment uses `/srv/captable/build/finance-engine/release/captable-finance` and `/srv/captable/local/finance-plans` (root `/build` and `/local` are already gitignored). Never commit `target/`, runtime planning data, or private assumption references. No local target directory is included in this PR. This native-process adapter is for the current long-lived Node deployment, not an Edge/serverless runtime. Other deployments must package/build the binary explicitly or leave the feature unconfigured; the UI does not substitute demo figures.

The service account needs executable access to the binary and private read/write access to the data directory. Back up the planning directory **in addition to Postgres**. Protect it at rest and include it in retention/deletion policy. Planning data is not stored in Prisma and will not be included in pg_dump.

## Protocol and persistence

One bounded JSON request on stdin, one JSON response on stdout. Commands: `get`, `preview`, `save`. Save requires `expected_revision`; a stale write is rejected. Requests include trusted `company_id` and `actor_id` supplied by the authenticated server, never taken from the financial form. Binary/data-directory configuration is not caller-selectable; no shell is used.

- Per-company advisory file lock serializes saves, including multiple Node processes.
- Each save is a new immutable-by-application `revision-XXXXXXXXXX.json`, containing assumptions, source reference, actor ID and timestamp. No update/delete/history-rewrite command exists.
- Private directories/files are created with 0700/0600 modes. Company/actor IDs are restricted to ASCII alphanumeric, dash and underscore; path traversal is rejected.
- Temp file is flushed before atomic no-overwrite hard-link publication; parent directory is synced. A corrupt revision causes a visible error, not a reset or fabricated zero.
- GET returns the current plan and last 20 history summaries; earlier files remain. One active plan per company, not independently saved parallel scenarios. Preview never persists.
- This is not a signed/tamper-evident audit ledger: the filesystem administrator can alter files. Trusted filesystem/service configuration is part of the security boundary. There is no network listener in this crate.

## Financial assumptions

AUD and USD only, two decimal places. Input amounts are strings of decimal major units (no exponents, currency symbols, separators, negatives or fractions smaller than one cent). Rust parses them to checked integer minor units; calculated monetary values leave as two-place strings. Negative *calculated* equity/cash is retained, not clamped to zero. Changing currency does not perform FX conversion.

Valuation methods:
- **Equity estimate**: explicit pre-money equity assumption plus source/reference.
- **Revenue multiple**: annual revenue × selected multiple = enterprise value; equity = enterprise value + opening cash − recorded debt. This simplified bridge excludes other debt-like/cash-like adjustments and does not establish market/fair/tax value. Enterprise-value multiplication rounds half-up to the cent. Financing needs positive pre-money equity if target funding is nonzero.

Primary equity round: post-money = pre-money + gross target; new investor ownership = target/post-money, rounded to 0.01%; existing holders retain the complement. Net cash proceeds = target − fees. Funding gap = target − indicated commitments; commitments are **not** treated as receipts. No SAFEs, convertible notes, option-pool top-up, secondary sales, investor-specific terms or preference waterfall are modelled.

Monthly cash: opening cash + forecast receipts − forecast payments. A separate conditional projection adds the **full target net proceeds** at the assumed close month's end, once. The base projection never assumes funding. Inputs must be 1–24 consecutive months beginning at the plan start month, with a nonzero raise closing inside that horizon. Tax, payroll, debt service and capital spending must be captured in the user's cash assumptions; do not double-count the modelled raise in receipts. Average operating net rounds toward zero to the cent. First cash shortfall means the first *negative month-end closing cash*, not a daily runway or solvency determination; intra-month shortfalls are not detected.

These scenarios support planning discussion, not regulated valuation, accounting, tax, lending or investment advice. They are not automatic issue/transfer or funding-close instructions.

## Verification

Remote Rust: **29 tests passed** (23 financial-domain tests, six storage tests), including exact cents, rounding, dilution, funding timing/fees, no implied raise, revenue bridge, invalid inputs, stale-save rejection, concurrent single-winner writes, tenant isolation and corrupt-history failure. Cargo.lock is committed. Rustfmt/clippy executables were not installed on the remote build host, so those gates were not run.
