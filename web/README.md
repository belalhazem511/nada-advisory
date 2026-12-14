# Nada Advisory web application

This directory contains the Next.js application. The public design, owner workspace, API, storage drivers, and database scripts live here. Use Node.js 22 for local development, matching the GitHub Actions workflow; `package.json` does not declare an `engines` range. CI uses the npm version bundled with setup-node; the project does not pin a separate npm version.

## Local setup

Run commands from `web/`:

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Set a unique `ADMIN_PASSWORD` of at least 12 characters and an `ADMIN_SESSION_SECRET` of at least 32 characters in the private `.env.local`. The application signs an HTTP-only admin session cookie; production cookies are secure and require HTTPS. Keep local data and credentials out of Git.

Admin sessions are HMAC-SHA256 signed, expire after eight hours, and include a session version that is checked against persistent authentication state on each protected request. Logout atomically increments that version, revoking every previously issued owner session. The SQL driver reads and updates a singleton `AuthState` row shared across instances; the JSON driver persists the state in `store.json` using its atomic write queue and supports one application process only. Missing legacy JSON state is initialized once with a random version and a sticky initialization marker; if that marker exists but the state is missing or malformed, authorization fails closed. Rotating `ADMIN_SESSION_SECRET` also invalidates all sessions. Include authentication state in backups. After restoring an older backup, the safe default is to rotate `ADMIN_SESSION_SECRET` before reopening traffic; advancing the session version alone is insufficient unless the new value is independently guaranteed never to match any previously issued session.

By default, local development should use JSON storage:

```text
STORE_DRIVER=json
NADA_DATA_DIR=<optional path for this developer's local data>
```

Without `NADA_DATA_DIR`, the JSON store uses `web/.nada-data/store.json`. The driver serializes writes within one process and uses a temporary file plus rename; it is not a multi-process or distributed store. Use isolated temporary data for tests and destructive QA.

## Optional services

### SQL Server

Set `STORE_DRIVER=sqlserver`, `DATABASE_CONNECTION_STRING`, and optionally `DB_SCHEMA` (defaults to `dbo`) to use SQL Server. If `STORE_DRIVER` is unset, a configured `DATABASE_CONNECTION_STRING` selects SQL Server; otherwise the application uses JSON. Schema definitions are in `lib/db/ddl.sql`; `npm run db:migrate` applies them, `npm run db:import` imports a legacy JSON store and media, and `npm run db:gc` audits/cleans media. These commands can affect persistent data: review their scripts and backups before deliberate use. Never point local tests at shared or production services.

`db:import -- --dry-run` now performs a read-only whole-dataset preflight: it rejects invalid or duplicate records, unsupported fields, missing or unsafe media files, and conflicting target files before any SQL connection or filesystem write. It does not truncate or silently replace invalid values. A real import still cannot make SQL commits and filesystem writes atomic; if SQL rolls back after a media copy, the copied file is retained and the source JSON/media remain available for recovery. Review the target and backups before any deliberate import. JSON authentication state (`authState`, `authStateInitialized`) is recognized but excluded from the import plan: SQL Server keeps its own `AuthState` row, so `db:import` is not an authentication-state recovery tool. After restoring an older backup, rotate `ADMIN_SESSION_SECRET` before reopening traffic; a session-version increment alone is insufficient unless the new value is independently guaranteed never to match any previously issued session. A blank `NADA_DATA_DIR` or `--dir` is treated as unset rather than as the current working directory. An explicitly saved empty page layout is written as a sentinel `PageLayoutBlock` row so it survives re-reading without restoring defaults. If a commit acknowledgement is lost, the script leaves copied media in place and reports the outcome as unknown; it never claims a rollback it cannot verify.

The SQL schema stores content and submission records plus a media registry, image assignments, and the singleton `AuthState` row (`Id`, `SessionVersion`, `UpdatedAt`). The idempotent migration seeds a random initial session version only when the singleton row is absent and never resets an existing value. SQL stores Cloudinary URLs and metadata, not Cloudinary image bytes. The JSON and SQL drivers share a TypeScript interface but have different persistence constraints; SQL writes validate the schema limits before saving.

