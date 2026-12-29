# Private company updates on Workers
Existing update drafts in `workspace_records` remain authoritative. The
new `update_publications` table stores immutable snapshots of saved draft
revisions, and `update_shares` stores explicit verified membership grants.
The company book transaction records the mutation, audit receipt, request
replay result and targeted inbox events together. The Worker validates the
company directory membership on every read/write; published content is
visible only to the intended current subject + membership grant ID. A
reinvited identity gets a new grant ID and cannot reopen old shares until
the owner explicitly grants that new membership. Non-owner routes cannot
read generic drafts or write update records. Signer-only accounts are
denied; anonymous/public URLs and external email delivery do not exist.

## Integration with verified Team module
Use the hardened base and integrated team.mjs + notifications.mjs. The
existing BOOKS namespace is retained. No production schema alteration or
new DO class is required; new tables are additive and created lazily.

- Import `companyUpdates, serveCompanyUpdates` from `./company-updates.mjs`.
- Add CompanyBook method
  `updates(actor,role,grantId,id,command,approved){return companyUpdates(this.ctx.storage,actor,role,grantId,id,command,approved)}`.
- Inside existing API root guard, after `canAccessRoute(role,req.method,relative)`,
  match `/^\\/updates(?:\\/[0-9a-f-]{36})?$/`, require live mode, dispatch
  `serveCompanyUpdates(req,body,relative,directoryBook(),book(),identity,base,env.COMPANY_ID,adminEmails)`.
  Directory APIs are teamIdentity(base,company,identity) and
  team(base,company,identity,null,admins). Manager is owner only; editor/viewer
  GET only, signer denied. Never mount an unauthenticated share route.
- Import `UpdatesPage` from `./company-updates.jsx` in the dashboard app;
  match "updates" and `/^updates\\/[0-9a-f-]{36}$/` before the generic module
  router, render `<UpdatesPage company={data}/>`.
- Include `updates.test.mjs` in runtime/browser acceptance. Add updates
  path to canAccessRoute if not already present. Targeted notification helper
  is `publishInboxEvent` from notifications.mjs; it writes only a generic
  notification while sharing exact immutable snapshot bytes remains governed
  by the update API.
- Preserve the owner-only old generic workspace update draft API if legacy
  compatibility is required. The new module does not mutate legacy published
  snapshots through that path; the owner list includes archived drafts with
  active publications so their shares can still be revoked. Do not expose
  this generic route to editors/viewers/signers.

## Operations
`GET /api/captable/v1/[company/{companyId}/]updates` lists owner drafts or
recipient publications. Detail `GET .../updates/{id}`: owner ID is draft
ID (includes published snapshots and share history), recipient ID is
publication ID (returns only granted immutable text and metadata).

Same-origin JSON `POST .../updates` requires a UUID requestId, plus:
- create: title/body/date fields
- edit: id, expectedRevision, fields
- clone/archive: id, expectedRevision
- publish: id, expectedRevision, recipients (array of {subject,grantId})
- share: publicationId, recipients
- revoke: publicationId, shareId
- unpublish: publicationId

Fields are validated and plain text; drafts never inject HTML. Reusing the
same requestId with the exact payload returns the recorded receipt, changed
payload conflicts. Publication retry is rechecked against current recipient
membership before replay; if recipients have since been removed, it fails
closed without issuing a new share, and the owner can inspect actual state in
the detail page. Browser retains only operation hash/request UUID for ambiguous
retry in session storage, not draft contents. A newer draft revision does not
change previously published content. Publishing requires at least one
verified editor/viewer. Share grants can be revoked individually, or unpublish
revokes all access. Already downloaded/read content cannot be recalled.
No third-party recipients, mail sending, public link toggle, or access policy
change is performed. Cap limits: 100 recipients/operation, 1000 drafts,
200 active publications/draft, 1000 share-history entries/publication;
lists show the most recent 200 records and active publication snapshots are
prioritized in bounded detail.

## Validation
Executed with actual Workerd/Miniflare and generated Rust/Wasm/GUI, SQLite
Durable Objects and signed synthetic Access JWT identities, integrating
the Team agent's actual invitation/acceptance/revocation/inbox code. Run
```
npm run build
CHROMIUM_EXECUTABLE=/path/to/chromium node --test updates.test.mjs
```
Both groups passed. Tests exercise existing draft readback, create, clone,
revision CAS, exact replay/conflict, forged recipient grant and signer refusal,
private implicit membership denial, publication snapshot remains unchanged
after draft edit, targeted inbox once and content-free, individual revoke,
membership revoke/reinvite (ABA) refusal, explicit new grant, actual restart,
unpublish, archive and retained audit/history. Chromium owner creates and
publishes a draft; actual authorized recipient opens the immutable snapshot,
reloads it and cannot see manager controls. No production resources or private
data were modified.
