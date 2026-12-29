# PDF template placement and completed visual evidence (Workers)

This extends the private signing workflow with CapTable's existing pinned PDF
libraries: pdf-lib 1.17.1, PDF.js 5.4.296, and the already-transitive pako 1.0.11
decoder. The package lock changes only root dependency declarations plus 18
new package entries (including PDF.js platform-specific optional packages);
no existing dependency version changes or removals. It keeps the original
CompanyBook and private DOCUMENTS R2 binding. No public endpoint, new service,
email, certificate or production data is created.

## Actual workflow

1. Upload a PDF to a private data room. The committed DO receipt is the read
   authority; a raw R2 object is not sufficient.
2. In E-sign documents, choose the exact PDF and recipient(s). The page is
   rendered by PDF.js inside the existing dashboard (no external CDN and no
   expanded script/worker CSP). Drag a field rectangle directly over the page,
   or add a field using keyboard controls and edit normalized coordinates.
   Type choices: signature, text, textarea, number, email, date, datetime,
   checkbox and select. The server accepts only fields assigned to listed
   recipients, in visible page bounds, not overlapping, with a bounded field
   count and valid options. Signature fields are required and use the typed
   signing name; other required fields must be completed by their assigned
   verified signer. Field placement and assigned email are immutable after
   creating the request.
3. The assigned recipient reviews the verified original PDF and their fields,
   supplies required values, and explicitly consents. The atomic immutable
   receipt contains the source digest, actor, issuer, signing name, timestamp,
   assigned field values and consent. An exact replay is idempotent; changes
   after acceptance are refused. Nonassigned field values are refused.
4. Once every recipient accepts, generate the visual evidence PDF. It
   preserves the original bytes and adds visible field values and separate
   evidence pages to a derivative, with the original SHA-256 and event IDs.
   It is stored under the company-scoped signing prefix with a deterministic
   digest/size reservation and conditional R2 put. A separate committed
   metadata/audit receipt gates download; an interrupted put remains invisible
   until exact retry. No original object is overwritten. A completed PDF is
   not a certificate-based signed PDF or a legal-validity determination.
   Unicode outside the basic PDF font's safe character set is represented
   explicitly as code-point escapes; the exact UTF-8 evidence remains in JSON.
   An overflowing field shows "See receipt"; full field values are included on
   the evidence pages and retained in JSON.

## Bounds and restrictions

This is a bounded, local PDF workflow, not an all-format PDF engine.
Original PDF 5 MiB, 40 pages, 32 fields, derived PDF 10 MiB; rotated pages may
be previewed but must be flattened to place fields. Field dimensions and
normalized coordinates are checked against the actual unrotated visible crop
box. Encrypted files, active content/embedded files and unsupported structural
decode parameters are refused. A subclass of the pinned PDF-lib parser
preflights structural object/xref stream filters, object counts and inflated
byte count (16 MiB total) before the original parser decodes them. Normal
compressed PDFs are supported; no blanket promise of all PDF features.
This guard is not a general malware detector or a global runtime resource
guarantee; retain ordinary Worker CPU/request controls and tenant isolation.
PDF.js uses a bounded canvas preview, disables document evaluation/XFA and
external fetching, and receives content only from authenticated preview routes
after server-side verification and structural checks. Original exact download is
still a separate explicitly requested operation.

The derivative shows recorded electronic consent and typed field values; no
certificate signature, live external email, drag-drawn signature image,
certificate signing service, or legal certification is implemented. Existing
legacy signing requests/drafts are not silently migrated. Export original plus
JSON evidence and derivative to preserve the exact source record.

## Integration

The original ESIGN-WORKER.md route/DO integration stays the same. This follow-up
adds exact paths under the same trusted company scope:
- GET /signing/<uuid>/pdf-preview (assigned recipient or manager)
- GET/POST /signing/<uuid>/signed-pdf (assigned recipient or manager; POST same
  origin JSON {"op":"generate"}; only after all recipients accepted)
- GET /document-index/<fileuuid>/pdf-preview (normal document roles, not
  assignment-only signer)

The team gate must allow these exact signing suffixes only for currently
authorized assignment-only signers, independently of the module's immutable
recipient assignment. Never allow signers general document-index or room APIs.
Do not expose internal PDF-data/reservation/commit RPC as JSON commands.
The UI uses the original single app entry point with the in-bundle PDF.js
worker, so no new shared bundler or CSS config is required. Use the included
package.json + package-lock.json change; keep independently merged test scripts.

## Executed tests

Final isolated bundled Worker at hardened base 16ac14c7 plus signing branch
6921e8e and this integration passed:
- 5/5 combined real Workerd groups (esign.test.mjs and esign-pdf.test.mjs):
  ordinary compressed PDF, actual committed preview; invalid page, overlap,
  bounds, assignment and required values; active-content refusal;
  18.3 KB synthetic structural stream expanding 17 MiB refused at the
  decoder bound; deterministic PDF, interrupted R2 put before commit,
  exact retry, original byte/digest unchanged, one audit event, restart,
  same-size tamper refusal and no unauthorized internal RPC.
- 2/2 actual Chromium groups (esign.browser.test.mjs,
  esign-pdf.browser.test.mjs): actual PDF text pixels, drag rectangles,
  required recipient text and signature, accepted receipt, generate and
  download valid PDF with appended evidence page, reload receipt;
  non-PDF existing signing and dropped response remain functional.
- Actual compiled Worker JavaScript gzip measured 955,101 bytes in this
  isolated integration, not a Cloudflare hosted plan or performance claim.

Run after the ordinary locked build:
```
node --test esign.test.mjs esign-pdf.test.mjs
CHROMIUM_EXECUTABLE=/path/to/chromium node --test esign.browser.test.mjs esign-pdf.browser.test.mjs
```
No production configuration or customer data was changed.
