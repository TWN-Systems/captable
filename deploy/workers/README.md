# CapTable planning on Workers

The Worker builds the original dashboard layout, navigation, command menu, mobile drawer, logo, fonts, FinanceWorkspace and RecordsPanel from the repository. It uses an Access identity in place of NextAuth. The isolated SQLite Durable Object holds forecasts and the company register. The original Cap table page is itself a work-in-progress screen. Stakeholder and securities administration, document workflows, billing and multiple companies are not available on this deployment. No user management or email sending is enabled.

## Clean deployment

Start a new company using an unused COMPANY_ID, MODE live, COMPANY_NAME, COUNTRY and CURRENCY. Do not enable the import route or attach historical snapshots. The clean TWN Group deployment uses AU and AUD. The company register uses the existing validation schemas and records actor subject and timestamp on change. Local register records are distinct from legacy summary imports.

The read-only /mcp endpoint requires a separate GitHub Access OAuth application with its own MCP_AUD and the same restricted administrator list. It offers workspace_status, list_scenarios, read_scenario, read_scenario_revision, preview_scenario, ownership_summary and company_records. The last tool supplies counts and deadline summaries, excluding officer details and identifier values. Browser JWTs and CRM audiences are rejected. Test with a dedicated authorised client and never commit credentials.

## Reproduce

Run from deploy/workers with Node 24, Rust and wasm-bindgen-cli 0.2.131.

    rustup target add wasm32-unknown-unknown
    cargo install --locked wasm-bindgen-cli --version 0.2.131
    npm ci
    npm ci --prefix gui --ignore-scripts
    npm test
    npx wrangler deploy --dry-run -c wrangler.example.jsonc

The native captable-edge crate exposes forecast(plan_json) and ownership(authorized_company_id, shares_json) to Nexus without compiling Wasm dependencies. Finance calculations use the original finance-engine/src/lib.rs directly. The caller remains responsible for resolving the authorised company.

## Access and storage

Use one Worker, Access audience and BOOKS namespace per legal company. In the ignored wrangler.jsonc set CAPTABLE_HOST to the exact hostname, ACCESS_ISSUER to the team HTTPS origin, ACCESS_AUD to the dedicated app audience, and CAPTABLE_ADMINS to the comma-separated verified emails of approved administrators. Require GitHub at Access. Never share a CRM audience. Use COMPANY_ID from Prisma, COMPANY_NAME and CURRENCY. Keep direct public previews off. The placement hint is Oceania.

- MODE preview with COMPANY_ID unassigned allows planning previews, supplies an empty planning view and rejects saves. It does not represent a verified empty source.
- MODE import allows a single complete snapshot into an empty object. Only deploy after mapping the legal company. Planning saves are locked.
- MODE live enables revision creation. For a legacy import, first verify the company, counts, share totals, history and forecast outputs. Disable the import binding. Never reuse an existing company deployment for a different company.

## Optional legacy data migration (unused in the clean deployment)

Keep a full backup of the source and stop legacy edits during the final export. Run export.py inside the source network using read-only PostgreSQL access via the existing libpq service environment. Use an absolute private output path outside the repo. Requires Python 3 and psql.

    python3 export.py COMPANY_ID /private/company.json --plans /srv/captable/local/finance-plans

For an existing IotaDB JSON snapshot in durable RESP row captable:v1:COMPANY_ID, use the following command with a local redis-cli and IOTADB_RESP_PORT (default 6379).

    python3 export.py COMPANY_ID /private/company.json --iotadb

These are source adapters. Durable Objects hold live state. The exporter selects company metadata, Share projection, record summaries and planning revisions. It excludes bank details, full officer files, tax values, shareholder contact details, documents, options, SAFEs, user accounts and memberships. Do not retire the original store. Confirm the source plan directory, even when no revisions are present. The snapshot size limit is 128 KiB. Oversized inputs require a separate migration. Do not split them across imports.

From an authenticated administrator on the same origin, POST the JSON to /api/captable/v1/migration with application/json. Alternatively bind a private R2 bucket as SNAPSHOTS, put the export at captable/v1/COMPANY_ID.json and POST {"from":"r2"} instead. No arbitrary bucket or key is accepted. GET the same endpoint for the receipt. The transaction checks company IDs, positive quantities, unique certificates, consecutive revisions and exact readback. New revisions use the verified Access subject. History returns the latest 20 while SQLite retains all revisions. In live mode, authenticated browser administrators can GET /api/captable/v1/scenarios/{id}/revisions/{positive-safe-integer}; the separately authenticated MCP client can call read_scenario_revision with scenarioId and revision. Both read exactly the stored immutable plan and regenerate the model with the current engine (not a historical engine snapshot). Missing revision returns 404 / MCP tool error. No writes, no historical imports, no company selector. On mismatch keep the source primary and preserve both copies.

## Open Compute

Cloudflare is the current host. For the future Open Compute v4 control API, package the same module Worker and compiled Wasm without changing the application or using the legacy container. Use a target-specific config in plain JSON. On an empty target only:

    node portable.mjs wrangler.jsonc --initial