For SQL deployment, back up the target database first, run `npm run db:migrate` once with a migration identity authorized to create the application schema/table, then deploy the application version that reads `AuthState`. Existing pre-feature cookies are versionless and will be rejected after rollout; owners must sign in again. The runtime identity needs the existing application table permissions plus `SELECT` and `UPDATE` on `AuthState`; it does not need DDL permissions. Do not allow application traffic to reach a partially migrated SQL schema: missing or unreadable authentication state denies admin authorization and login fails safely.

### Cloudinary

New image uploads require `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`. `CLOUDINARY_FOLDER` is optional and defaults to `nada-advisory`. New uploads are stored in Cloudinary for either store driver. Legacy disk images remain supported through `/api/visual-media` from `MEDIA_ROOT` (default `<web>/.media`); `MEDIA_URL_BASE` can set their public URL prefix. Keep the legacy media directory available until those old references are migrated.

SQL media metadata lookups issue a bounded `HEAD` request only for the configured Cloudinary cloud's standard HTTPS delivery path or an explicitly approved HTTPS origin in `CLOUDINARY_DELIVERY_ORIGINS` (comma-separated origins, such as `https://<approved-cdn-host>`; origins only, with no path, query, or fragment). Redirects are not followed. Configure custom delivery origins only after confirming their ownership and DNS/hosting controls. Unapproved, malformed, or redirected URLs return an unknown size without making a further request. Automatic orphan deletion is deferred in both storage drivers because selection and reference updates are not coordinated; this can retain orphaned media and SQL registry rows until a separately coordinated maintenance process is approved.

### Image upload validation

Admin artwork and visual-editor uploads accept still JPEG, PNG, and WebP images up to 5 MiB compressed, 10,000 pixels per edge, and 40 million total pixels. Animated or multi-page images are rejected. Both routes use `lib/image-validation.ts` for container checks, decoder format matching, pixel limits, and full pixel decoding before Cloudinary upload. PNG chunk boundaries, CRCs, and the required final IEND chunk are checked; JPEG and WebP boundaries are checked alongside Sharp decoding.

Sharp is a direct runtime dependency. Use the project's Node.js 22 CI runtime (Sharp and Next require Node.js 20.9 or newer) and install with `npm ci` so the native binary for the current OS and architecture is selected. An isolated production build and built-runtime media smoke test passed on Windows with Node.js v24.15.0. The Linux production artifact still needs platform verification. Validation is limited to one active and one waiting operation per Node process; a full queue returns HTTP 503 with `Retry-After: 1`. These process-local limits do not cap aggregate work across instances.

Additional process-local capacity bounds are: Cloudinary HTTP operations allow two active calls and one waiter; SMTP notifications allow two active sends and four waiters; JSON and SQL store writes allow one active write and eight waiting mutations per process. Saturated Cloudinary or store writes return HTTP 503 with `Retry-After: 1`; a saturated notification is recorded as `Failed` for the existing admin retry path. Cloudinary metadata HEAD checks skip work when the provider gate is full, leaving byte length unknown rather than delaying the SQL write. SQL Server still uses its transaction-owned application lock across all instances. Platform request/body limits, instance concurrency, and distributed abuse controls must be configured and verified separately; these local limits are not global capacity guarantees.

