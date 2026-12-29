# Scoped CapTable MCP and developer access

This lane adds independent application grants to the existing Cloudflare Access authentication. It is default-off, adds no public ingress, and does not mint plaintext API keys. A verified owner may enable or revoke their **own** company grant under Settings → Developer. The credential remains the signed Access-issued JWT; application permissions are checked separately on each tool invocation. Current base-company administrators remain the existing Access admin allowlist. Additional companies require the verified subject's current directory owner membership; no explicit company identifier supplied by the client creates membership.

## Configure in a sandbox first

Create distinct Access applications for the exact paths `/mcp/workspace` (reader) and `/mcp/workspace-draft` (draft writer, optional); configure their OAuth client registration and authentication callback policies for the actual MCP client used. Do not replace the existing browser, legacy MCP reader or legacy forecast draft audiences. Scope each Access application to the appropriate verified operators. Set `MCP_WORKSPACE_ENABLED=true`, `MCP_WORKSPACE_READ_AUD` and optionally `MCP_WORKSPACE_DRAFT_AUD` to their distinct audience IDs. A shared or malformed audience configuration fails closed. Existing `ACCESS_AUD`, `MCP_AUD` and `MCP_DRAFT_AUD` are reserved; the old clients retain the existing tool catalogue.

No production provider application, redirect policy, live token, customer record, or hosted route has been modified. Actual Claude/Codex OAuth login is not qualified by local signed-JWT tests.

Navigate to `/company/settings/developer` or the new company's corresponding settings route. The page shows exact company ID, endpoint addresses, provider configuration presence and current grant revision. Save only the intended capabilities. Revoking both disables new calls using already-issued Access JWTs. Application grants are scoped per verified subject and company, stored in the existing BOOKS namespace as additive SQLite tables. An old code rollback does not roll back those grants; these new endpoints are absent from older code.

Use the actual MCP client with the saved endpoint and companyId (the selected company's Developer page displays it). The client must complete the configured Access login. All selected-company calls require that companyId; no default tenant fallback. Tool schemas refuse unknown operations, extra fields, malformed identifiers and oversized requests.

## Tools qualified against the bundled Worker

Read endpoint: status; scenario list, exact scenario/revision; officer/identifier counts and obligation status; imported ownership by share class; private workspace module reads (stakeholders, share classes, equity plan/securities/fundraising drafts, data rooms, signature drafts, updates, internal tasks); committed document receipt listing; planning reports; audit event listing; Australian employee equity draft counts. No direct stakeholder contact email, signature recipient email, file bytes, billing transaction, invitation, or external send is returned or triggered. Underlying legacy financial summaries remain explicitly imported/draft. A separate actual-ledger read adapter may be enabled only after the authoritative securities ledger ships; it is not advertised otherwise.

Draft endpoint: `create_workspace_draft`, `update_workspace_draft` for internal task/company update drafts only. A client supplies a stable UUID requestId, caller-asserted evidence reference and exact fields; update also requires ID and expectedRevision. The actor must own the draft's original MCP receipt. Exact create/update retries return the original result; changed payload under the same request ID is rejected. The existing workspace validator, row/audit and immutable request receipt share one SQLite transaction. The evidence reference is caller-asserted, not independently verified. No financial posting, securities mutation, signature, member grant, billing mutation or delivery tool is in the catalogue.

## Test and integrate

Run after the pinned Worker native/Wasm and frontend bundle build:
```sh
node --test test.mjs revision.test.mjs draft.test.mjs provenance.test.mjs
CHROMIUM_EXECUTABLE=/path/to/chromium node --test mcp-workspace.test.mjs
```

The tests use actual MCP SDK Streamable HTTP, real Workerd SQLite Durable Objects and private R2 with synthetic signed Access assertions, and a real Chromium browser grant/save/reload/revoke. They check wrong/multi-audience refusals, dedicated preview default off, selected-company owner membership, cross-company denial, receipt visibility, idempotency, concurrency, revision CAS, source evidence recording, restart and revocation. No production identity or external contact used.

The additional scope must not bypass the team/RBAC changes: base company remains existing admin boundary, secondary company resolution must check active owner membership on every call, and browser grants are exclusively self-issued within an owner-authorized selected company. The optional `readSecuritiesRegister` callback in `serveWorkspaceMcp` must use the same selected-company stub and return aggregate counts/reconciliation only; set the final boolean only once mounted and qualified. Team, profile, eSign, billing provider reads require separately approved least-privilege, explicit adapters and tests; they are not pretend tools in this slice.
