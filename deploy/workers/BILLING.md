# CapTable Worker billing and bank accounts

This additive module ports the original Next.js billing routes (Products/Prices, Checkout, subscription status, Customer Portal and signed webhooks) into the Worker. It fixes the original customer-by-email fallback: the provider customer mapping is created once per authenticated company and billing mode in the existing SQLite Durable Object namespace. It does not manufacture a pricing catalogue or activate billing.

## Route integration

Add to `deploy/workers/worker.mjs`:

- Import `billingStore, billingConfigured, serveBilling, serveBillingWebhook, receivingConfigured, serveBankAccounts` from `./billing.mjs`.
- Add `CompanyBook.billing(command) { return billingStore(this.ctx.storage, command); }`. The existing class and namespace stay unchanged. The separate DO name is `captable:billing:v1:<base COMPANY_ID>`; never use the selected company UUID for this *directory*.
- In Worker handling, capture the deployment's `baseCompanyId = env.COMPANY_ID` before selected-company normalization, and create `ledger = () => env.BOOKS.getByName("captable:billing:v1:" + baseCompanyId)`.
- Before the browser/MCP principal path, dispatch **only** the exact `POST /api/captable/v1/billing/webhook` endpoint to `serveBillingWebhook(req, env, ledger)`. The module checks bound host, application/json, bounded raw bytes, HMAC-SHA256 signature with timestamp tolerance, Stripe event version/mode, and durable replay. Other methods on that exact route receive 405. Do not exempt wildcard API paths from Access. The provider ingress exception for this exact webhook must be explicitly approved and configured before hosted activation.
- After normal signed browser authentication, selected company membership, and path normalization, dispatch exact routes `billing`, `billing/checkout`, `billing/portal` to `serveBilling(req, env, {actor, role, ledger, route, companyPrefix})`. Here role is the authoritative selected-company role (legacy verified administrator uses `administrator`), route is the path relative to `/api/captable/v1/`, and companyPrefix is server-derived `/company` or `/company/<selected UUID>`. Billing is owner/administrator-only, not MCP or a generic workspace CRUD operation. Do not supply a company ID, customer ID, return URL, subscription ID, price type, actor, or role from client input.
- Likewise dispatch exact `bank-accounts`, `bank-accounts/manage` routes to `serveBankAccounts(req, env, {actor, role, route})`. These have the same verified browser boundary and separate optional provider configuration.
- Replace the false `billingConfigured` response field with `billingConfigured(env)` and optionally add `bankAccountsConfigured: receivingConfigured(env)`. No credentials or mapping are returned.
- Import `BillingPage` and `BankAccountsPage` from `gui/billing.jsx`. Render them for the settings/billing and settings/bank-accounts cases via `<BillingPage company={company}/>` and `<BankAccountsPage company={company}/>`. The existing bridge scopes the selected company. Keep browser query caches company-scoped and remount/switch boundaries as in the current hardened build.
- Add `billing.test.mjs` to Worker tests if desired. `billing-test-worker.mjs` is an isolated test fixture and **must not be deployed or imported by the production Worker**.

## Operator configuration - unset means disabled

Use the platform's encrypted secret custody and never commit keys, account mappings, customer IDs or company data. Only explicitly approved commercial products/Prices are exposed. Example configuration (names only):

| Binding | Purpose |
|---|---|
| `BILLING_ENABLED` | Explicit true to enable subscription settings |
| `BILLING_MODE` | sandbox or live; use an isolated Stripe sandbox first |
| `BILLING_LIVE_ENABLED` | Additional explicit true required in live mode |
| `STRIPE_API_KEY` | Restricted mode-scoped secret; Products/Prices read; Customers create/read; Checkout Sessions create/read; subscriptions/invoices read; Billing Portal Sessions create; charges read for risk resolution |
| `STRIPE_WEBHOOK_SECRET` | Signing secret of the exact endpoint in the same Stripe environment |
| `STRIPE_PRICE_IDS` | Comma-separated operator-approved recurring Stripe Price IDs; currency must match company, licensed per-unit plans only |
| `BANK_ACCOUNTS_ENABLED` | Explicit true to enable receiving-account view |
| `BANK_ACCOUNTS_LIVE_ENABLED` | Additional explicit true for live receiving-account access |
| `STRIPE_RECEIVING_API_KEY` | Separate restricted mode-scoped secret: connected Accounts read, External Accounts read and optional Express login-link creation; no payouts/transfers permissions |
| `STRIPE_RECEIVING_ACCOUNTS` | Private secret JSON map of verified CapTable company IDs to pre-existing connected account IDs (unique mapping, at most 1000 entries) |