Editor POST routes apply a shared 90-second request deadline (`EDITOR_REQUEST_DEADLINE_MS`) to cancellable preparation: reading the up-to-8-MiB body, waiting for an image-validation slot, and waiting for or executing the Cloudinary upload (whose own timeout is 60 seconds). The deadline is combined with the client request signal; an aborted request or an expired deadline returns HTTP 408 with `Retry-After: 1`, while a saturated queue still returns HTTP 503. The Cloudinary upload now runs before the store write lock, so network work no longer holds a SQL transaction or the JSON write queue open. The durable admin session is revalidated immediately before persistence, so a session revoked during a lengthy upload prevents that write; a narrow revoke-to-commit race remains because authentication is not bound to the transaction itself. Waiting for the local write queue is cancellable, but once a write begins it runs to atomic completion even if the request signal later aborts. An upload is discarded only when persistence definitely did not occur; if a SQL commit outcome cannot be confirmed, the uploaded asset is retained rather than risking deletion of an image the commit may reference. Protected routes also revalidate the session after reading the request body, so a logout or revocation that happens while a body is in flight cannot authorize a write, and a response failure after a successful commit keeps the uploaded asset in both routes. Admin retry notifications run inside the same authorized store mutation: concurrent retries send at most once, a logout queues behind an in-flight send, and a row already marked `Sent` is not emailed again. An `AbortSignal` does not interrupt an already-running libvips decode or SQL transaction. Sharp's own 10-second timeout bounds an active decode, and the SQL `sp_getapplock` `@LockTimeout` (10 seconds) bounds only acquisition of the cross-instance store lock — it is not a transaction-execution deadline. This is not a verified hard end-to-end execution bound, and platform request limits still need to be configured.

Before either upload endpoint calls Cloudinary, the shared pipeline removes known private metadata from the image container. JPEG XMP, comments, and other APP segments are removed except JFIF density, Adobe color-transform, and ICC segments; JFIF thumbnails are discarded. EXIF is rebuilt to retain standard Orientation, Artist, and Copyright tags. Progressive scan payloads are parsed across scan boundaries and preserved. PNG EXIF is similarly reduced; text chunks are removed except supported Author/Copyright fields, unknown ancillary chunks are dropped, and known color, rendering, and transparency chunks such as iCCP, gAMA, cHRM, sRGB, and tRNS are retained. APNG is rejected. WebP XMP and unknown chunks are removed, while image, alpha, ICC, and filtered EXIF chunks are retained. Ambiguous duplicate EXIF chunks are rejected.

Sanitization rewrites only container metadata and checksums: JPEG entropy-coded scan payloads, PNG IDAT payloads, and WebP image/alpha payloads remain byte-for-byte unchanged. The pipeline does not resize, recompress, rotate, or re-encode pixels. Synthetic tests compare decoded pixels, ICC profiles, alpha, and supported orientation/attribution data, and verify both upload routes send sanitized bytes to the mocked provider. This is a bounded format-specific sanitizer, not a guarantee that every possible metadata encoding is removed: preserved color profiles and technical rendering chunks may contain ancillary information, and data embedded inside compressed pixels cannot be separated without changing image content. Cloudinary delivery behavior remains unverified.

The 40 MP cap can represent about 153 MiB of raw RGBA pixels before decoder, request, and runtime overhead. Sharp's native decode has a 10-second processing timeout; its clock excludes time waiting for a libuv worker, and the timeout does not bound the preceding JavaScript container checks. The route deadline bounds queue waiting, but an already-running native decode is only stopped by Sharp's own timeout. Production hosting limits and memory behavior must still be verified.

### SMTP notifications

Email is optional. Configure `SMTP_HOST`, `SMTP_PORT` (default `587`), `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` (or `APP_PASSWORD` / `SMTP_PASS`), `NOTIFY_FROM`, and `NOTIFY_TO`. `APP_URL` supplies the dashboard link included in notifications. Contact and tour requests are notified; reviews are not emailed. If SMTP is absent or delivery fails, the request remains stored and its delivery state reports the outcome; an email is not a tour booking confirmation.

### Public URL and SEO

`NEXT_PUBLIC_SITE_URL` is the centralized public origin used for canonical and sitemap URLs; it is inlined at build time. If absent, the application uses its configured production fallback. Set it to the deployment’s HTTPS origin before building. `APP_URL` is a separate server-side notification link setting.

### Content Security Policy

