# CapTable planning on Workers

The Worker builds the original dashboard layout, navigation, command menu, mobile drawer, logo, fonts, FinanceWorkspace and RecordsPanel from the repository. It uses an Access identity in place of NextAuth. The isolated SQLite Durable Object holds forecasts and the company register. The original Cap table page is itself a work-in-progress screen. Stakeholder and securities administration, document workflows, billing and multiple companies are not available on this deployment. No user management or email sending is enabled.

## Clean deployment

Start a new company using an unused COMPANY_ID, MODE live, COMPANY_NAME, COUNTRY and CURRENCY. Do not enable the import route or attach historical snapshots. The clean TWN Group deployment uses AU and AUD. The company register uses the existing validation schemas and records actor subject and timestamp on change. Local register records are distinct from legacy summary imports.

The read-only /mcp endpoint requires a separate GitHub Access OAuth application with its own MCP_AUD and the same restricted administrator list. It offers workspace_status, list_scenarios, read_scenario, read_scenario_revision, preview_scenario, preview_evidenced_scenario, ownership_summary and company_records. The last tool supplies counts and deadline summaries, excluding officer details and identifier values. Browser JWTs and CRM audiences are rejected. Test with a dedicated authorised client and never commit credentials.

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
| Forecast preview | POST /preview; POST /preview/provenance (live mode, typed metadata only) | preview_scenario; preview_evidenced_scenario (stateless) |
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

The example configuration leaves `MCP_DRAFT_ENABLED=false`, `MCP_DRAFT_AUD=""` and `MCP_DRAFT_SUBJECTS=""`. Enabling requires live mode, a distinct Access audience unequal to the browser and existing MCP reader audiences, an exclusive signed audience claim, the existing admin email check and an explicit immutable verified Access subject allowlist. The caller cannot choose an actor or company in tool arguments. A dedicated writer sees only `save_draft_scenario`; existing reader sees eight read/preview tools and cannot mutate. Browser routes continue to require browser audience. No shared machine or CRM token is authorized.

The writer accepts exactly scenarioId (prefix `draft_`), expectedRevision (safe nonnegative integer below maximum), and plan (object validated by the existing Rust input/forecast engine, configured company currency required). Prefix is an explicit planning naming boundary, not a new legal-record type or store; the API writes an immutable revision in the existing company DO through its existing CAS. The same browser planning page can inspect the draft. Stale expected revision refuses; no delete, share issue, ownership change, filing, payment, register, role, import or generic mutation tool exists. The tool is not an idempotent replay contract: on a lost response retrieve the exact revision through the separately authorized reader before retrying.

Local verification on Node 24: `node --test revision.test.mjs draft.test.mjs` passed 8/8 (four new default-off authority, strict arguments, exact delegation/actor and MCP permission/role tests plus four earlier real SQLite revision tests). The draft tests use a synthetic CAS spy, not the real Durable Object. The extended Miniflare signed JWT and real CAS/forecast test was added to the ordinary suite but was not executed because current Wasm/Miniflare build dependencies are unavailable in this executor. Do not enable a production grant based on these source-local tests; full signed Access and isolated Worker tests plus reviewed per-company identity configuration are required.

## Optional typed monthly cash provenance (preview only)

The existing `FinancePlan` and forecast/draft save routes remain unchanged. The Rust companion `captable_edge::forecast_with_provenance(authorized_company_id, raw)` and `evaluate(..., "forecast_with_provenance", ...)` admit an explicit `{"plan":...,"evidence":...}` object. The separately authenticated existing browser administrator can POST it to `/api/captable/v1/preview/provenance` (same-origin JSON) and the existing read-only MCP audience can call `preview_evidenced_scenario`. Live mode and assigned company required. No DO write/read, ledger/source fetch, migration, or ownership operation is associated with this preview. Draft writer has no such grant or new tool. Source-only candidate; no deploy.

Evidence manifest contains company_id, currency, and up to 256 positive cash lines under the pre-existing 128 KiB body limit. Every line includes plan month, currency, flow (receipts/payments/other_funding), classification (modeled/committed/settled), exact decimal amount, primary source {company_id,kind,id,revision}, and optional linked_source of the same shape. IDs and revision values are bounded opaque ASCII letters/digits/underscore/hyphen, not URLs, record payloads, credentials or notes. All source company IDs must equal the externally authorized company, and all periods/currencies must match the actual plan. Reuses the native finance engine for checked cents and plan validation; every monthly cash field must exactly equal its evidence line sum. This covers monthly cash lines only, **not** opening cash, valuation or proposed equity terms.

