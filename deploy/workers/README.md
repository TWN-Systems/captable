# CapTable planning on Workers

The Worker builds the original dashboard layout, navigation, command menu, mobile drawer, logo, fonts, FinanceWorkspace and RecordsPanel from the repository, with connected company workspace pages described below. It uses a verified Access identity in place of NextAuth. SQLite Durable Objects hold forecasts, company register and typed planning/evidence records; an optional private R2 binding stores room documents. The base company remains unchanged, and separately owner-scoped company creation is opt-in. The Worker records authorized historical securities evidence in a separate reconciled journal, supports authenticated document consent receipts, an invitation/membership directory, company and personal settings, targeted updates and an optional Stripe adapter. It does not execute securities trades, legal filings or automatically prove legal eligibility, external settlement or signature enforceability. No email is sent. Source changes below require reviewed rollout; they are not claims about a currently deployed version.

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

By default use one legacy company per Worker, with dedicated Access audiences and a BOOKS namespace. The optional additional-company directory below allows new owner-scoped books under the same deployment; each has independent immutable metadata, verified-subject membership and DO identity. In the ignored wrangler.jsonc set CAPTABLE_HOST to the exact hostname, ACCESS_ISSUER to the team HTTPS origin, ACCESS_AUD to the dedicated app audience, and CAPTABLE_ADMINS to the comma-separated verified emails of approved administrators. Require GitHub at Access. Never share a CRM audience. Use COMPANY_ID from Prisma, COMPANY_NAME and CURRENCY. Keep direct public previews off. The placement hint is Oceania.

- MODE preview with COMPANY_ID unassigned allows planning previews, supplies an empty planning view and rejects saves. It does not represent a verified empty source.
- MODE import allows a single complete snapshot into an empty object. Only deploy after mapping the legal company. Planning saves are locked.
- MODE live enables revision creation. For a legacy import, first verify the company, counts, share totals, history and forecast outputs. Disable the import binding. Never repoint the legacy COMPANY_ID at a different company; use a separate owner-scoped book or separate deployment.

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

## Planning/MCP capability inventory (historical route set, supplemented by the connected dashboard APIs below)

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
| Stakeholder directory, proposed share/option records, SAFE/note/investment drafts, updates and private room metadata/documents, personal preferences and owner-scoped extra companies | Connected through the workspace REST APIs below (files require DOCUMENTS; additional company creation opt-in) | No expanded module tools; legacy planning reader unchanged |
| Actual issuance/ownership transfer, executed signature, external invitations and role grants, provider billing | Not enabled; draft/record or authoritative config views are not final actions | Unavailable |
| Private room append/read and workspace audit export | Connected REST/R2 under the company and room scope; no generic deletion or grant authority | Unavailable |

All routes above are under /api/captable/v1. A browser admin is not the same authority as an MCP reader; separate dedicated audiences must not be combined. The legacy MCP authorization is one configured company per deployment; the new browser REST directory provides explicit separately owned additional-company authorization, not a shared MCP grant. DO SQLite is live state; optional R2 snapshot and offline IotaDB/Postgres adapters are not live fallback stores. Clean deployment must leave import unused and data out of Git. A separately enabled planning-draft writer uses a distinct verified exclusive Access audience and immutable subject allowlist, delegates to the existing revision-CAS planning path, and excludes share issuance, ownership changes, grants, records administration and migration. The current MCP reader retains its original read-only authority. A user-facing production connection still requires approved Access identity/client and per-company namespace plus signed-in end-to-end verification, not simply a shared CRM key.

### Revision extension verification (historical checkpoint; superseded by latest full qualification below)

`node --test revision.test.mjs` exercises real local in-memory SQLite and the production MCP dispatcher with a synthetic injected forecast callback. Four tests passed under Node 24: exact historical retrieval beyond 20, isolated company stores and mode refusal, invalid/corrupt row rejection, MCP argument validation and errors. The full original Worker adds signed audience cases and real Rust Wasm forecast equivalence to the existing Miniflare suite; those updated tests have not been executed in this environment (no current built Wasm/Miniflare cache). No live calls, record writes or migrations occurred.