Production page and API responses receive a fresh 128-bit nonce from `src/proxy.ts`. The nonce-based policy is enforced in production; `script-src` uses the nonce plus `strict-dynamic` and has no `unsafe-inline` or `unsafe-eval`. Next.js 16.5 receives the same policy on the forwarded request and response so it can nonce framework scripts and styles. The early theme/entrance bootstrap uses that request nonce. Static JavaScript, CSS, image-optimizer, and favicon assets bypass Proxy; they are same-origin resources.

`img-src` permits same-origin, data, and blob images, Cloudinary’s standard HTTPS delivery origin, and only valid HTTPS origins explicitly listed in `CLOUDINARY_DELIVERY_ORIGINS`. `style-src 'unsafe-inline'` remains because the approved React/Framer Motion interface uses inline style attributes. Production does not allow inline scripts or eval. In development, the previous four-directive CSP remains enforced and the nonce candidate is Report-Only; development adds `unsafe-eval` to that report policy for Next.js debugging. Other security headers stay in `next.config.ts`, and API `Cache-Control: no-store` remains in force.

An earlier CSP-batch production candidate run exercised Microsoft Edge against the public pages at 1440, 768, and 390 pixels with zero CSP violation events and zero hydration errors (reporting 390px horizontal overflow on the five public pages, with no layout changes made in that batch). In the final Batch 6 closeout (reported external-agent execution by FreeBuff), production browser verification passed `15/15` checks using Microsoft Edge and Playwright against an isolated production build over HTTPS localhost with matching `NEXT_PUBLIC_SITE_URL` at build and runtime and an identical browser origin, with no weakening of origin security (`0` page errors, `0` CSP violations, and `3` expected HTTP `401`/`400` network messages). Full desktop visual review, full 768px visual review, actual browser image upload, gallery add/remove through browser, and mouse drag-and-drop ordering remain **NOT TESTED** in the Batch 6 closeout run. CSP does not replace authorization, output encoding, trusted origin checks, or image URL validation.

State-changing API requests validate `Origin` against `NEXT_PUBLIC_SITE_URL` (scheme, hostname, and port) and require the incoming `Host` to match that public host. Configure `NEXT_PUBLIC_SITE_URL` to the exact HTTPS origin for every production/custom domain before building. Reverse proxies must preserve the public `Host` header; the application does not trust `X-Forwarded-Host` or `X-Forwarded-Proto` for CSRF decisions. If `Origin` is absent, only `Sec-Fetch-Site: same-origin` with a matching `Host` is accepted. Without an explicit site URL, non-production loopback development derives its expected origin from the request; production uses the documented public fallback.

Login and submission rate limits are fixed-window, process-local limits. They reset when a process restarts, are not shared between workers or instances, and can be bypassed across a scaled deployment by distributing requests. When the runtime sets `VERCEL=1`, the key may use `X-Vercel-Forwarded-For`; on other deployments, forwarded client-address headers are ignored and callers share a per-process fallback bucket. Do not enable trust in a generic forwarded header without configuring and verifying the exact trusted proxy chain and having the edge overwrite client-supplied values. On Vercel, verify the deployed runtime exposes the expected `VERCEL` value and that the platform constructs this header as documented for the selected runtime. Other platforms need their own configuration review; this application does not infer proxy trust from a hosting name or header. Production deployments should apply rate limiting at the hosting edge/WAF or a separately provisioned distributed limiter, with per-client and aggregate limits appropriate to the selected platform. Platform-specific header behavior, edge configuration, and limits must be verified in that platform's deployment environment; the in-process limits remain a secondary safeguard.

### Media retention and maintenance cleanup

Automatic orphan deletion is disabled in both storage drivers. Replaced, removed, or unreferenced assets and SQL `MediaFile` registry rows are retained because a reference can be added after an orphan scan, and Cloudinary deletion cannot be made atomic with the store transaction. `npm run db:gc` is report-only by default: it checks Cloudinary URLs and legacy disk files, and reports missing images, unreferenced legacy files, hash drift, and entries it could not safely verify. Unknown Cloudinary results and hash drift are not grounds for deletion.

