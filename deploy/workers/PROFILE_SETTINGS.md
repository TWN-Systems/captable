# Runtime company and personal settings
This module replaces the disconnected company settings page and the old
limited personal preferences form. It uses the existing CompanyBook SQLite
namespace and optional private DOCUMENTS R2 binding. No new Durable Object
classification, schema rewrite or production migration is required.

## Integration
- Import `profileSettings, serveProfileSettings` from `./company-profile.mjs`.
- On CompanyBook add:
  `profile(actor,kind,command){return profileSettings(this.ctx.storage,this.companyEnv(),actor,kind,command)}`.
- After authenticated company resolution and the scoped `book` closure, match
  `/^\\/api\\/captable\\/v1\\/settings\\/(company|profile)(\\/image)?$/`.
  Dispatch to `serveProfileSettings(req,env,actor,email,book,match[1],Boolean(match[2]),body)`.
  The scoped company prefix is stripped by the existing Worker before matching.
  This dispatcher must not run before Access/selected-company membership checks.
- Import `CompanyProfile` from `./company-profile.jsx` in the UI; route
  `settings/company` and `settings/profile` to
  `<CompanyProfile kind={route.split("/").pop()} company={data}/>` before
  generic Workspace/SettingsPage mappings. The legacy profile draft remains
  readable until an explicit save (simple display name/timezone import).
- Use only server-verified `MEMBER_ROLE` (owner, or legacy administrator).
  Personal profile is scoped to the verified subject. Company profile is scoped
  to the selected book, all authorized members can read, only owner can write.
  An absent role is legacy administrator only after the legacy Access admin
  guard; never let a non-admin base user reach this handler.
- If displaying the company profile outside Settings, use a separate display
  label from profile.fields.displayName; keep the original financial identity
  COMPANY_ID/NAME, incorporation country and reporting currency intact.

## Operations
`GET /api/captable/v1/[company/{id}/]settings/{company|profile}`
returns verified identity, current revision, fields, and if available image
metadata. `POST` with JSON `{op:"save",requestId,expectedRevision,fields}`
performs exact actor-scoped idempotent updates and atomically commits revision,
audit event and receipt. Incomplete/unknown fields, invalid country/region,
invalid date, unsupported incorporation type, malformed email/URL/timezone,
stale revision, cross-origin requests and mismatched request ID payloads are
rejected. No changes to the verified Access login, reporting currency, or
incorporation jurisdiction can be made here. Those require separate
authoritative identity/financial reconciliation, not a cosmetic form edit.

Company fields: display name, website/contact email, street/city/region/postcode,
address country, incorporation date/state/type using existing country/type
helpers. Personal fields: full name, work email, job title, IANA timezone.
Company changes appear in shared audit; personal changes remain actor-scoped.

Private image path `.../settings/{company|profile}/image`: GET returns exact
committed image verified against SHA-256, length, structure and MIME; POST
accepts raw PNG/JPEG (max 1 MiB and 2048x2048) with `X-Request-Id` (UUID),
`X-Expected-Revision`, and same-origin headers. Before upload the DO checks
request fingerprint and expected revision; conditional R2 PUT never overwrites.
Only an audited DO pointer makes bytes visible. A failed or interrupted
operation may leave an unreferenced immutable blob, invisible via the API.
Clear the current pointer with JSON `{op:"clear-image",requestId,expectedRevision}`;
old bytes stay private for retention. No external logo URL fetching or SVG.
Image validation is structural and capped; not a full decoder/security scanner.
No production R2 lifecycle or orphan garbage-collection policy configured.

## Validation
With normal existing Worker build prerequisites, run:
```
npm run build
CHROMIUM_EXECUTABLE=/path/to/chromium node --test profile.test.mjs
```
Executed on hardening source 16ac14c7 locally with actual generated
Rust/Wasm + Workerd/Miniflare, SQLite Durable Objects, R2 and signed synthetic
Access tokens, and Chromium. Both test groups passed: persistent company
and member settings, exact replay & conflict, validations, selected tenant
and actor isolation, legacy preference readback, R2 PNG upload/download,
wrong MIME/body/oversized/unauthorized rejection, stale revision no write,
same-size tamper denial, and restart. Real browser saved contact and profile,
uploaded image, reloaded exact values, and rendered narrow viewport.

JPEG is implemented with structural checks but fixture qualification here uses
PNG. Provider-facing login email changes, actual legal name changes,
reporting currency re-denomination and externally hosted image fetching are
not implemented by this settings module. No hosted resources or real customer
records changed.