The ignored build directory contains upload.bin, content-type.txt and sha256.json. Use the target's authenticated v4 deployment client to PUT the multipart body with that Content-Type to /client/v4/accounts/{account}/workers/scripts/{name}. Omit --initial after the initial SQLite class migration. This packages code and bindings, not stored data or DNS. Keep Cloudflare Access in front of the target and check issuer key retrieval and origin restrictions. Do not assume a local deployment supplies GitHub identity.

Before cutover, verify the specific target's compiled Wasm modules, Durable Object RPC, getByName, SQLite transactionSync, synchronous storage.kv and any R2 binding. In a synthetic company run the same cases as test.mjs, including denied requests, restore, duplicate rejection, two competing saves and restart readback. Compare the module digests and verify authenticated browser preview and reload. Miniflare exercises workerd locally. It does not certify the Open Compute control plane.

## Worker capability inventory (source at PR #5, plus exact revision lookup)

| Capability | Existing browser REST | Dedicated MCP audience |
|---|---|---|
| Workspace status / legal company metadata | GET /company | workspace_status (limited) |
| Forecast preview | POST /preview | preview_scenario (stateless) |
| Scenario summaries and latest saved revision | GET /scenarios, GET /scenarios/{id} | list_scenarios, read_scenario |
| Exact stored revision | GET /scenarios/{id}/revisions/{version} | read_scenario_revision |
| Create/update planning scenario | POST /scenarios/{id}, expectedRevision CAS | Reader unchanged; optional isolated `save_draft_scenario` writer only for `draft_` planning IDs |
| Ownership projection | POST /ownership/preview (supplied active rows) | ownership_summary (imported summary only, no holders; no source means unavailable) |
| Company register | GET /register; POST /register with six validated operations | company_records (counts and deadline summaries only) |
| Records and historical migration receipt | GET /records, GET /migration | No dedicated tool; avoid broad exposure of source records |
| Snapshot restore / source export | POST /migration only in import mode; offline exporter, explicitly bound R2 optional | No tool; migration is operator-only |
| Full stakeholder/share certificates, issuance, options, SAFE, notes, settings, access, documents/eSign, fundraise, billing, multi-company switching | Legacy UI/Prisma modules, not mounted on Worker | Unavailable |
| Generalized artifact write/delete, tenant/grant administration, complete register history, audit export | No qualified Worker CRUD contract | Unavailable |

All routes above are under /api/captable/v1. A browser admin is not the same authority as an MCP reader; separate dedicated audiences must not be combined. Existing company config is one deployment per legal entity, not a multi-company authorizer. DO SQLite is live state; optional R2 snapshot and offline IotaDB/Postgres adapters are not live fallback stores. Clean deployment must leave import unused and data out of Git. A separately enabled planning-draft writer uses a distinct verified exclusive Access audience and immutable subject allowlist, delegates to the existing revision-CAS planning path, and excludes share issuance, ownership changes, grants, records administration and migration. The current MCP reader retains its original read-only authority. A user-facing production connection still requires approved Access identity/client and per-company namespace plus signed-in end-to-end verification, not simply a shared CRM key.

### Revision extension verification

`node --test revision.test.mjs` exercises real local in-memory SQLite and the production MCP dispatcher with a synthetic injected forecast callback. Four tests passed under Node 24: exact historical retrieval beyond 20, isolated company stores and mode refusal, invalid/corrupt row rejection, MCP argument validation and errors. The full original Worker adds signed audience cases and real Rust Wasm forecast equivalence to the existing Miniflare suite; those updated tests have not been executed in this environment (no current built Wasm/Miniflare cache). No live calls, record writes or migrations occurred.

### Optional dedicated draft writer (source candidate; disabled by default)

The example configuration leaves `MCP_DRAFT_ENABLED=false`, `MCP_DRAFT_AUD=""` and `MCP_DRAFT_SUBJECTS=""`. Enabling requires live mode, a distinct Access audience unequal to the browser and existing MCP reader audiences, an exclusive signed audience claim, the existing admin email check and an explicit immutable verified Access subject allowlist. The caller cannot choose an actor or company in tool arguments. A dedicated writer sees only `save_draft_scenario`; existing reader sees seven read/preview tools and cannot mutate. Browser routes continue to require browser audience. No shared machine or CRM token is authorized.

The writer accepts exactly scenarioId (prefix `draft_`), expectedRevision (safe nonnegative integer below maximum), and plan (object validated by the existing Rust input/forecast engine, configured company currency required). Prefix is an explicit planning naming boundary, not a new legal-record type or store; the API writes an immutable revision in the existing company DO through its existing CAS. The same browser planning page can inspect the draft. Stale expected revision refuses; no delete, share issue, ownership change, filing, payment, register, role, import or generic mutation tool exists. The tool is not an idempotent replay contract: on a lost response retrieve the exact revision through the separately authorized reader before retrying.

Local verification on Node 24: `node --test revision.test.mjs draft.test.mjs` passed 8/8 (four new default-off authority, strict arguments, exact delegation/actor and MCP permission/role tests plus four earlier real SQLite revision tests). The draft tests use a synthetic CAS spy, not the real Durable Object. The extended Miniflare signed JWT and real CAS/forecast test was added to the ordinary suite but was not executed because current Wasm/Miniflare build dependencies are unavailable in this executor. Do not enable a production grant based on these source-local tests; full signed Access and isolated Worker tests plus reviewed per-company identity configuration are required.