Treat any cleanup as a planned maintenance operation. First rehearse the report against a recent backup or non-production copy; back up the SQL database and the complete legacy media directory together, confirm the Cloudinary account recovery path, and pause admin/editor uploads and other media-reference writes for the maintenance window. Run `npm run db:gc` without deletion flags and review every reported item against current store references and recovery sources. Do not delete Cloudinary assets with this script. Its `--apply` option deletes unreferenced legacy disk files, while `--delete-missing-rows` removes missing-image registry rows and their VisualImage, GalleryPhoto, and ArtworkMedia assignments; either action is irreversible without the backups and must be explicitly reviewed and approved for the selected environment. After any approved cleanup, rerun the report, verify the public/admin image paths, and keep the backups until recovery has been confirmed. Do not automate these destructive flags or use them during normal application traffic.

## Tests and CI

```powershell
npm run typecheck
npm run lint
npm test
npm run test:behavior
```

`npm test` runs isolated API/storage tests, mocked media and SQL adapter tests, SEO assertions, request-hardening tests, editor-order tests, perspective-merging tests, and the Batch 6 route (`tests/batch6.cjs`) and maintenance (`tests/batch6-maintenance.cjs`) suites. `test:behavior` is an additional behavior harness; it is not part of the normal test chain. The tests do not validate a real SQL Server, Cloudinary account, SMTP mailbox, or full browser experience.

Prettier formatting is applied selectively per `.prettierignore` rather than repo-wide. Five manually formatted files are intentionally excluded from Prettier and must not be reformatted:

- `src/app/about/page.tsx`
- `src/app/contact/page.tsx`
- `src/app/services/page.tsx`
- `src/app/private-gallery-tours/page.tsx`
- `src/features/editor/components/section-toolbar.tsx`

The tracked workflow is `../.github/workflows/ci.yml`. It runs on Node.js 22, installs with `npm ci`, runs typecheck and `npm test`, then builds. The workflow sets JSON storage and a temporary data directory; it does not configure production integrations.

Verification provenance (Batch 6 closeout - reported external-agent execution): on Windows with Node.js `v24.15.0`, synthetic credentials, isolated JSON storage, and Cloudinary/SMTP/SQL disabled, FreeBuff reported an isolated production build (`PASS`, retaining the existing Turbopack dynamic `MEDIA_ROOT` tracing warning at `lib/media.mjs:28`), `23/23` HTTP checks passing, `15/15` Microsoft Edge + Playwright browser checks passing against an isolated HTTPS localhost production build (`NEXT_PUBLIC_SITE_URL` matched at build and runtime, identical browser origin, no weakening of origin security, `0` page errors, `0` CSP violations, `3` expected HTTP `401`/`400` network messages), `npm test` `PASS` (Batch 6 `28/28`, Maintenance `6/6`), TypeScript `PASS`, ESLint `0` errors and `8` existing warnings, Prettier `PASS` on allowed source files (five manually formatted files intentionally excluded by `.prettierignore`), and `git diff --check` clean. Earlier OpenCode Batch 6 corrective work also executed typecheck/lint/tests/build; its earlier production-browser origin-mismatch note is superseded by FreeBuff's matched-origin HTTPS localhost production run.

### Latest Browser QA — December 14, 2026 (Antigravity, reported external-agent execution)

Recorded from Antigravity's reported execution (not independently re-executed by OpenCode). All browser checks used synthetic JSON storage and mocked Cloudinary; no live SQL Server, SMTP, or Cloudinary integration was tested.