### Optional dedicated draft writer (source candidate; disabled by default)

The example configuration leaves `MCP_DRAFT_ENABLED=false`, `MCP_DRAFT_AUD=""` and `MCP_DRAFT_SUBJECTS=""`. Enabling requires live mode, a distinct Access audience unequal to the browser and existing MCP reader audiences, an exclusive signed audience claim, the existing admin email check and an explicit immutable verified Access subject allowlist. The caller cannot choose an actor or company in tool arguments. A dedicated writer sees only `save_draft_scenario`; existing reader sees eight read/preview tools and cannot mutate. Browser routes continue to require browser audience. No shared machine or CRM token is authorized.

The writer accepts exactly scenarioId (prefix `draft_`), expectedRevision (safe nonnegative integer below maximum), and plan (object validated by the existing Rust input/forecast engine, configured company currency required). Prefix is an explicit planning naming boundary, not a new legal-record type or store; the API writes an immutable revision in the existing company DO through its existing CAS. The same browser planning page can inspect the draft. Stale expected revision refuses; no delete, share issue, ownership change, filing, payment, register, role, import or generic mutation tool exists. The tool is not an idempotent replay contract: on a lost response retrieve the exact revision through the separately authorized reader before retrying.

Historical local verification on Node 24: `node --test revision.test.mjs draft.test.mjs` passed 8/8 (four new default-off authority, strict arguments, exact delegation/actor and MCP permission/role tests plus four earlier real SQLite revision tests). The draft tests use a synthetic CAS spy, not the real Durable Object. The extended Miniflare signed JWT and real CAS/forecast test was added to the ordinary suite but was not executed because current Wasm/Miniflare build dependencies are unavailable in this executor. Do not enable a production grant based on these source-local tests; full signed Access and isolated Worker tests plus reviewed per-company identity configuration are required.

## Optional typed monthly cash provenance (preview only)

The existing `FinancePlan` and forecast/draft save routes remain unchanged. The Rust companion `captable_edge::forecast_with_provenance(authorized_company_id, raw)` and `evaluate(..., "forecast_with_provenance", ...)` admit an explicit `{"plan":...,"evidence":...}` object. The separately authenticated existing browser administrator can POST it to `/api/captable/v1/preview/provenance` (same-origin JSON) and the existing read-only MCP audience can call `preview_evidenced_scenario`. Live mode and assigned company required. No DO write/read, ledger/source fetch, migration, or ownership operation is associated with this preview. Draft writer has no such grant or new tool. Source-only candidate; no deploy.

Evidence manifest contains company_id, currency, and up to 256 positive cash lines under the pre-existing 128 KiB body limit. Every line includes plan month, currency, flow (receipts/payments/other_funding), classification (modeled/committed/settled), exact decimal amount, primary source {company_id,kind,id,revision}, and optional linked_source of the same shape. IDs and revision values are bounded opaque ASCII letters/digits/underscore/hyphen, not URLs, record payloads, credentials or notes. All source company IDs must equal the externally authorized company, and all periods/currencies must match the actual plan. Reuses the native finance engine for checked cents and plan validation; every monthly cash field must exactly equal its evidence line sum. This covers monthly cash lines only, **not** opening cash, valuation or proposed equity terms.

Source combinations are explicit:
- modeled: assumption; invoice/CRM opportunity for receipts; provider invoice for payments; non-equity funding agreement for other funding.
- committed: invoice, provider invoice or non-equity funding agreement for corresponding flow.
- settled: distinct settlement primary and matching linked invoice, provider invoice or non-equity funding agreement. Distinct partial settlement IDs may reference the same exact invoice revision. Repeated primary source (even different revision), conflicting linked revisions and a linked invoice that is itself included as a primary cash line are refused. A source with split allocations or residual-plus-collected invoice requires an authoritative amount-bound allocation contract first; do not double count face value plus settlements.