Source combinations are explicit:
- modeled: assumption; invoice/CRM opportunity for receipts; provider invoice for payments; non-equity funding agreement for other funding.
- committed: invoice, provider invoice or non-equity funding agreement for corresponding flow.
- settled: distinct settlement primary and matching linked invoice, provider invoice or non-equity funding agreement. Distinct partial settlement IDs may reference the same exact invoice revision. Repeated primary source (even different revision), conflicting linked revisions and a linked invoice that is itself included as a primary cash line are refused. A source with split allocations or residual-plus-collected invoice requires an authoritative amount-bound allocation contract first; do not double count face value plus settlements.

The admission response labels `shape_and_arithmetic_only`, returns exact classified totals separately, `source_authority_verified:false` and `settlement_verified:false`. All supplied source identities, classification and link semantics remain asserted by the caller. No legal identity, invoice amount/recognition, repayment, bank settlement, completeness, current balance or ownership claim is validated. All categories enter the conditional cash forecast; modeled and committed are not cash already collected. No historical source lookup or persistent authority proof. A separate reviewed source-reconciliation layer is required for production imports and evidence-linked draft saves; this API adds neither.

### Verification

Native source-local harness (existing direct serde 1.0.230/serde_json 1.0.157, regenerated cached lock using proc-macro2 1.0.109 and syn 3.0.10 rather than shipped 1.0.113/3.0.12; Wasm not compiled) passed **32/32** tests, six new provenance groups: exact partial payments and separate classified totals; foreign/unassigned company including linked scope; duplicate/conflicting refs and invoice double count; exact totals/period/currency/decimal rejection; unsupported source kind, malformed link and unexpected fields; byte and independent line limits. Existing 26 financial tests unchanged. Actual local Node24 MCP dispatcher and prior synthetic SQLite/CAS tests 9/9; additionally actual Rust native evaluation via a local child process through the MCP dispatcher executed 2/2 positive scoped partial receipts and mismatched scope with no DO call. Existing full Miniflare signed audience, real Wasm and no-save test was added but not executed on this executor. No real data or live grants.

## Connecting actual MCP clients

Use the company's exact protected HTTPS URL plus `/mcp`. Cloudflare Access must enable Managed OAuth on that dedicated path application, not bypass authentication. The Worker accepts only the independently verified Access assertion, an exact audience, and an allowed administrator; combined audiences and an identical browser/reader audience are refused. Use the dedicated read audience for ordinary agents. Enable the separate draft audience only if the explicitly approved immutable-subject grant is needed; no share issuance or register mutation is offered through MCP.

- Claude custom connectors: select OAuth and automatic registration. The provider must permit the exact documented callback `https://claude.ai/api/mcp/auth_callback` ([Claude instructions](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)).
- Codex: configure `mcp_oauth_callback_port` in `~/.codex/config.toml` to the **specific** port allowed by the Access app; do not enable arbitrary loopback redirects just to work around an ephemeral port. Run `codex mcp add captable --url https://<approved-host>/mcp` then `codex mcp login captable`. See [Codex callback settings](https://github.com/openai/codex/blob/main/codex-rs/config/src/config_toml.rs).
- ChatGPT custom connectors: register the actual callback corresponding to the issuer metadata. The stable callback `https://chatgpt.com/connector_platform_oauth_redirect` requires RFC 9207 issuer identification; for an issuer lacking it, allow only the callback ID instantiated for that specific registration, per [OpenAI's authentication guide](https://developers.openai.com/plugins/build/auth).

A correct unauthenticated MCP POST returns 401 with an RFC 9728 `WWW-Authenticate` resource metadata URL. Fetch that metadata and its authorization server metadata; verify the server has PKCE S256 and the intended registration mechanism. This checks discovery only, not successful OAuth login. Complete the user authorization in the selected client, then check initialize, list tools, and call `workspace_status` before claiming the client works. Do not paste access tokens or company records into Git, shell history or issues.

The test suite now uses the pinned official MCP SDK's Streamable HTTP client against the bundled Worker, verifies Access-compatible RS256 JWTs, tests separate read and optional draft writer audiences, performs forecast preview and revision-CAS write with synthetic inputs, and reads back the exact immutable revision after restarting the Workerd sandbox against the same SQLite Durable Object persistence directory. This is a local client+Worker test, not a hosted OAuth login or a production ownership change.