- **Result:** Responsive PASS; Image Upload PASS; Gallery 6/6 PASS; Drag & Drop 9/9 PASS; Accessibility 6/6 PASS; Security PASS; Full Browser QA 27/27 PASS.
- **Harness:** original Playwright harness issues were reported and corrected by Antigravity before the passing run (details as reported; no harness source changes are part of this closeout).
- **Evidence (reported):** gallery 6/6, drag-and-drop 9/9, accessibility 6/6, security/session verification, full 27/27 pass.
- **Automated (reported):** `npm test` `PASS` (18 test files). TypeScript `PASS`. ESLint `0` errors, `8` existing warnings. Isolated production build `PASS`. CSP `PASS`.
- **Non-blocking existing warnings:** 8 existing ESLint warnings; existing Turbopack dynamic MEDIA_ROOT tracing warning (lib/media.mjs:28).
- **NOT TESTED (external):** real SQL Server migration/concurrency and multi-instance session revocation; live Cloudinary upload/delivery/deletion; live SMTP delivery; Linux Node.js 22 and Sharp native compatibility; hosting execution/memory limits and trusted proxy configuration; distributed/edge rate limiting; production backup and restore.
- **NOT TESTED (browser, beyond reported mocked pass):** full desktop visual review; full 768px visual review; actual image upload through browser against real/live storage; gallery add/remove photo through browser against real/live storage; actual mouse drag-and-drop ordering beyond the reported 9/9 harness checks.

A manual owner review of the website/admin interface is reported separately with no screenshots or logs stored in this repository. No committed E2E suite exists in 	ests/; @playwright/test is installed in devDependencies.

## Architecture and developer navigation

- `src/app/` defines App Router pages, layouts, metadata, robots/sitemap handlers, and API route handlers.
- `src/features/` contains page sections and feature UI. Homepage sections are in `features/home/sections`; other page sections are in `features/about`, `features/services`, `features/art-perspectives`, `features/private-gallery-tours`, and `features/contact`.
- `src/lib/section-catalog.tsx` maps editor section types to their feature components. Keep it aligned with `src/shared/constants/sections.ts` and `lib/section-types.json`.
- `src/shared/` contains shared header/footer, theme control, content context, types, navigation/constants, and scroll/motion helpers.
- `src/services/` contains browser-side API clients for admin, submissions, and visual editing.
- `src/config/` contains public runtime configuration and SEO metadata helpers.
- `lib/` is server-side: store selection and drivers, auth and SMTP helpers, Cloudinary/media utilities, and database pool/schema access. `lib/db/` holds SQL DDL and connection-pool code.
- `scripts/` contains manual database migration/import and media cleanup utilities. Review and back up data before running them.
- `tests/` contains Node-based tests; route tests use isolated temporary JSON data and mocked integrations.
- `public/` contains artwork, brand assets, and editor template previews. Do not reformat or regenerate assets as part of source work.

For a focused change, start at the route in `src/app/`, follow its feature component, then trace data calls through `src/services/` to the corresponding `src/app/api/` route and `lib/` implementation.

| Area                              | Main files                                                                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Homepage sections                 | `src/app/page.tsx`, `src/features/home/sections/`, `src/lib/section-catalog.tsx`                                                          |
| About                             | `src/app/about/page.tsx`, `src/features/about/sections/`                                                                                  |
| Services                          | `src/app/services/page.tsx`, `src/features/services/sections/`                                                                            |
| Private gallery tours             | `src/app/private-gallery-tours/page.tsx`, `src/features/private-gallery-tours/sections/`                                                  |
| Contact form                      | `src/features/contact/sections/contact-form.tsx`, `src/features/requests/components/request-form.tsx`, `src/app/api/submissions/route.ts` |
| Header and footer                 | `src/shared/components/header.tsx`, `footer.tsx`, `mobile-menu.tsx`, `navigation-links.tsx`                                               |
| Themes and tokens                 | `src/shared/components/theme-toggle.tsx`, `src/app/styles/theme.css`, imported from `src/app/globals.css`                                 |
| Galleries                         | `src/features/gallery/components/`, `src/features/art-perspectives/sections/`                                                             |
| Visual editor                     | `src/features/editor/`, `src/shared/components/editable-image.tsx`, `src/app/api/visual/route.ts`, `src/lib/section-catalog.tsx`          |
| Reviews                           | `src/app/admin/reviews/page.tsx`, `src/features/reviews/components/testimonials.tsx`, `src/app/api/submissions/route.ts`                  |
| APIs and browser services         | `src/app/api/`, `src/services/`                                                                                                           |
| Authentication and request guards | `lib/store-common.ts`, `lib/api-guards.ts`, admin API route                                                                               |
| Storage and SQL validation        | `lib/store.ts`, `lib/store-json.ts`, `lib/store-sql.ts`, `lib/store-sql-validation.ts`, `lib/db/`                                         |
| Cloudinary and legacy media       | `lib/cloudinary.mjs`, `lib/media-files.ts`, `lib/media.mjs`, visual media API route                                                       |
| SMTP                              | `lib/store-common.ts`, `lib/email-template.ts`                                                                                            |
| SEO                               | `src/config/seo.ts`, `src/config/env.public.ts`, page metadata, `src/app/robots.ts`, `src/app/sitemap.ts`                                 |
| Automated tests                   | `tests/` and the `test` script in `package.json`                                                                                          |