The admission response labels `shape_and_arithmetic_only`, returns exact classified totals separately, `source_authority_verified:false` and `settlement_verified:false`. All supplied source identities, classification and link semantics remain asserted by the caller. No legal identity, invoice amount/recognition, repayment, bank settlement, completeness, current balance or ownership claim is validated. All categories enter the conditional cash forecast; modeled and committed are not cash already collected. No historical source lookup or persistent authority proof. A separate reviewed source-reconciliation layer is required for production imports and evidence-linked draft saves; this API adds neither.

### Verification (historical checkpoint)

Native source-local harness (existing direct serde 1.0.230/serde_json 1.0.157, regenerated cached lock using proc-macro2 1.0.109 and syn 3.0.10 rather than shipped 1.0.113/3.0.12; Wasm not compiled) passed **32/32** tests, six new provenance groups: exact partial payments and separate classified totals; foreign/unassigned company including linked scope; duplicate/conflicting refs and invoice double count; exact totals/period/currency/decimal rejection; unsupported source kind, malformed link and unexpected fields; byte and independent line limits. Existing 26 financial tests unchanged. Actual local Node24 MCP dispatcher and prior synthetic SQLite/CAS tests 9/9; additionally actual Rust native evaluation via a local child process through the MCP dispatcher executed 2/2 positive scoped partial receipts and mismatched scope with no DO call. Existing full Miniflare signed audience, real Wasm and no-save test was added but not executed on this executor. No real data or live grants.

## Connecting actual MCP clients

Use the company's exact protected HTTPS URL plus `/mcp`. Cloudflare Access must enable Managed OAuth on that dedicated path application, not bypass authentication. The Worker accepts only the independently verified Access assertion, an exact audience, and an allowed administrator; combined audiences and an identical browser/reader audience are refused. Use the dedicated read audience for ordinary agents. Enable the separate draft audience only if the explicitly approved immutable-subject grant is needed; no share issuance or register mutation is offered through MCP.