The original deployment's `COMPANY_ID`, `BOOKS`, `CAPTABLE_HOST`, verified membership, country and currency remain authoritative. The billing environment is deliberately separate from the Worker's `MODE=live` (which denotes book readiness, not payment mode). For a company that already has a Stripe customer in the legacy native/Prisma database, reconcile and explicitly migrate the existing provider mapping before enabling Checkout; do not silently create a new paid customer or infer identity from email or Stripe metadata. No public API for reassigning provider IDs exists. The release must not enable an unreviewed commercial plan or make existing book/legal entitlements dependent on Stripe.

This integration uses the Stripe API version `2026-12-16.endive` for requests and requires matching signed webhook event version. Set the endpoint's version accordingly. Configure Stripe-hosted Billing Portal before enabling its launch. Tax is deliberately not enabled by code: assess applicable GST/sales tax obligations, registrations, product tax codes and Price tax behavior before any live subscription rollout; only enable automatic tax after verified registrations. See [Stripe Tax for Billing](https://docs.stripe.com/billing/taxes/collect-taxes).

Subscribe the webhook to Checkout completion/async success/async failure/expiry; customer subscription created/updated/deleted/paused/resumed; invoice paid/payment failed; charge disputes/refunds and Radar early fraud warnings. The webhook journals minimal verified receipts, not PII or raw financial payloads. Unsupported and unmapped customer events are acknowledged and ignored. Transient provider or DO failure returns 503 to request Stripe retry. The UI reads authoritative subscriptions and invoices directly from Stripe by the stored customer mapping; success/cancel redirects create no grants, and risk receipts are visible for investigation, never automated refunds, equity transfers, or access revocation. Stripe remains the source for all billing lifecycle state. If a provider mutation times out after commit, retry the exact persisted request only; interrupted customer or checkout reservations older than 20 hours require operator reconciliation before another provider call (Stripe key retention may be as short as 24 hours). A completed Checkout cannot be replaced until the provider subscription is present, and an expired Checkout releases its booking slot. Code rollback does not delete or restore durable billing data.

## Receiving bank accounts

The original native bank-account page intended to receive funds, but its mutations and modal were placeholders. Billing payment methods are not company payout destinations. Stripe Financial Connections supports US/Canadian accounts and does not provide an Australian open-banking solution ([availability](https://docs.stripe.com/financial-connections#availability)).

This module reads a pre-existing, explicitly verified Stripe Connect account and displays only masked fields (last four digits, bank name, country, currency, status, default currency). It optionally creates a short-lived [Express Dashboard login link](https://docs.stripe.com/api/accounts/login_link/create) only for a mapped connected account configured for Express. All new bank details and any provider account management take place on Stripe. The Worker neither creates Connect accounts nor accepts bank account numbers, routing numbers, banking passwords, KYC documents, payouts, transfers, or changes to receiving destinations. No provider connection is invented when the mapping is absent; the page shows its genuine configuration status. Actual Australian receiving-bank onboarding needs a separately approved provider/commercial/regulatory workflow.

## Tests executed

```sh
cd deploy/workers
node --test billing.test.mjs
```

Executed 16 of 16 groups against Miniflare/real Workerd and SQLite Durable Objects using exact module source and synthetic Stripe HTTP responses. The suite uses an intentionally isolated fixture Worker identity adapter, not the production Access gate. Tests include mode/role/origin denial, provider-derived catalogue, customer and checkout interrupted-after-response retry, concurrent exact replay, persistent restart, tenant separation, explicit expiration, ambiguous old-operation refusal, live subscription reconciliation and portal link validation; signed webhook timestamp/signature/mode/version/resource type/prefix/replay, risk resolution retry and restart; masked receiving accounts and scoped Express links. JSX syntax/transform passed. The full existing native Rust and authenticated Chromium route suites must be rerun when integrating the files into the main repair branch. No Stripe sandbox account, real card, provider account, hosted route or production data was mutated in these tests. Real Stripe test-mode checkout/portal, exact Access boundary, owner-approved provider setup, and any live activation remain separate release gates.
