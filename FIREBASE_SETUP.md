# Firebase setup for LIEUVA — Firestore, Storage and Functions

> **Read as:** operational setup and release procedure. Dated WP records and live observations describe their stated checkpoint only. Use `audit/CURRENT-STATE.md` for current product risks, source and tests for checked-out behavior, and the protected workflow plus live checks for deployed state.

**Jump to:** [authentication and mail](#2-authentication) · [rules and indexes](#4-promote-reviewed-rules-and-indexes) · [App Check and trusted mutations](#6-app-check-and-trusted-room-mutations) · [lifecycle and GitHub auth](#8-lifecycle-cleanup-and-keyless-github-authentication) · [live verification](#9-live-verification) · [clean Space delivery and rollback](#10-clean-space-url-delivery-wp5) · [troubleshooting](#12-troubleshooting).

LIEUVA uses Anonymous, Email/Password, and Google Authentication; Firestore for Space metadata and access roles; and Firebase Storage for work images and Space covers. Legacy AURA/gallery identifiers remain intentionally unchanged. Firebase requires the Blaze pay-as-you-go plan for Storage access as of 3 February 2026. No-cost quotas still apply, but configure billing alerts.

## Services

Hosting permits same-origin video capture on the Room Lab document only. Check the effective `Permissions-Policy` on `/room-lab/` and `/room-lab/index.html` after deployment. Camera access stays disabled on `/`, and microphone and location remain disabled throughout. Image analysis runs in the tab.

Private Room Lab plans use the App Check callable `manageMyLieuvaRoomPlans`. A verified account can list, save or delete only its own plans at `profiles/{uid}/private/roomPlans`. Keep direct browser access denied. Use the paired Functions and Hosting release. Once a v2 plan has been saved, retain Functions support for both v1 and v2 even during a rollback. A v1-only reader rejects a mixed collection and prevents the owner from accessing any of their plans. Check that My Spaces opens a plan on a second device and that saving an older revision offers to save a copy. Use synthetic plans and authorised test accounts only.

| Service | Purpose |
| --- | --- |
| Authentication | Guest identity plus Email/Password and Google accounts |
| Firestore | Gallery metadata, layout, visibility, ACL, Discover, expiry |
| Storage | Compressed artwork images and covers |
| Cloud Functions | Publication permits, quotas, lifecycle, safe Trash, canonical Space HTML, cards and sitemap |
| Firebase Hosting | Root application plus clean `/spaces/{id}` delivery rewrites |
| App Check | Blocks scripts that are not running in the registered LIEUVA app |
| GitHub Action | Physical cleanup after expiry or the Trash recovery window |

New publications use schema v3. Existing schema-v1/v2 galleries without a
`visibility` field retain the historical public direct-link fallback. When a
legacy record has an explicit `public`, `unlisted` or `private` value, Firestore,
Storage, server delivery and the client all honor it. New rooms do not create
legacy `galleryArtworks` documents.

## 1. Confirm the project

The app targets project `virtualartplattform` and bucket `virtualartplattform.firebasestorage.app`. Firebase web configuration is public client configuration. Never commit or paste a service-account key.

## 2. Authentication

1. Open **Firebase Console → Authentication → Sign-in method**.
2. Enable **Anonymous**.
3. Enable **Email/Password** (Email link is not required).
4. Enable **Google**, choose the public support email, and save.
5. Under **Authentication → Settings → Authorized domains**, add:
   - `localhost`
   - `lieuva.com`
   - `www.lieuva.com`
   - `bbyw2hrnf6-boop.github.io`
   - any future replacement domain before it becomes active

### Branded account email and LIEUVA Preview Letter

The web app now requests a branded verification email from trusted Cloud
Functions. Newsletter consent is separate, optional, unchecked by default, and
stored server-side. One welcome edition is queued only on the first opt-in per
account. Client code cannot write email jobs or consent records.

Before deployment, choose a transactional email provider with SMTP support
(for example Postmark, Mailgun, SendGrid, or another provider you control),
verify the sending domain, and create a real sender address such as
`hello@your-lieuva-domain.example`. Do not use a personal mailbox password.

1. Install the official **Trigger Email from Firestore** extension:

   ```bash
   npx firebase-tools@15.30.0 ext:install firebase/firestore-send-email \
     --project virtualartplattform
   ```

2. During extension setup use:
   - Firestore collection: `mail`
   - SMTP connection URI: the provider's TLS SMTP URI
   - Default from address: a verified LIEUVA sender
   - Default reply-to: the public support address
   - Users/templates collection: leave blank unless the extension explicitly requires a value
3. Add these GitHub repository or organization variables with real public
   information before enabling mail delivery:
   - `AURA_PUBLIC_APP_URL`: `https://lieuva.com`
   - `AURA_REPLY_TO`: the monitored support email
   - `AURA_LEGAL_FOOTER`: legal sender name and full postal address
   Until those facts are approved, keep explicit placeholder values and leave
   every workflow `WP2_MAIL_MODE` constant set to `disabled`. The release still
   promotes Functions and Hosting, while mail-producing paths fail closed.
4. Use the immutable production release in sections 8 and 10. It verifies these
   values, packages the legacy-named Function parameters, and promotes Functions
   and Hosting together. Do not bypass the gate with a direct Functions deploy.
5. In **Authentication → Templates → Email address verification**, set the
   custom action URL to:
   `https://lieuva.com/`
   Firebase appends `mode`, `oobCode`, and continuation parameters. The LIEUVA
   route verifies the code and returns the visitor to the product.
6. Set the fallback Firebase sender name to **LIEUVA**, use the same reply-to,
   and update the public-facing project name. The fallback is used only while
   the branded function is unavailable.
7. Publish the repository's current `firestore.rules` manually. No Storage-rule
   change is needed for email delivery.

The branded functions use the Admin SDK to create Firebase action links. Do
not call the Firestore `mail` collection from the browser. Marketing consent
must remain optional. In `disabled` mail mode, release preflight requires
explicit placeholder sender values and the Functions runtime rejects them
before mail is queued. To activate mail, replace both placeholders with approved
facts and change every workflow `WP2_MAIL_MODE` constant to `required` in the
same reviewed commit. Before sending recurring campaigns, replace the preview data
notice with final operator details, privacy policy, imprint/terms where
required, and obtain legal review for each target country.

Live email acceptance test:

1. Create a new Email/Password test account without ticking the letter box.
   Confirm exactly one branded verification email and no welcome letter.
2. Open the verification link and confirm the LIEUVA result page completes the
   action and returns to the account.
3. Create another test account with the checkbox ticked. Confirm one
   verification email and one LIEUVA Preview Letter.
4. Sign out and in again with the same account. Confirm no second welcome
   edition is sent.
5. Open the unsubscribe link, confirm the explicit POST action, and confirm the
   Profile & settings toggle is off after reloading the account. A passive GET
   from a mail scanner must not change the preference.
6. Repeat opt-in once through Google sign-in and check mobile rendering, spam
   placement, sender alignment (SPF/DKIM/DMARC), and reply handling.

### Bootstrap the first site owner

Site-wide admin authority lives in the server-owned `siteAdmins/{uid}` registry.
Do not add a Firebase custom claim, hard-code an email, or use the Auth user's
email as a Firestore document ID. The bootstrap accepts only an existing,
enabled, email-verified Email/Password or Google account. Creating or verifying
the account remains a normal user-controlled Auth flow.

The one-time operator command uses the active named `gcloud` account. It checks
that the active gcloud project exactly matches the explicit `--project`, captures
a short-lived OAuth token in memory, and never prints or persists that token.
The operator identity needs `firebaseauth.users.get` plus least-privilege
Firestore document get/list/create transaction access; do not grant Owner and
do not create a service-account key. An authenticated gcloud identity is the
audited operator, not an implicit choice of which product user becomes owner.

First resolve the exact user and inspect the read-only plan. Either email or UID
may be used for lookup; supplying both makes them an additional exact-match
guard. Set `GCLOUD_BIN` only if `gcloud` is not on `PATH`.

```bash
gcloud auth login
gcloud config set project virtualartplattform
npm run admin:bootstrap -- \
  --project virtualartplattform \
  --email 'APPROVED_EXISTING_USER_EMAIL'
```

Dry-run performs Auth and Firestore reads but starts no Firestore transaction
and sends no write. It reports the normalized email, resolved UID, sign-in
provider IDs, active gcloud actor, and the three guarded document paths. Review
that output with the approved user identity. Execute only by repeating both
resolved identity values and all three confirmations:

```bash
npm run admin:bootstrap -- \
  --project virtualartplattform \
  --uid 'EXACT_UID_FROM_DRY_RUN' \
  --email 'EXACT_EMAIL_FROM_DRY_RUN' \
  --execute \
  --confirm-project virtualartplattform \
  --confirm-uid 'EXACT_UID_FROM_DRY_RUN' \
  --confirm-email 'EXACT_EMAIL_FROM_DRY_RUN'
```

Execution reads the registry, `siteAdminControl/bootstrap`, and the selected
user's `accountDeletionJobs/{uid}` fence inside one Firestore transaction. It
requires the registry and bootstrap guard to be empty and refuses every running
job or completion tombstone before creating exactly:

- `siteAdmins/{uid}` with the UID, normalized email, `role: owner`,
  `active: true`, audit actor/timestamps, and `schemaVersion: 1`;
- `siteAdminControl/bootstrap`, the global one-shot first-owner guard. It stores
  a 12-hex SHA-256 `ownerRef`, not the UID;
- `siteAdminAuditEvents/{eventId}`, an immutable bootstrap event containing the
  same pseudonymous `targetRef`, role/result, project, timestamp, and named human
  gcloud operator. It contains no target email, raw target UID, OAuth token,
  password material, provider payload, or custom claim.

Every write has an `exists: false` precondition. A concurrent bootstrap, an
existing owner/admin record, existing account-deletion fence, or existing
control document aborts instead of updating or replacing authority. Do not
delete the control document to rerun the tool. Create, deactivate, or change
later `owner|admin` records only through the audited admin Functions. Those
Functions store 12-hex `actorRef`/`targetRef` values in audit/check history,
reject grants and role changes for a target with any deletion job, and keep
revocation available as the required remediation before self-deletion.

`siteAdminControl/adminRegistry` is the shared capacity lock with
`{schemaVersion: 1, kind: 'admin-registry-revision', revision, updatedAt}`; every
changed access mutation creates or increments its positive safe-integer
revision transactionally. `siteAdminCheckRuns/{runId}` stores count-bounded
server-side check history; `siteAdminControl/checkRate-{sha256(uid)}` stores the
per-actor live-check cooldown without exposing the UID in its document ID or
fields. Firestore's existing default-deny boundary keeps all four collection
families and every control-document variant inaccessible to web/mobile clients,
and the emulator matrix locks that behavior without a rules change.

Admin live-check documents keep `schemaVersion: 1` and independently version
the probe suite: missing `suiteVersion` is legacy v1 (four URLs), while
`suiteVersion: 2` requires all 13 fixed targets exactly once. V2 persists only
safe enum evidence (status/type/privacy/security/cache/body/size/network/timeout),
not response bodies, tokens or arbitrary error messages. The server validates
target URLs, status/evidence consistency and computed overall result when reading
history. The newest 10 runs are exposed; retention keeps 100, pruning at most 20
overflow documents per completed run. The existing per-actor 60-second cooldown,
App Check, current verified Auth account and active registry checks remain mandatory.

Operations data stays read-only. GitHub success and failure responses are cached
for five minutes per warm instance, and concurrent requests share one fetch pair.
Rate-limited 403/429 responses remain explicitly unavailable, never green health.
Telemetry entries identify client versus trusted server origin; the 60-minute /
50-entry sample is not a complete incident ledger. No new IAM access, credentials,
rules or collections are introduced by these dashboard features.

`npm run build` creates `dist/release.json` from `GITHUB_SHA` (or null for local
builds) and a build timestamp. CI's immutable artifact validator requires exactly
`schemaVersion`, `commitSha` and `builtAt`, and binds the stamp to the manifest's
commit. The file is digest-covered and served with revalidation. The dashboard
reads the fixed public URL without credentials or redirects; a missing, malformed
or local/unknown stamp is unavailable, not an inferred deployed version.

The bootstrap operator email is intentionally retained in the one-shot guard
and bootstrap event for operator attribution; the hash references are
pseudonymous, not anonymous. The durable guard and admin audit ledger currently
have no automatic TTL. Check history is bounded by count and incrementally
pruned. These are technical retention facts, not a legal-compliance claim; the
data-rights record lists the unresolved policy decisions.

Read-only IAM inspection on 2026-09-11 found that the existing Gen2 Functions
run as `680521841065-compute@developer.gserviceaccount.com` and that this shared
runtime principal has project-level `roles/editor`. That currently supplies the
Cloud Logging, Firebase Auth, and Firestore permissions, but is substantially
broader than the admin console requires. Do not treat this as the intended
least-privilege state. A reviewed follow-up should assign the admin callables a
dedicated runtime service account with Cloud Logging entry read/write
(`logging.logEntries.list`/`logging.logEntries.create`), Firebase Auth user read,
and only the required Firestore transactional permissions. No IAM binding is
changed by this repository update.

## 3. Blaze and Storage bucket

1. Open **Usage and billing → Details & settings**.
2. Select **Modify plan → Blaze** and connect a Google Cloud billing account.
3. Create Google Cloud budget alerts, for example 1 €, 5 €, and 20 €. Alerts do not hard-stop spending.
4. Return to Firebase Console and open **Storage**.
5. Select **Get started**.
6. Create the default bucket `virtualartplattform.firebasestorage.app`.
7. Choose the same or nearest compatible location as Firestore. This location is difficult to change later.
8. Start with production rules. Never use public test-mode rules.

## 4. Promote reviewed rules and indexes

Do not paste policy into Firebase Console and do not run an ad-hoc `npx`
deployment. `firestore.rules`, `storage.rules`, and
`firestore.indexes.json` are one reviewed policy release:

1. Install the exact repository and Firebase CLI locks under Node `22.23.2`,
   provide Java `21.0.12.1+1`, and run the credential-free emulator matrix:

   ```bash
   npm ci
   npm ci --prefix firebase-cli --ignore-scripts --no-audit --no-fund
   npm run test:firebase-rules
   ```

2. Merge the reviewed policy revision to `main`. A successful push-to-main
   `Verify` run uploads `lieuva-policy-{sha}-{run_id}`. The six-file policy
   bundle has a manifest with exact file hashes and contains a sanitized
   Firebase config that can target only Firestore rules/indexes and Storage
   rules.
3. Manually dispatch **Promote Firebase policy** from `main`. Supply the full
   successful-main SHA, type `virtualartplattform`, and provide the reviewed
   change/incident/rollback reference.
4. Inspect the unprivileged artifact/provenance result, then approve the
   protected `firebase-policy-production` environment.
5. The protected job installs only Firebase CLI `15.30.0` from its verified
   lock, authenticates through WIF, adds required indexes without `--force`,
   and waits for every repository index/override to report `READY` before it
   promotes Firestore and Storage rules.
6. The same job fetches the active Firestore and Storage rulesets and current
   index resources. It fails unless rule-source hashes match the artifact,
   every required index/override is present and ready, and no undeclared field
   override or TTL policy exists. Extra composite indexes are counted and
   retained; deleting them is a separate reviewed migration.

The authoritative index inventory is `firestore.indexes.json`, including the
Discover lifecycle indexes, collection-group fields used by account deletion
and moderation, and the `accountExportJobs`/`accountExportChunks` `expiresAt`
TTL overrides, the `accountDeletionJobs(status, updatedAt)` recovery index, and
the deletion tombstone's `expiresAt` TTL override. The emulator does not enforce compound-index or TTL readiness,
so the live post-promotion check requires every declared TTL state to be
`ACTIVE`. Storage rules read Firestore gallery,
membership, and trusted permit documents; enable the Storage service agent's
cross-service Rules access before the first protected promotion.

The immutable application release remains Functions and Hosting only. The
policy workflow is deliberately separate, manually approved, and can roll back
to a still-retained successful-main policy artifact by dispatching its SHA.

### WP1 production record — 2026-09-02

The first reviewed-content containment is live:

- ten known fixture Spaces and one test Creator were backed up and removed from
  discovery without deleting their records or assets;
- all three new composite indexes are `READY`;
- active Firestore ruleset
  `220efd97-efc8-4995-a622-42382d03ff46` has source-hash parity with
  `firestore.rules`;
- Hosting and the 20 scoped public/callable Functions were deployed with CLI
  `15.28.2`, and all report `ACTIVE`;
- the live directory has zero approved Creators and zero approved Spaces; the
  sitemap contains only `/` and `/creators`; quarantined direct Space links are
  `noindex`.

The executed order was backup/containment, indexes, strict rules, Hosting plus
its pinned routes, then the remaining callable Functions. Strict rules briefly
froze old-client publication until Hosting completed; the deployed client now
writes the required fail-closed state. Already-open pre-WP1 Studio tabs should
be reloaded before publishing.

### Space reviewed-content promotion order

For Spaces, `discoverEligible: true` is trusted approval state. The current P0
promotion includes tightened Firestore and Storage reads for explicit legacy
visibility. Verify the deployed WP1 baseline before replacing it, then verify
the new rule sources after promotion. Do not deploy the new Functions or Hosting
while production is on an unknown rule revision: the bootstrap needs a
publication maintenance window so neither an old client nor an old finalizer can
re-grant approval between containment and promotion.

The current invariant is fail-closed: a new publication, any content revision,
visibility transition or lifecycle action writes `discoverEligible: false`.
Changing only `exploreListed` or `creatorProfileListed` preserves an existing
review decision. Only the guarded operator decision command may grant approval
for an inspected exact revision.

Schema-v1/v2 galleries without `visibility` remain publicly readable by direct
link under the Firestore and Storage compatibility contract. An explicit legacy
`public`, `unlisted` or `private` value is authoritative across rules, server
delivery and the client: `unlisted` permits direct public reads but not list
queries, while `private` requires the owner or an active verified member. A
broad schema-version-only client query is intentionally forbidden because
Firestore rules are not filters; compatibility-public records need an
authorized `visibility: "public"` migration before they can re-enter the
client-side Discover query. The server-owned sitemap and review inventory can
classify missing visibility safely without weakening data access.

The lifecycle callable refuses visibility changes for schema-v1/v2 records. A
legacy record that already has valid account ownership, revision,
`account-preview` retention and access fields can be edited in Studio;
successful revision finalization replaces it with schema v3. Older records
without that complete authorization path require a new current-schema
publication or a separately authorized schema/data migration. Inventory
explicit legacy visibility values during preflight and do not replace them as
an SEO cleanup.

1. Verify the active strict WP1 rule baseline and confirm every declared index
   is **Enabled**. Stop and review any unexplained production drift.
2. Open a short publication/update maintenance window, pause operator approvals,
   and take a fresh backup/inventory of all live Space review states. This also
   prevents the old client from reporting a listing as active while the new
   Functions already persist the fail-closed gate.
3. Deploy `firestore.rules` and `storage.rules`, then verify their active source
   parity and test one missing-visibility legacy public read, one explicit
   legacy unlisted direct read, and anonymous rejection for an explicit legacy
   private manifest and media object. Already-open clients may see the retired
   broad legacy Discover subquery denied; the deployed client tolerates that
   partial query failure and retains the explicit-public results.
4. Deploy the fail-closed Functions and wait until every scoped function is
   **ACTIVE**. With the verified strict rules, neither old clients nor the new
   finalizers can grant approval.
5. After the new Functions are **ACTIVE**, keep the maintenance window closed
   for at least four minutes (longer than the 180-second finalizer timeout) and
   confirm logs show no remaining requests on the previous revision. Then
   re-read production, back it up again, and set every retained Space without a
   valid exact-current review ledger to `discoverEligible: false`, across active,
   archived, trashed and expired states. Include compatibility-public
   schema-v1/v2 records without an explicit `visibility` field. Repeat the
   inventory until two reads are stable. This drain plus final containment pass
   closes invocations or writes that raced the deployment; the new lifecycle
   handlers also revoke any stale approval before reactivation or renewal.
6. Deploy Hosting, require already-open Studio tabs to reload, verify the new
   review copy, and only then reopen publication and updates.
7. Inspect exact Space revisions with `npm run review:public-content -- --kind spaces ...`, then use
   `npm run review:public-content:decision -- ...` first as a dry-run and only
   then with its exact execution guard. Never edit the gate directly in Firebase
   Console.
8. Verify Explore Spaces, the sitemap, one approved Space, and one pending Space.

The current production GitHub workflow deploys only Hosting and Functions. It
is not proof that production rules and indexes are in parity, and it does not
deploy the required tightened P0 rules or perform the post-Functions containment
pass.

### Creator profile visibility — current contract (2026-09-06)

Creator profiles do **not** use the reviewed-content approval gate. The owner is
the only visibility authority: `profilePublic: true` makes the normalized
profile, profile media, Hub identity, follows and studio-note actions public
immediately; `profilePublic: false` removes those public projections
immediately. A derived, non-persisted QA filter additionally keeps obvious
test/placeholder profiles out of the public directory, sitemap, structured data
and search indexing while preserving their direct public URL for review. The
legacy Creator-profile
`discoverEligible` field is ignored and is no longer written or queried.

When an existing private profile has a stored portrait or cover, the owner
must review those images before activating the profile. The profile read
exposes the Firestore document version as an opaque ISO timestamp in
`profile.updatedAt`. The save must include matching `publicMediaConsent`
fields `image`, `cover` and `updatedAt`. A changed revision or an active
media upload aborts activation and requires a fresh preview.

Space placement is separate from profile activation. Lifecycle updates may
assert `expectedRevision` and `expectedVisibility`. Distribution updates on
active public Spaces can scope the change to one `field`, either
`exploreListed` or `creatorProfileListed`. A visibility transition clears
both placement preferences. Revision permits pin the audience and placements
so a concurrent change requires renewed review before publication.

Creator external URLs are self-service UGC. Public links use `ugc nofollow`, and
the server does not emit them as Schema.org `sameAs` until a future server-owned
identity-verification contract exists.

The `discoverEligible` workflow documented above remains a **Space discovery
and moderation** control only. Post reports and operator moderation also remain
active; neither is a prerequisite for publishing a Creator profile.

### Hub Space shares and work questions

`createLieuvaCreatorPost` accepts a free note or a note with a `space` object
containing `id`, `revision` and an optional `artworkId`. The write transaction
checks the public Creator profile, owner, active public non-guest Space,
publication time, expiry, exact revision and visible work. It stores only the
reference alongside the note. Sharing does not change access or placement.

The owner and authenticated followers can read an explicit share in the Hub.
On the public profile an attachment also requires a reviewed, index-eligible
Space and enabled profile placement. Each read resolves the current manifest.
A missing work, changed revision or restricted Space hides the entire attached
note. A private profile removes its posts from both projections. Post covers
require the exact revision and use no-store responses. Notifications omit
stored message previews and use the current actor profile. The Hub can request
an older discussion through `getMyLieuvaCreatorHome` with `postId` and optional
`postHandle` within the same access boundary.

Keep the attachment-aware Functions in place when rolling back Hosting once
the first Space post is stored. Older post readers could return the note text
without rechecking the attached Space. No new callable or client-side
Firestore permission is required.

## 5. Apply CORS once

The app reads Storage files as bounded blobs so Safari can release memory predictably. From the repository root:

```bash
gcloud auth login
gcloud config set project virtualartplattform
gcloud storage buckets update gs://virtualartplattform.firebasestorage.app \
  --cors-file=storage.cors.json
```

Add any future custom origin to `storage.cors.json`, then rerun the last command.

## 6. App Check and trusted room mutations

The current client initializes App Check only when
`VITE_FIREBASE_APPCHECK_SITE_KEY` is present. The trusted publication and
lifecycle Functions require a valid App Check token.

1. Open **Firebase Console → App Check → Apps → Web app**.
2. Register the existing LIEUVA web app with **reCAPTCHA Enterprise** and create
   a site key for `lieuva.com`, `www.lieuva.com`, and the retained
   `bbyw2hrnf6-boop.github.io` origin.
3. Add a GitHub repository variable named
   `VITE_FIREBASE_APPCHECK_SITE_KEY` containing that public site key.
4. Complete the email parameters in section 2 and the WIF/environment setup in
   section 8. The production gate validates all deployed Functions together; it
   intentionally does not offer a partial core-Functions bypass.
5. On the first deployment, enable Cloud Functions, Cloud Run, Cloud Build,
   Artifact Registry, Eventarc, and Cloud Scheduler APIs for this project if
   Google Cloud asks. The immutable Functions manifest requires
   `cloudscheduler.googleapis.com` for `resumeAuraAccountDeletions`.
   Until the verified combined release succeeds, publishing, visibility
   changes, Trash/restore, renewal, and ACL invitations intentionally fail
   closed instead of changing room data directly from the browser.
6. Promote the exact immutable policy artifact through the protected process in
   section 4. Do not paste rules in the Console or run an ad-hoc policy deploy.
7. Promote the verified Functions and Hosting artifact as described in section
   10, verify publishing and lifecycle actions, then enable
   App Check enforcement for **Cloud Functions, Firestore and Storage** in the
   Firebase Console. Use monitor mode first and review metrics before enforcing.
8. For local testing, register a Firebase App Check debug token and place it in
   an uncommitted `.env.local` as
   `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=...`. Never put a debug token in GitHub
   variables or a production bundle.

Publication starts with a 20-minute server permit. Initial public publication accepts
Firebase anonymous guests or verified Email/Password/Google accounts. Unverified
nonanonymous accounts must verify and are never silently replaced with guests.
Guests can start three new publications per UTC day and keep at most three active
Spaces; the commit and guest restore transactions recheck the active cap under a
per-owner quota lock. Verified accounts can start 20 new publications per UTC day.
Storage paths are immutable and bounded to one cover
plus the template artwork limit. Repeated revisions still require a current
verified Owner/Editor ACL and App Check.

A Studio scan uses the existing schema-v3 publication and revision paths.
Only a `white-cube` manifest can include the optional `scan` field. The
finalizer validates the same exact v1 or v2 plan used for private saves and
checks framed artwork and rotated object placements against its measured
geometry. Publishing shares that plan with the Space audience, including
dimensions, openings and retained furniture. Capture photos, measurement
text and private profile IDs are excluded. Verify a scanned creation and an
edited revision with synthetic fixtures when releasing Functions and Hosting.

Guest initial permits and final manifests carry server-authored `guestPublication:
true`. Guests may only initially publish public visibility with
`creatorProfileListed: false`; profile creation, admin and team access retain their
verified-account gates. The guest origin remains immutable through revisions,
UID-preserving account creation, placement toggles and lifecycle actions. Guest
Spaces are also excluded defensively from Creator profile projections and the
public attribution endpoint, even if their owner later creates a profile.

Explore uses the original trusted `publishedAt` plus exactly seven 24-hour days,
never `updatedAt`. Directory clients filter this deadline and re-evaluate mounted
cards at expiry/focus/reopen; Firestore public list reads remain possible after
this deadline because the room intentionally remains public. Bounded pagination
continues past ended placements (maximum 300 explicit-public records). Legacy
records without `visibility` remain direct-link compatible but require an
authorized explicit-public migration for client-side Discover placement.
The separate physical hosting lifetime remains the existing 365-day preview
(`retention: account-preview`), including its normal `expiresAt` cleanup. No new
TTL is introduced and legacy `guest-10-days` records are not migrated.

Release Functions and Hosting together before advertising guest publication.
Anonymous Auth must remain enabled and App Check enforced. No gallery or media
client-write permission is added; existing deployed rules/indexes remain valid.
Per-UID quotas are not per-person abuse protection: resetting an anonymous identity
can evade them, so the controlled-pilot/App Check/abuse-response launch conditions
still apply. Verify signup linking before promising cross-device ownership.

### WP3 trusted media rollout and legacy metadata scrub

New schema-v3 media is uploaded one bounded image at a time through the trusted
`uploadAuraGalleryAsset` callable. The browser cannot create, update, or delete
anything below `published/**`; the Function checks the current permit and
Owner/Editor state, decodes the bytes, derives the legacy-compatible final path
and metadata itself, and creates the object with an immutable generation
precondition. A manifest is committed only after all expected objects pass a
second trusted inspection. Do not re-enable direct client writes as a rollback.

Account avatars use `setAuraAccountAvatar`; Creator avatars and covers use their
existing trusted callables. Direct browser writes to those Storage paths are
denied. Each callable holds `accountMediaUploadLeases/{uid}` for at most 60
seconds, longer than its 30-second ceiling. Account deletion waits out a current
lease, claims the lease for the deletion ID, then performs the final media drain.
The lease collection is server-only and its `expiresAt` TTL removes stale rows.

Old objects may still carry Firebase download-token metadata or a revision
editor's raw `uploaderId` from deployments before this boundary. Remove both
with the guarded, bucket-authoritative migration.
The scan includes live, deleted, and orphaned objects under `published/`; it is
not driven by current gallery documents. Run it only after the server-owned
upload Function and compatible Hosting client are active:

```bash
export FIREBASE_PROJECT_ID='virtualartplattform'
export FIREBASE_STORAGE_BUCKET='virtualartplattform.firebasestorage.app'
export STORAGE_POLICY_MIGRATION_MODE='plan'
export STORAGE_POLICY_MIGRATION_MAX_OBJECTS='1000'
npm --prefix functions run maintenance:storage-policy
```

Plan mode is read-only. Repeat it with the reported
`STORAGE_POLICY_MIGRATION_START_AFTER` until `complete` is true, recording the
inspected and changed counts. Then remove that plan-only variable, change the
mode to `apply`, and invoke the same command until its persisted two-pass
checkpoint reports `complete: true`. Apply mode uses metageneration guards, a
single-writer lease, and `securityMaintenanceState/gallery-storage-metadata-v3`;
a crash is resumed rather than restarted. It also refuses to start unless
`STORAGE_POLICY_MIGRATION_CONFIRM` exactly equals
`virtualartplattform:gallery-storage-metadata-v3`. Set that confirmation only
after reviewing the complete plan. Finally run the complete plan scan again and
require `changedObjects: 0` on every page. Never delete the checkpoint or raise
the 10,000-object per-invocation cap to force completion.

```bash
unset STORAGE_POLICY_MIGRATION_START_AFTER
export STORAGE_POLICY_MIGRATION_MODE='apply'
export STORAGE_POLICY_MIGRATION_CONFIRM='virtualartplattform:gallery-storage-metadata-v3'
npm --prefix functions run maintenance:storage-policy
# After the apply and zero-change verification records are complete:
unset STORAGE_POLICY_MIGRATION_CONFIRM
```

Safe promotion order:

1. Pause publishing and updating from the controlled pilot.
2. Promote the Functions/Hosting artifact containing the server-owned upload
   callable and client, while the previous rules remain compatible.
3. Smoke one initial publication and one revision through the callable.
4. Promote the policy artifact that denies all browser writes below
   `published/**`.
5. Prove a direct authenticated Storage create is denied and the callable path
   still succeeds.
6. Run and record the complete plan, guarded two-pass apply, and zero-change
   verification plan above.
7. Resume pilot publishing only after exact Functions/rules/index/TTL parity is
   recorded.

## 7. Security contract

- Upload requires Firebase Authentication, App Check, and a current trusted permit. The callable—not the browser—derives the owner-scoped immutable path; new-room uploads require the Owner and revision uploads also allow a current Editor.
- Storage objects remain immutable. Live edits create a new asset revision and atomically move the existing gallery manifest to it.
- Covers are below 1 MiB; artworks below 2 MiB.
- Only supported image MIME types are accepted.
- Guests can build, autosave locally, use Walk Preview and publish public Spaces without an account or public profile. Explore placement is limited to seven days from first publication, not a seven-day hosting/deletion promise.
- Only verified accounts can create unlisted/private Spaces, revise live Spaces, use Creator profiles and manage team access. Guest initial publishing does not relax those gates.
- Unlisted rooms are readable by direct link but omitted from Discover.
- Private room metadata and images require the owner or an invited verified email.
- Owner, editor, and viewer roles are stored in a gallery member subcollection; the owner is implicit.
- Owners and Editors may update content under the same gallery ID/share URL. Only the owner may change visibility, renew, archive, restore, or move a room to Trash.
- Trash hides the room immediately and keeps a seven-day recovery window. Physical Firestore/Storage deletion is performed by the trusted cleanup worker, never by the browser.
- White Cube and Nocturne accept up to eight works; Grand Forum accepts fourteen.
- Local drafts remain in IndexedDB and never require Firebase.
- Account and Creator avatar/cover writes are callable-only and serialized with
  account deletion by a server-owned media lease.

### Report-only Content Security Policy

Hosting and server-rendered Space/Creator documents emit the same report-only
policy and `Reporting-Endpoints` value. `lieuvaCspReport` accepts only bounded
CSP media types, strips URL paths, queries, fragments, cookies and arbitrary
fields, suppresses duplicates, and rate-limits logs. Treat its telemetry as
security data: keep log access narrow and set an approved retention period.
The exact report-only candidate is also injected as an enforcing policy during
the local Chromium smoke; the Create/sample/WebGL path must complete without a
`securitypolicyviolation` before a release artifact is accepted.

Before changing `Content-Security-Policy-Report-Only` to an enforcing
`Content-Security-Policy`, observe a representative staging and production-pilot
window. Exercise Email/Password and Google Auth, App Check, Firestore, private
and public Storage reads, every callable, all three Space templates, WebGL
fallback, blob-backed media, PWA/service-worker update, and mobile Safari.
Resolve unexplained violations; do not add broad wildcard, `unsafe-eval`, data
connect, or arbitrary frame allowances merely to silence reports. Enforcement
is an approved follow-up release, not an automatic side effect of this WP3
change.

## 8. Lifecycle, cleanup and keyless GitHub authentication

At each room's `expiresAt`, Firestore and Storage rules stop public reads. A room
in Trash is hidden immediately and receives `purgeAt` seven days later.
`.github/workflows/cleanup.yml` deletes Storage objects first, then ACL records,
the gallery manifest, and any legacy artwork documents after either deadline.
Destructive expiry starts only after a five-minute settlement interval, longer
than the trusted upload/finalization leases, and Firestore deletes use the
queried update-time precondition so a renewed record is not removed from a
stale cleanup page.
Precondition conflicts do not count as successful deletion. A malformed asset
retirement is quarantined as `invalid` and left for operator reconciliation so
it cannot poison all later valid cleanup work.

Production promotion and cleanup use GitHub OIDC through Google Cloud Workload
Identity Federation (WIF). They do not use a long-lived JSON key. Do not create
or restore a Firebase service-account-key secret.

Configure the external trust once:

1. Create a WIF pool and OIDC provider in project `virtualartplattform` for
   `https://token.actions.githubusercontent.com/`. Restrict its provider-level
   attribute condition to immutable owner ID `278525962` and repository ID
   `1315998556`. Enforce the environment boundary on each service account with
   a repository-ID `principalSet://.../attribute.repository_id/1315998556`
   `roles/iam.workloadIdentityUser` binding. GitHub's protected deployment
   environments and the workflow's immutable-release checks enforce the
   production boundary. The expected environment subjects are:
   - `bbyw2hrnf6-boop/VirtualArtPlattform/.github/workflows/deploy.yml@refs/heads/main`
     with subject
     `repo:bbyw2hrnf6-boop/VirtualArtPlattform:environment:firebase-production`;
   - `bbyw2hrnf6-boop/VirtualArtPlattform/.github/workflows/cleanup.yml@refs/heads/main`
     with subject
     `repo:bbyw2hrnf6-boop/VirtualArtPlattform:environment:firebase-cleanup`;
   - `bbyw2hrnf6-boop/VirtualArtPlattform/.github/workflows/policy-deploy.yml@refs/heads/main`
     with subject
     `repo:bbyw2hrnf6-boop/VirtualArtPlattform:environment:firebase-policy-production`.
   Map `google.subject=assertion.sub` and the numeric owner/repository ID claims.
   Do not add provider-level `assertion.ref`, `assertion.workflow_ref`, or
   environment-subject comparisons: GitHub `workflow_run` OIDC tokens can make
   these checks reject otherwise valid promotion reruns. The exact environment
   boundary remains enforced by GitHub's protected environments and main-only
   workflow gates, while the workflow files themselves stay pinned to `main`.
   Do not trust a mutable repository
   name alone, an organization, or all GitHub repositories broadly.
2. Create separate deploy, cleanup, and policy service accounts. Grant the
   immutable repository-ID GitHub WIF principal set
   `roles/iam.workloadIdentityUser` only on their service
   accounts. The deploy identity needs only the Firebase Hosting/Functions and
   supporting Google Cloud permissions required by `deploy.yml`, including
   Cloud Scheduler job create/get/list/update/delete access for the declared
   recovery schedule (a reviewed `roles/cloudscheduler.admin` grant or an
   equivalent custom role). Keep `roles/cloudscheduler.serviceAgent` on the
   Google-managed Cloud Scheduler service agent only; never grant that
   service-agent role to the deploy identity. The cleanup
   identity needs Firestore read/delete plus Storage list/delete only for
   `virtualartplattform.firebasestorage.app`. The policy identity needs only
   Firebase Rules release/test/read permissions, Firestore index
   list/create/update readiness access, default-bucket discovery, and service
   usage. The workflow never passes `--force`; do not grant Owner.
3. Add these **repository or organization variables**. They must be available
   before any protected environment is entered because main `Verify` builds the
   immutable production artifact and the unprivileged deploy resolver validates
   it:
   - `VITE_FIREBASE_APPCHECK_SITE_KEY`;
   - `AURA_PUBLIC_APP_URL`;
   - `AURA_REPLY_TO`;
   - `AURA_LEGAL_FOOTER`;
   - optional `WP2_NOINDEX_PATH`, set to one exact pending `/spaces/{id}` or
     `/creators/{handle}` path.
4. Create and protect `firebase-production`, restrict it to `main`, require an
   independent reviewer, and add `FIREBASE_DEPLOY_SERVICE_ACCOUNT_EMAIL` plus
   `GCP_WORKLOAD_IDENTITY_PROVIDER`.
5. Create and protect `firebase-cleanup`, restrict it to `main`, and add
   `FIREBASE_CLEANUP_SERVICE_ACCOUNT_EMAIL` plus
   `GCP_WORKLOAD_IDENTITY_PROVIDER`. A common provider may instead be a shared
   repository/organization variable. Choose review rules compatible with
   whether scheduled cleanup should wait for a human.
6. Create and protect `firebase-policy-production`, restrict it to `main`,
   require an independent reviewer, and add
   `FIREBASE_POLICY_SERVICE_ACCOUNT_EMAIL` plus
   `GCP_WORKLOAD_IDENTITY_PROVIDER`. Keep this identity separate from the
   application deploy and cleanup identities.
7. Do not define environment-level overrides for the four production build
   variables. The artifact records their fingerprints, and a changed value at
   deploy time fails closed.
   While sender facts are pending, `WP2_MAIL_MODE: disabled` is committed in the
   workflows and schema-v2 release manifests record that state. Disabled mode
   accepts only explicit fail-closed placeholders. After the facts are supplied,
   change every workflow occurrence to `required` in the same reviewed commit.
8. Protect `main` with the pull-request quality gate. Then retain one successful
   main artifact/run record, approve one production promotion, and manually run
   cleanup once before relying on either operational path.

Main `Verify` compiles and browser-smokes the exact release, generates and
validates `functions/functions.yaml`, runs the Firestore/Storage emulator
authorization matrix, and uploads separate digest-bound application and policy
artifacts. The application artifact is initially a candidate: six one-worker
Chromium shards download and verify the same manifest/digest, then serve its
unchanged `dist` without rebuilding. Only success of the entire Verify run
(including all six shards) permits the existing deployment resolver to promote
it. Each shard stops at its first exhausted retry and has an 11-minute test
limit, 12-minute step limit and 15-minute job limit; blocking matrix failure cancels siblings.
Only the detailed house/pavilion walkthroughs tagged `@showcase-gpu` have an owner-approved
advisory software-GPU exception. Each of the four walks runs on a separate
runner with no retry and a 20-minute test limit. A slow draw in one scene
cannot consume another walk's time. Failures appear in the job summary and
retained traces. They do not block promotion. House route/image/model delivery and every other browser journey
remain blocking. The full local suite still runs these walkthroughs; physical
GPU/mobile performance qualification remains open.
Within the production release, only the protected deploy job receives
`id-token: write`; it deploys Functions and Hosting together without checkout,
application dependency installation, predeploy hooks, or a rebuild. It installs
only Firebase CLI `15.30.0` from its verified dedicated lock with lifecycle
scripts disabled. The Functions environment file is created with mode `0600`;
because artifact transport resets file modes, the privileged verifier restores
`0600` after download. A separate job then smokes production without a cloud
credential. Cleanup independently receives OIDC permission and mints a
short-lived scoped access token in its own environment. The complete release
sequence is recorded in
[WP2 — Deterministic Release Gate](audit/WP2-DETERMINISTIC-RELEASE-GATE.md).
The policy test and promotion contract is recorded in
[WP3 — Firebase Policy Gate](audit/WP3-FIREBASE-POLICY-GATE.md).

Firestore TTL is used only for Firestore-only managed-export checkpoints and
parts, short-lived completed account-deletion tombstones, and stale account-media
leases. Do not use it as a replacement for gallery cleanup: Firestore TTL cannot
remove related Storage objects or recursively delete subcollections.

## 9. Live verification

1. Promote the verified combined Functions and Hosting artifact, then promote
   its compatible policy artifact through the separately protected workflow.
2. Create a room with one small image and publish it.
3. Confirm an anonymous user under **Authentication → Users**.
4. Confirm one schema-v3 document under `galleries`.
5. Confirm `cover.webp` and `artworks/1.webp` under `published/{uid}/{galleryId}` in Storage.
6. Copy the share URL and open it in Chrome incognito and Safari private mode.
7. Confirm the pending room does not appear in Discover. Review its exact
   revision through the WP1 operator workflow, approve it, then confirm it
   appears and all images load.
8. Move the room to Trash, confirm the link closes, restore it, and confirm the same link reopens.
9. Create and verify an Email/Password account; then repeat with Google.
10. Publish one unlisted and one private room. Confirm unlisted is absent from Discover.
11. Invite a second verified email as Viewer, confirm it can enter the private room, and confirm an uninvited account cannot.
12. Run **GitHub Actions → Clean up expired galleries → Run workflow** and confirm zero or more successful deletions.
13. Open one owned room from Account, edit and update it, and confirm the original share URL now shows the revision.
14. Invite a second account as Editor and confirm it can update that same room but cannot manage access or delete it. Confirm a Viewer cannot edit.
15. Change and remove the account avatar through Account settings, then prove a
    direct authenticated Storage write to `profiles/{uid}/avatar.webp` is denied.
16. Exercise the managed account JSONL export and one isolated irreversible
    account deletion with forced interruption/scheduled resume; confirm Auth is
    removed last and only the documented pseudonymous evidence remains.

## 10. Clean Space URL delivery (WP5)

The canonical URL uses the existing Firestore publication ID:

`https://lieuva.com/spaces/{galleryId}`

No Firestore ID, collection, Storage path, callable name, ACL or revision
migration is involved. Main `Verify` prepares
`functions/generated/app-shell.html`, verifies it is byte-equal to the Hosting
`dist/index.html`, and includes both in one immutable release artifact.

### Current release order

1. Run the local gates:

   ```bash
   npm ci
   npm ci --prefix functions
   npm ci --prefix firebase-cli --ignore-scripts --no-audit --no-fund
   npm run check
   npm run check:functions
   npm run test:firebase-rules
   npm run test:browser-smoke:install
   npm run test:browser-smoke
   ```

2. Merge the reviewed revision to `main`. The `Verify` workflow reruns the
   non-build quality gate, then builds and smokes the exact production-configured
   Functions and Hosting artifact. It generates and validates
   `functions/functions.yaml`, records every file digest, strips Firebase
   predeploy hooks, and uploads the artifact for 30 days. The bundle has no
   `node_modules`; it carries dedicated lock metadata for the exact Firebase CLI
   instead. Compiled endpoint discovery accepts direct `export const` declarations
   and explicit named re-exports from local `.js` modules (including aliases),
   without importing or executing artifact code. It rejects unsupported export
   forms such as `export *`; missing, extra and duplicate endpoint names still
   fail the reviewed allowlist check. Regression fixtures cover the modular
   admin exports and immutable bundle assembly.
   The complete bundle is capped at 5,000 files and 320 MiB in both assembly
   and the independent credentialed verifier. The detailed showcase assets
   exceed the former 250 MiB cap (Hosting alone is about 280 MiB); this reviewed
   increase preserves their original texture and geometry quality. Browser
   and entry-chunk gates remain unchanged. Creation and verification report
   actual and maximum byte totals. Before pushing asset-heavy changes, also
   run the workflow's `wp2-release-artifact.mjs create` and `verify` commands
   locally against the production-configured build, generated Functions
   manifest and matching `GITHUB_SHA`; a preview build alone is insufficient.
3. Inspect the main Verify result, commit SHA, artifact ID, and archive digest.
   The automatic deploy resolves that exact successful push-to-main run. A
   manual deploy requires the full SHA of an unexpired successful main artifact.
4. The unprivileged resolver downloads and validates the artifact without WIF
   or a protected environment. Approve `firebase-production` only after this
   job passes.
5. The privileged job redownloads and rechecks the same bytes, authenticates
   with short-lived WIF credentials, and runs one combined
   `functions,hosting` deployment from the sanitized artifact. It performs no
   checkout, application dependency install, or build. It installs only the
   digest-bound Firebase CLI tree with lifecycle scripts disabled. Rules and
   indexes are not present in its Firebase config.
6. A separate unprivileged job redownloads the same artifact and smokes the live
   site without cloud credentials. Configure optional `WP2_NOINDEX_PATH` to
   include one exact pending Space or Creator in this check.
7. Inspect representative raw responses as well as the automated result:

   ```bash
   curl -i https://lieuva.com/spaces/PUBLIC_ID
   curl -i https://lieuva.com/spaces/UNLISTED_ID
   curl -i https://lieuva.com/spaces/PRIVATE_ID
   curl -i https://lieuva.com/spaces/does-not-exist
   curl -i https://lieuva.com/sitemap.xml
   ```

   Approved public HTML must contain current metadata and a self-canonical
   LIEUVA URL. Pending, unlisted, and private HTML must remain generic and
   `noindex`; missing Spaces return 404. The sitemap contains only currently
   approved, active, unexpired public URLs. Also verify the legacy `#/g/{id}`
   redirect, Auth actions, invitations, private access, PWA launch, refresh,
   back, and forward.

### Cache and privacy behavior

- Public Space HTML, cards and sitemap use a 60-second shared-cache lifetime and must revalidate.
- Unlisted/private/error responses use `private, no-store`.
- Public-to-private changes can remain in an already-populated edge cache for at most 60 seconds; protected media access is rechecked independently by `spaceCard`.
- The card endpoint never emits a Storage URL and refuses non-public content.

### Rollback

Manually dispatch the deploy workflow with the full SHA of a still-retained
previous successful-main artifact. The same validation, approval, combined
Functions/Hosting promotion, and credential-free smoke apply. Artifacts are
retained for 30 days. If the required artifact expired, revert the change on
`main` and let `Verify` produce a new reviewed artifact; do not rebuild old
bytes inside the deploy job.

If Firebase Hosting or the custom domain itself must be abandoned, the retained
GitHub Pages delivery remains the infrastructure fallback after traffic is
repointed. Do not delete Functions, Firestore documents, Storage objects, IDs,
revisions, or ACLs as a rollback mechanism. Existing `#/g/{id}` links retain
the durable publication ID and remain compatible with the legacy build.

## 11. Optional: migrate still-active legacy rooms

New rooms need no migration. To move old schema-v1 artwork Data URLs out of
Firestore, first export/backup Firestore, authenticate a named operator with
`gcloud`, and pass only a short-lived OAuth token to the guarded script:

```bash
gcloud auth login
gcloud config set project virtualartplattform
export FIREBASE_PROJECT_ID='virtualartplattform'
export FIREBASE_STORAGE_BUCKET='virtualartplattform.firebasestorage.app'
export GOOGLE_OAUTH_ACCESS_TOKEN="$(gcloud auth print-access-token)"
node scripts/migrate-gallery-assets-to-storage.mjs --execute
unset GOOGLE_OAUTH_ACCESS_TOKEN
```

Without `--execute`, the script exits before any network request. Review the
operator identity, exact project and backup first. The script keeps legacy
artwork documents until their normal scheduled expiry cleanup, providing a
rollback window. Never print, persist or commit the access token.

## 12. Troubleshooting

- `storage/unauthorized`: direct gallery/avatar writes are intentionally denied;
  publish current `storage.rules` and use the matching trusted callable through
  the compatible client.
- `storage/bucket-not-found`: confirm Blaze and the exact default bucket name.
- CORS error: apply `storage.cors.json` and include the current origin.
- `firestore/permission-denied`: publish current `firestore.rules` to the same project.
- `auth/unauthorized-domain`: add the hostname under Authorized domains.
- Callable returns `failed-precondition` before deployment: register App Check,
  publish both rule files, configure the production variables, then promote the
  verified combined Functions and Hosting artifact.
- Callable returns `internal`, or its `europe-west1` endpoint returns HTTP 404:
  the Functions are not deployed. Complete sections 6, 8, and 10 and promote a
  verified main artifact; the email extension's SMTP setup remains independent
  of the room callable runtime.
- Cleanup/deploy reports a missing or invalid identity variable: confirm the
  full `GCP_WORKLOAD_IDENTITY_PROVIDER` resource name and the applicable
  `FIREBASE_CLEANUP_SERVICE_ACCOUNT_EMAIL` or
  `FIREBASE_DEPLOY_SERVICE_ACCOUNT_EMAIL` GitHub variable.
- WIF authentication returns `permission_denied`: verify the provider's exact
  repository/workflow/environment attribute condition and the service account's
  `roles/iam.workloadIdentityUser` binding. If authentication succeeds but an
  operation returns 403, inspect that identity's least-privilege Firebase,
  Firestore or Storage IAM grants; do not fall back to a JSON key or Owner.
- Share link has metadata but missing images: verify Storage rules, CORS, object expiry metadata, and object paths.

Official references: [Storage web setup](https://firebase.google.com/docs/storage/web/start), [Storage rules](https://firebase.google.com/docs/storage/security), [billing requirement](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024), [Anonymous Auth](https://firebase.google.com/docs/auth/web/anonymous-auth).
