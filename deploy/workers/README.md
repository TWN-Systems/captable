# CapTable planning on Workers

This Worker bundles the original FinanceWorkspace component from the Next.js dashboard. Its query adapter calls Rust/Wasm forecasts and SQLite Durable Objects. Both the overview and funding routes support previews. The company records and ownership routes display imported projections only. The legacy application remains authoritative for the other modules.

## Reproduce

Run from deploy/workers with Node 24, Rust and wasm-bindgen-cli 0.2.131.

    rustup target add wasm32-unknown-unknown
    cargo install --locked wasm-bindgen-cli --version 0.2.131
    npm ci
    npm install --prefix gui --ignore-scripts
    npm test
    npx wrangler deploy --dry-run -c wrangler.example.jsonc

The native captable-edge crate exposes forecast(plan_json) and ownership(authorized_company_id, shares_json) to Nexus without compiling Wasm dependencies. Finance calculations use the original finance-engine/src/lib.rs directly. The caller remains responsible for resolving the authorised company.

## Access and storage

Use one Worker, Access audience and BOOKS namespace per legal company. In the ignored wrangler.jsonc set CAPTABLE_HOST to the exact hostname, ACCESS_ISSUER to the team HTTPS origin, ACCESS_AUD to the dedicated app audience, and CAPTABLE_ADMINS to the comma-separated verified emails of approved administrators. Require GitHub at Access. Never share a CRM audience. Use COMPANY_ID from Prisma, COMPANY_NAME and CURRENCY. Keep direct public previews off. The placement hint is Oceania.

- MODE preview with COMPANY_ID unassigned allows planning previews, supplies an empty planning view and rejects saves. It does not represent a verified empty source.
- MODE import allows a single complete snapshot into an empty object. Only deploy after mapping the legal company. Planning saves are locked.
- MODE live enables revision creation. Use only after independently verifying the imported company, counts, share totals, history and forecast outputs. Disable the import binding. Never reuse an existing company deployment for a different company.

## Data migration

Keep a full backup of the source and stop legacy edits during the final export. Run export.py inside the source network using read-only PostgreSQL access via the existing libpq service environment. Use an absolute private output path outside the repo. Requires Python 3 and psql.

    python3 export.py COMPANY_ID /private/company.json --plans /srv/captable/local/finance-plans

For an existing IotaDB JSON snapshot in durable RESP row captable:v1:COMPANY_ID, use the following command with a local redis-cli and IOTADB_RESP_PORT (default 6379).

    python3 export.py COMPANY_ID /private/company.json --iotadb

These are source adapters. Durable Objects hold live state. The exporter selects company metadata, Share projection, record summaries and planning revisions. It excludes bank details, full officer files, tax values, shareholder contact details, documents, options, SAFEs, user accounts and memberships. Do not retire the original store. Confirm the source plan directory, even when no revisions are present. The snapshot size limit is 128 KiB. Oversized inputs require a separate migration. Do not split them across imports.

From an authenticated administrator on the same origin, POST the JSON to /api/captable/v1/migration with application/json. Alternatively bind a private R2 bucket as SNAPSHOTS, put the export at captable/v1/COMPANY_ID.json and POST {"from":"r2"} instead. No arbitrary bucket or key is accepted. GET the same endpoint for the receipt. The transaction checks company IDs, positive quantities, unique certificates, consecutive revisions and exact readback. New revisions use the verified Access subject. History returns the latest 20 while SQLite retains all revisions. On mismatch keep the source primary and preserve both copies.

## Open Compute

Cloudflare is the current host. For the future Open Compute v4 control API, package the same module Worker and compiled Wasm without changing the application or using the legacy container. Use a target-specific config in plain JSON. On an empty target only:

    node portable.mjs wrangler.jsonc --initial

The ignored build directory contains upload.bin, content-type.txt and sha256.json. Use the target's authenticated v4 deployment client to PUT the multipart body with that Content-Type to /client/v4/accounts/{account}/workers/scripts/{name}. Omit --initial after the initial SQLite class migration. This packages code and bindings, not stored data or DNS. Keep Cloudflare Access in front of the target and check issuer key retrieval and origin restrictions. Do not assume a local deployment supplies GitHub identity.

Before cutover, verify the specific target's compiled Wasm modules, Durable Object RPC, getByName, SQLite transactionSync, synchronous storage.kv and any R2 binding. In a synthetic company run the same cases as test.mjs, including denied requests, restore, duplicate rejection, two competing saves and restart readback. Compare the module digests and verify authenticated browser preview and reload. Miniflare exercises workerd locally. It does not certify the Open Compute control plane.
