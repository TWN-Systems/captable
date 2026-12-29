# CapTable private signing and document library (Workers)

The subsequent [PDF template and visual evidence follow-up](ESIGN-PDF.md) adds
actual PDF placement and derived completion PDF generation; this guide describes
the original signing baseline.

This feature moves the internal signing workflow onto the existing CompanyBook
SQLite Durable Object and its private R2 DOCUMENTS binding. A signing request
references a committed, audit-linked room-document receipt by immutable ID,
byte length and SHA-256. Creating a request and accepting it each independently
read and verify the exact bytes. An R2 object without committed metadata is
invisible. Existing legacy drafts do not become signing requests automatically.

A verified company owner/administrator can create or revoke an envelope with
one to twelve recipient emails, optional signing order and instructions. A
recipient must be an already-authorized member (including assignment-only
signer role) and must match the verified email; accepted/declined receipts bind
to the exact Access issuer and subject. A copied link is not an authorization
credential. The assigned recipient downloads the exact bytes, types their name,
explicitly confirms the consent and accepts or declines. Evidence and the audit
event commit in one SQLite transaction. Exact replay returns the identical
receipt, rather than creating a second signature. Every envelope expires after
14 days; expired, declined and revoked requests cannot receive new decisions.
Ordered requests require the preceding recipients to accept. Completed requests
cannot be revoked. Revocation retains decisions already made.

The owner can export the original committed document and a JSON evidence
record. The evidence records the document hash, ID, byte count, verified
issuer/subject/email, typed signing name, consent, timestamp and event ID.
It is an authenticated consent/evidence workflow, not a certificate-signed PDF,
a digital-certificate trust service, or a statement of legal validity. The
original server-side implementation also has PDF field placement, stamping,
email jobs and delivery analytics; those external/visual workflows are not
ported by this change. No external email is sent. Do not represent an unassigned
recipient as able to sign until they have an actual membership/Access identity.

The document index and detail UI reads the existing committed metadata/audit
join, never performs unrestricted R2 listing. It provides all-documents,
data-room details, exact file details and verified original download. Results
are bounded to 1,000 with a truncation flag; rooms with no files still appear.
No anonymous share or fake share analytics.

## Integration with the shared Worker/app

Only new files are committed on the isolated feature branch to avoid conflicts.
In the shared Worker import `signingRecords, serveSigning, documentIndexRecords,
serveDocumentIndex` from `./esign.mjs`. Add existing CompanyBook methods:

```js
signing(identity,command) {
  return signingRecords(this.ctx.storage,this.companyEnv().COMPANY_ID,identity,command);
}
documentIndex(command) {
  return documentIndexRecords(this.ctx.storage,command);
}
```

After selecting the right company and authorizing its verified membership,
before generic workspace routing, use the server-authenticated identity (never
a body claim):

```js
const signingIdentity={actor,email,issuer:env.ACCESS_ISSUER,
  role:companyApi?env.MEMBER_ROLE:"administrator",
  grantId:companyApi?env.MEMBER_GRANT_ID:undefined};
if (/^\/api\/captable\/v1\/signing(?:\/|$)/.test(url.pathname))
  return serveSigning(req,env,signingIdentity,book,url.pathname,body);
if (/^\/api\/captable\/v1\/document-index(?:\/|$)/.test(url.pathname))
  return serveDocumentIndex(req,env,signingIdentity,book,url.pathname);
```

The role gateway must only permit assignment-only signers to the exact signing
endpoints, no other document APIs, company data or base workspace. Other company
roles follow existing scoped document access. Owner/admin creation and revocation
are checked again by the signing module. Resolve the active grant on every request;
when available include its trusted grantId in the evidence. Membership revocation
blocks subsequent requests, not an already-admitted in-flight command. The immutable
recipient email and terminal issuer/subject remain enforced. The existing document binding remains
the only binding; the added tables are created only when needed. Do not replace
the Durable Object namespace, enable anonymous routes or migrate old drafts.

In the app import `SigningPage, DocumentIndex` from `./esign.jsx`.
Mount `SigningPage({company:data, requestId})` at `documents/esign`,
`documents/esign/<id>` and `documents/esign/v/<id>` (requestId is optional).
Mount `DocumentIndex({company:data,roomId,fileId})` at `documents`,
`documents/data-rooms/<roomId>` and `documents/<fileId>`. Keep the existing
data-room creation/upload route at `documents/data-rooms`. The old generic
eSign draft records can be read separately while the actual new workflow is
mounted; never silently interpret those drafts as issued signatures.

The API endpoints are normalized after company scoping:
GET/POST /api/captable/v1/signing
GET /api/captable/v1/signing/<uuid>
GET /api/captable/v1/signing/<uuid>/document
GET /api/captable/v1/document-index
GET /api/captable/v1/document-index/<fileuuid>
GET /api/captable/v1/document-index/rooms/<roomuuid>

For selected companies the existing /api/captable/v1/company/<companyuuid>/
prefix applies. The UI uses the original bridge's company-aware request
function. Creation uses a durable actor/request identity and a browser
session-storage pending intent before submission, so reloading after an
ambiguous response does not duplicate a request. No real customer data is in
source. No production mutation.

## Executed qualification

Against the hardened Worker revision 16ac14c7b61bce1fe42a6d6dc9b94e8b68ea93f2
with the integration described above, actual bundled Worker plus Miniflare
Workerd using SQLite and R2, signed RS256 fixture identities:

- 3/3 test groups in esign.test.mjs (actual route requests, exact committed
  index/detail, ordered acceptance, replay conflicts, verified subject
  binding, two audit decisions, decline/revoke, origin/audience rejection,
  R2 byte tamper denial, restart, tenant separation, and assignment-only
  recipient checks on the actual DO RPC).
- 1/1 browser group in esign.browser.test.mjs, actual Chromium loading the
  integrated Worker UI, room/file details, a dropped successful create
  response followed by reload/retry of the same ID, signing and completed
  evidence after reload. The browser used synthetic verified legacy admins;
  the assignment-only DO role was tested separately, with final team route
  integration to be checked in the combined branch.
- Native existing Wasm artifact and original build scripts reused; no
  new runtime dependencies.

Run the ordinary build and `node --test esign.test.mjs`, then
`CHROMIUM_EXECUTABLE=/path/to/chromium node --test esign.browser.test.mjs`.
The existing all-routes browser fixture should now expect heading
"E-sign documents" instead of "E-sign".
