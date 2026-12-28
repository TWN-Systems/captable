# CapTable planning Worker

This is an opt-in backend for one legal company per deployment. The existing Next.js app still uses its local binary and Prisma. No production route, data transfer, email or securities transaction is part of this change.

## Local verification

Use Rust with the wasm32-unknown-unknown target, wasm-bindgen-cli 0.2.131 and Node 24. From deploy/workers run:

    rustup target add wasm32-unknown-unknown
    cargo install --locked wasm-bindgen-cli --version 0.2.131
    npm ci
    npm test
    npx wrangler deploy --dry-run -c wrangler.example.jsonc

Tests run the existing Rust library suite and exercise the built Wasm in Miniflare using synthetic Access assertions, a local signing key and SQLite. No Cloudflare account is required.

## Platform boundary

Nexus can use this crate as a Rust path dependency named captable-edge and call captable_edge::forecast(plan_json) or captable_edge::ownership(authorized_company_id, shares_json). The native target excludes the Wasm bindings. The finance module compiles the repository's original finance-engine/src/lib.rs directly to avoid the CLI's Unix filesystem dependencies. Keep the repository layout intact. The host must resolve company permissions before calling either function.

The HTTP adapter follows CRM's signed Access identity pattern. Give CapTable a separate audience, exact hostname, administrator list and BOOKS namespace. A CRM sign-in alone confers no financial access. Never infer the legal entity from a sales brand. Keep the mapping between Nexus tenant, company and authorised administrator explicit. A future Nexus facade should enforce the existing company update permission and map the verified subject to a Nexus account. No direct Nexus connection or CRM database access is needed for this module.

## HTTP contract

Paths are relative to /api/captable/v1. POST requires same-origin Origin, application/json and at most 128 KiB. Every route requires the dedicated Access assertion. Use the plan and FinanceReply shapes in src/lib/business-finance/types.ts at repository root.

| Method and path | Behaviour |
| --- | --- |
| POST /preview | Supply {"plan":…} for a stateless forecast. |
| GET /scenarios | Latest summaries and comparison compatibility across currency, tax basis and period. |
| GET /scenarios/base | Current document and last 20 revisions. Replace base with a scenario ID. |
| POST /scenarios/base | Supply {"expectedRevision":0,"plan":…} to create. Use the current revision to append. On HTTP 409 reload and reconcile. |
| POST /ownership/preview | Supply {"shares":[…]} containing only companyId, certificateId, stakeholderId, shareClassId, quantity and status per Prisma Share row. |

Ownership is a projection of supplied rows only. It counts ACTIVE shares by holder and class, returns quantities as decimal strings and never persists rows. It does not establish completeness, fully diluted ownership, voting power or vesting. Omit names, contact information and tax identifiers.

Scenario IDs use 1–100 ASCII letters, digits, underscores or hyphens. The object serialises changes inside SQLite transactions, limits the catalog to 32 scenarios and retains all revisions. The stored actor is the verified Access subject. The timestamp is Unix seconds as a string. Oceania is a placement hint.

## Before rollout

1. Copy wrangler.example.jsonc to the ignored wrangler.jsonc. Use a unique Worker name per company. Set COMPANY_ID to its immutable Prisma ID. Never reuse an existing deployment for another company.
2. Create a dedicated GitHub-only Cloudflare Access app for the exact host. Restrict access to approved company administrators. Set ACCESS_ISSUER to the team HTTPS origin, ACCESS_AUD to this app's audience, CAPTABLE_HOST to the bare hostname and CAPTABLE_ADMINS to the matching comma-separated verified emails. Empty settings deny access.
3. Leave public previews and workers.dev disabled. Build, dry-run and verify bindings before adding a protected route. First use a separate test deployment with synthetic data. Check denied unauthenticated reads, then save and reload a synthetic scenario with an approved account.
4. Before switching the UI, reconcile any existing filesystem revisions, approve retention and backup arrangements, and add an authenticated adapter for the finance router. Do not dual-write the legacy and Worker stores. To back out before cutover, remove the route and retain the namespace.