- Claude custom connectors: select OAuth and automatic registration. The provider must permit the exact documented callback `https://claude.ai/api/mcp/auth_callback` ([Claude instructions](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)).
- Codex: configure `mcp_oauth_callback_port` in `~/.codex/config.toml` to the **specific** port allowed by the Access app; do not enable arbitrary loopback redirects just to work around an ephemeral port. Run `codex mcp add captable --url https://<approved-host>/mcp` then `codex mcp login captable`. See [Codex callback settings](https://github.com/openai/codex/blob/main/codex-rs/config/src/config_toml.rs).
- ChatGPT custom connectors: register the actual callback corresponding to the issuer metadata. The stable callback `https://chatgpt.com/connector_platform_oauth_redirect` requires RFC 9207 issuer identification; for an issuer lacking it, allow only the callback ID instantiated for that specific registration, per [OpenAI's authentication guide](https://developers.openai.com/plugins/build/auth).

A correct unauthenticated MCP POST returns 401 with an RFC 9728 `WWW-Authenticate` resource metadata URL. Fetch that metadata and its authorization server metadata; verify the server has PKCE S256 and the intended registration mechanism. This checks discovery only, not successful OAuth login. Complete the user authorization in the selected client, then check initialize, list tools, and call `workspace_status` before claiming the client works. Do not paste access tokens or company records into Git, shell history or issues.

The test suite now uses the pinned official MCP SDK's Streamable HTTP client against the bundled Worker, verifies Access-compatible RS256 JWTs, tests separate read and optional draft writer audiences, performs forecast preview and revision-CAS write with synthetic inputs, and reads back the exact immutable revision after restarting the Workerd sandbox against the same SQLite Durable Object persistence directory. This is a local client+Worker test, not a hosted OAuth login or a production ownership change.

## Connected company workspace dashboard

The Worker now mounts the actual dashboard routes for stakeholders, share classes, equity plans, share and option preparation, transactions, SAFEs, convertible notes, investments, data rooms, e-sign preparation, updates, reports, audits, internal work, team/company/notifications/billing/profile settings and Australian employee equity. The former generic disabled/placeholder routes have been replaced by company-scoped record views. Planning/evidence records are **not** issuance, ownership, contract execution, legal filing or reconciled cash. The imported ownership projection remains separate, and reports distinguish draft counts from source snapshot availability and reconciliation.

The JSON API is `GET/POST /api/captable/v1/workspace/{kind}`. GET returns records and the server-side field schema. POST accepts exactly:

- `{"op":"create","fields":{...}}`
- `{"op":"update","id":"...","expectedRevision":1,"fields":{...}}`
- `{"op":"archive","id":"...","expectedRevision":1}`

The server validates types, permitted fields and references to records in the selected company. Stale revisions refuse; archive preserves audit history and refuses referenced records. Reports and audits are GET-only. Profile and notification preferences are scoped to the verified subject. The generic workspace draft records are retained separately; actual updates use the published-revision API, e-sign uses authenticated document consent, membership uses the directory invitation flow, and billing has an optional Stripe adapter. No external email or legal securities execution occurs. Team settings expose the actual current member's role; do not treat them as a new Access-policy authority.

Private room metadata is functional without an R2 binding. To enable actual private document upload/download, provision a dedicated private R2 bucket and add a `DOCUMENTS` binding in the ignored real deployment config:

    "r2_buckets": [{"binding":"DOCUMENTS","bucket_name":"<private-bucket>"}]

Do not enable r2.dev or a public custom domain. `GET/POST /api/captable/v1/workspace/data-rooms/{room-id}/files`, `GET .../files/{file-id}` use the authenticated company and existing room, a server-generated file ID, bounded upload, SHA-256, readback and an appended audit event. Upload POST is same-origin application/octet-stream with URI-encoded X-File-Name and stable X-Request-ID (UUID). Before R2 PUT, the company DO reserves file identity, name, size, digest and actor-scoped request ID. Conditional PUT (If-None-Match: *) never overwrites existing bytes; the Worker reads and hashes exact bounded bytes, then atomically marks committed metadata and appends one audit event. List and download derive only from committed metadata joined to the matching audit receipt, never raw R2 listings or custom metadata. Download rechecks exact length and SHA-256 before returning attachment bytes. On interruption, pending/orphan objects are retained and invisible until exact replay succeeds; a mismatched object returns 503 without overwrite or delete. A changed payload under the same request ID returns 409. Existing objects without a committed metadata receipt are not implicitly adopted. Retention/deletion/archive for rooms with attached storage must be designed separately; room archive is refused while the bucket is bound.

### True additional company workspaces

Enable `ALLOW_COMPANY_CREATION=true` only in reviewed deployments whose administrators may create separate legal-company workspaces. The example defaults false. `GET /api/captable/v1/companies` returns the legacy company and the authenticated subject's additional memberships; POST accepts exactly op=create, requestId (client-generated UUID), name, country, currency (AUD or USD). The directory transaction reserves the server-generated company UUID and one explicit owner membership, together with the actor-scoped request ID, canonical payload fingerprint and pending state. The book is configured with immutable identity/country/currency before the directory marks the reservation ready. Pending companies are not listed/selectable; exact retries across interruption or lost response resume the same book and return the same result. Changed payload with the same request ID returns 409; a deliberately new request ID may create a distinct company even with the same name. No caller can select another company ID or owner. Existing directory entries with no reservation retain their member access. All secondary API calls under `/api/captable/v1/company/{uuid}/{existing-path}` check exact membership first; unauthorized IDs return 404. The browser selector performs full navigation to a selected company path, so each page resets its query cache. The browser persists company and file request IDs and their submitted intent in identity-scoped sessionStorage before the request, retains them across network failure/reload, clears them on successful receipt and requires an explicitly different request to start afresh. Uploaded file bytes are not stored in browser session storage; reselect the same file for a pending upload. The existing legacy route and book identity are unchanged. Current MCP remains bound to the legacy company and refuses secondary-browser paths. Additional memberships require explicit owner invitation and verified recipient acceptance; no implicit company grants.

### Compatibility and rollout

The existing class and v1 SQLite migration are unchanged. Existing `revisions`, `company_register` and snapshot KV key `source` are preserved exactly. New `workspace_records`, `workspace_audit`, index, directory tables, company creation reservations, document receipt table and immutable new-company KV metadata are additive; existing books are not reset. Preserve the deployed BOOKS namespace, COMPANY_ID, Access issuer/audiences, administrator settings and exact private custom domain. Do not create a replacement namespace to deploy this upgrade. Keep draft MCP authority default-off unless separately reviewed. Create/attach private DOCUMENTS only if authorized; omitted binding truthfully disables document file operations. Do not auto-import any data.

Build and qualify from a clean checkout with pinned Cargo and npm locks:

    npm ci
    npm ci --prefix gui --ignore-scripts
    npm test
    npx playwright install chromium
    npm run test:browser
    npx wrangler deploy --dry-run -c wrangler.jsonc

`CHROMIUM_EXECUTABLE=/path/to/chromium` may select an existing Chromium. The browser tests use synthetic signed JWT and Workerd requests, never a production session. The real provider configuration change requires explicit approval. Preserve the previous Worker version and current bindings, upload a version without dispatching production traffic, verify module hashes/config and private test namespace, then deploy only after sign-off. Roll back by selecting the previous known Worker version and retaining the same DO and R2 state; additive tables remain inaccessible to the old code but should not be deleted. Freeze edits during rollback/cutover to prevent divergent writes. A version rollback does not reverse business data; use independent back-up/recovery procedures rather than deleting storage. Additional company records created after the newer version are not exposed by the older route, so retain them and re-enable a compatible version before further edits.

No actual production ownership, issuer, employee record, contract, payment, tenant, credential or file was changed in this qualification.

Latest qualification: exact Cargo lock native tests 32/32; compiled Rust/Wasm with locked npm dependencies; 22/22 Workerd/SQLite/R2/MCP test groups; real Chromium 22/22 complained-about routes, durable UI stakeholder save/reload/audit and owner-scoped create/select/cache isolation. Actual OAuth provider login remains separate from synthetic signed Access-compatible assertions. Final Wrangler dry run passed. No production deployment was performed.

Pre-release hardening qualification: native Rust 32/32 with original lockfile; real compiled Workerd suite 24/24, including durable company reservation/setup rejection/restart/concurrent and lost-response replay, R2 PUT-before-receipt invisibility/restart/concurrent exact replay, single audit, changed payload rejection, actor separation and same-size tamper rejection despite spoofed R2 metadata. Real Chromium still rendered all 22 routes and verified server-committed responses deliberately dropped, then page reload and same request ID retry restored exactly one company and one file. No production authorization or provider mutation occurred. Rollback is code-only: retaining existing storage is not a substitute for independently tested data recovery. Generic legacy workspace record-create API remains unchanged.

## Integrated platform modules

- [Recorded securities register](SECURITIES_REGISTER.md): exact integer holdings from evidence-backed history; flag disabled by default.
- Fundraising register: evidence-backed SAFEs, convertible notes and investments, opt-in FUNDRAISING_REGISTER_WRITES; no external financing or security issuance.
- [Authenticated document signing and private index](ESIGN-WORKER.md): exact committed R2 digest, consent and audit, no external delivery.
- [Company and personal settings](PROFILE_SETTINGS.md), [published company updates](COMPANY_UPDATES.md), owner-granted team memberships, personal inbox preferences.
- [Optional Stripe billing and receiving-account provider](BILLING.md): explicit private configuration; default off. Tests use synthetic provider adapter only.
- [Scoped MCP workspace](MCP-WORKSPACE.md): distinct read/draft audiences; owner-issued explicit grant; default off. Real read-only legacy MCP remains unchanged.
- [Optional Opsfold internal view](INTERNAL_DATA.md): exact company-mapped private upstream; default not configured.

Additive tables retain all previous source data, revisions and legacy register. The existing BOOKS namespace/class and migration v1 must remain unchanged. DOCUMENTS must be a dedicated private R2 bucket when enabled; release version rollback is code-only and does not undo journal, membership, R2 or billing state. Separate provider configuration and rollout approval are required. No production records or provider changes are made by the local qualification.