## Deployment, backups, and known limits

Production deployment needs HTTPS, private environment configuration, durable SQL Server storage if using the SQL driver, Cloudinary access for new uploads, and an explicitly verified SMTP setup if notifications are required. Run the schema migration only against the intended database after backup and review. The JSON driver is intended for isolated local development or a single process with durable storage; it is not distributed persistence. Rate limiting is process-local, not a shared production rate-limit service.

Back up SQL Server data together with the legacy media directory when legacy local images remain, and maintain separate Cloudinary asset/account recovery arrangements. Restore SQL and media as a coordinated set and test the recovery procedure. Authentication state must be included in SQL and JSON backups. After restoring an older backup, keep the application behind maintenance access and rotate `ADMIN_SESSION_SECRET` before reopening traffic; this is the safe default. Advancing `AuthState.SessionVersion` (SQL) or replacing the JSON `authState.sessionVersion` is insufficient on its own unless the new value is independently guaranteed never to match any previously issued session. For SQL, perform any version change with a reviewed DBA operation before reopening application traffic. Automatic orphan cleanup is deferred, so unused Cloudinary assets and registry rows may be retained; do not delete them without a coordinated reference check.

**Release Decision:** `CONDITIONAL GO — READY FOR STAGING`. Local implementation, automated tests (`npm test`, Batch 6 `28/28`, Maintenance `6/6`), TypeScript, ESLint (`0` errors, `8` existing warnings), Prettier on allowed source files, `git diff --check`, isolated production build, `23/23` HTTP checks, and `15/15` Edge/Playwright HTTPS localhost production browser checks passed according to the supplied FreeBuff external-agent evidence on Windows with Node.js `v24.15.0` (synthetic credentials, isolated JSON storage, Cloudinary/SMTP/SQL disabled). Public production launch remains conditional on the following unverified external and browser requirements:

- Real SQL Server migration and concurrency (`db:migrate`, locking, rollback, load)
- Multi-instance session revocation (`AuthState.SessionVersion` across instances)
- Live Cloudinary upload/delivery/deletion
- Live SMTP delivery
- Linux Node.js 22 and Sharp compatibility
- Hosting limits and trusted proxy configuration (HTTPS/HSTS, preserved `Host`, memory, body/timeout limits)
- Distributed/edge rate limiting
- Production backup and restore drills (SQL + `MEDIA_ROOT` + `AuthState` + secret rotation)
- Remaining browser visual and interaction coverage (**NOT TESTED**): full desktop visual review, full 768px visual review, actual browser image upload, gallery add/remove through browser, and mouse drag-and-drop ordering

For the verified 6-step owner editing workflow (sign in at `/admin` -> redirect to `/` in visitor preview mode -> select **Edit website** -> Visual Editor opens -> edit and save content -> return to visitor preview), see [`OWNER_EDITOR_GUIDE.md`](OWNER_EDITOR_GUIDE.md). For full QA provenance and closeout status, see [`../FINAL_QA.md`](../FINAL_QA.md) and [`../FINAL_QA_STATUS.md`](../FINAL_QA_STATUS.md); earlier repository-root `SETUP.md` and `docs/` files describe earlier snapshots unless explicitly marked current.
