# Nada Advisory — final QA status and handover

**Release Decision: `CONDITIONAL GO — READY FOR STAGING`**

Local implementation, automated checks, production build, HTTP smoke checks, and HTTPS localhost production browser verification have passed according to the supplied external-agent evidence (FreeBuff Batch 6 closeout report, building on the prior OpenCode Batch 6 corrective pass). Public production launch remains **conditional** on completing the external staging/production checks and remaining browser coverage listed below.

> **Closeout note (Batch 6 final documentation):** This closeout records the latest reported FreeBuff verification results as external-agent execution (not re-executed during documentation closeout), corrects earlier outdated notes regarding Prettier exclusions and production browser origin blocking, documents the verified 6-step owner workflow, and preserves prior Batch 6 corrective, Batch 2, and historical handover records for traceability.

## Verification provenance

| Source                                                                  | What it covers                                                                                                                                                                                                                                                                                                                                         | Limits & provenance                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reported FreeBuff verification (Batch 6 closeout, current working tree) | Isolated production build (`PASS`), HTTP checks (`23/23`), Microsoft Edge + Playwright HTTPS localhost production browser checks (`15/15`), `npm test` (`PASS`), Batch 6 (`28/28`), Maintenance (`6/6`), TypeScript (`PASS`), ESLint (`0` errors, `8` existing warnings), Prettier on allowed source files (`PASS`), `git diff --check` (`clean`)      | **Reported external-agent execution** (FreeBuff, not independently re-executed in closeout). Ran on Windows with Node.js `v24.15.0`, synthetic credentials, isolated JSON storage, and Cloudinary/SMTP/SQL disabled. Production build retains the existing dynamic `MEDIA_ROOT` tracing warning at `lib/media.mjs:28`. Five manually formatted files are intentionally excluded from Prettier. Five browser coverage areas remain **NOT TESTED**. |
| Earlier OpenCode Batch 6 corrective pass                                | Reproduced and fixed 11 deterministic route failures and 5 maintenance-script failures; verified `28/28` and `6/6` alongside typecheck, lint, `npm test`, and isolated build                                                                                                                                                                           | Earlier working-tree pass on Windows / Node.js `v24.15.0` with isolated synthetic JSON storage and mocked providers. Its earlier development-only browser note (production browser check previously blocked by `.env.local` origin mismatch against `127.0.0.1:3117`) and blanket Prettier phrasing are **superseded** by the FreeBuff closeout verification and Prettier exclusion details below.                                                |
| Previously reported Codex verification (historical handover below)      | Original cleanup, 17 API route smoke tests, 52 retained image files decoded, 8 submission records preserved, 7 unreferenced uploads removed                                                                                                                                                                                                            | Reported for an earlier snapshot; not re-executed in Batch 6 and not independently reproducible from stored logs in this repository.                                                                                                                                                                                                                                                                                                              |
| Owner-performed manual website review (reported)                        | Human review of the public site and admin interface                                                                                                                                                                                                                                                                                                    | Reported by the owner; no screenshots, recordings, dated logs, or test matrix are stored in this repository.                                                                                                                                                                                                                                                                                                                                      |
| Mocked SQL/provider verification                                        | SQL adapter, schema validation, import preflight, Cloudinary and SMTP failure paths                                                                                                                                                                                                                                                                    | Mocks only; no real SQL Server, Cloudinary account, or SMTP mailbox was contacted.                                                                                                                                                                                                                                                                                                                                                                |
| Unverified external requirements                                        | Real SQL Server migration and concurrency, multi-instance session revocation, live Cloudinary upload/delivery/deletion, live SMTP delivery, Linux Node.js 22 and Sharp compatibility, hosting limits and trusted proxy configuration, distributed/edge rate limiting, production backup and restore, remaining browser visual and interaction coverage | **NOT PASSED / NOT VERIFIED.** Require dedicated staging/production verification and recorded evidence before public launch.                                                                                                                                                                                                                                                                                                                      |

## Latest Final Verification — FreeBuff (reported, Batch 6 closeout)

The following results are recorded directly from the reported FreeBuff external-agent verification run (not executed independently during this documentation closeout):

- **Production build:** `PASS`. Retains the existing Turbopack warning at `lib/media.mjs:28` (`Dynamic filesystem access causes tracing of the whole project` for runtime `MEDIA_ROOT`).
- **HTTP verification:** `23/23` passed.
- **Production browser verification:** `15/15` passed using Microsoft Edge and Playwright against an **isolated production build** served over **HTTPS localhost**, with **`NEXT_PUBLIC_SITE_URL` matched at build and runtime** and an **identical browser origin**, with **no weakening of origin security**.
  - `0` page errors.
  - `0` CSP violations.
  - `3` expected HTTP `401`/`400` network messages.
  - _Correction to prior documentation:_ Earlier QA notes stated that production-mode browser testing was blocked by origin validation (`403 Invalid origin` when an earlier run targeted `127.0.0.1:3117` against a `.env.local`-inlined origin). That description is outdated and superseded by FreeBuff's matched-origin HTTPS localhost production run.
- **Automated suite and static checks:**
  - `npm test`: `PASS`
  - Batch 6 (`tests/batch6.cjs`): `28/28 PASS`
  - Maintenance (`tests/batch6-maintenance.cjs`): `6/6 PASS`
  - TypeScript: `PASS`
  - ESLint: `0` errors, `8` existing warnings
  - Prettier: allowed source files `PASS`
  - `git diff --check`: `clean`
- **Execution environment:** Windows, Node.js `v24.15.0`, synthetic credentials, isolated JSON storage, Cloudinary disabled, SMTP disabled, SQL disabled.

### Prettier policy and exclusions

Previous blanket statements claiming Prettier passed across every changed source file were inaccurate. Prettier is applied selectively per `web/.prettierignore` and project formatting conventions, and the following **five modified files are intentionally excluded from Prettier and manually formatted** (preserving single-line markup and intentional formatting; **do not reformat**):

- `web/src/app/about/page.tsx`
- `web/src/app/contact/page.tsx`
- `web/src/app/services/page.tsx`
- `web/src/app/private-gallery-tours/page.tsx`
- `web/src/features/editor/components/section-toolbar.tsx`

## Latest Browser QA — December 14, 2026 (Antigravity, reported external-agent execution)

These results are recorded from Antigravity's reported execution and are **not** independently re-executed by OpenCode. All browser checks used synthetic JSON storage and mocked Cloudinary. No live SQL Server, SMTP, or Cloudinary integration was tested.

- **Browser QA result:** Responsive PASS; Image Upload PASS; Gallery 6/6 PASS; Drag & Drop 9/9 PASS; Accessibility 6/6 PASS; Security PASS; Full Browser QA 27/27 PASS.
- **Original Playwright harness issues (reported):** The original harness had issues that produced unreliable/invalid runs; Antigravity corrected the harness before recording the passing results. (Specific harness defect details are as reported by Antigravity; no harness source changes are part of this documentation closeout.)
- **Evidence covered (reported):** gallery behavior (6/6), drag-and-drop ordering (9/9), accessibility checks (6/6), security/session verification, and the full 27/27 browser QA pass.
- **Automated (reported):** `npm test` `PASS` (18 test files). TypeScript `PASS`. ESLint `0` errors, `8` existing warnings. Isolated production build `PASS`. CSP `PASS`.
- **Non-blocking existing warnings:** 8 existing ESLint warnings; existing Turbopack dynamic MEDIA_ROOT tracing warning (lib/media.mjs:28). Five manually formatted files remain intentionally excluded from Prettier (web/src/app/about/page.tsx, web/src/app/contact/page.tsx, web/src/app/services/page.tsx, web/src/app/private-gallery-tours/page.tsx, web/src/features/editor/components/section-toolbar.tsx).
- **External integrations still requiring verification (NOT TESTED):** real SQL Server migration/concurrency and multi-instance session revocation; live Cloudinary upload/delivery/deletion; live SMTP delivery; Linux Node.js 22 and Sharp native compatibility; hosting execution/memory limits and trusted proxy configuration; distributed/edge rate limiting; production backup and restore.
## Remaining browser coverage (NOT TESTED)

The Antigravity 27/27 browser QA pass above is recorded as reported evidence (synthetic/mocked environment) but does **not** substitute for the following, which remain unverified and must not be reported as passing:

- Full desktop visual review - **NOT TESTED**
- Full 768px visual review - **NOT TESTED**
- Actual image upload through browser against real/live storage - **NOT TESTED** (reported image-upload checks used synthetic JSON storage and mocked Cloudinary)
- Gallery add/remove photo through browser against real/live storage - **NOT TESTED** (reported gallery checks used synthetic/mocked environment)
- Actual mouse drag-and-drop ordering beyond the reported 9/9 harness checks - **NOT TESTED**
## Verified owner workflow

Verified against `web/src/app/admin/page.tsx`, `web/src/app/admin/reviews/page.tsx`, `web/src/app/layout.tsx`, `web/src/shared/context/content-provider.tsx`, and `web/src/features/editor/components/visual-toolbar.tsx`:

1. **Owner signs in** at `/admin` (`POST /api/admin`).
2. **Login redirects to the website in visitor preview mode:** On successful sign-in, `/admin` navigates to `/`, where `RootLayout` sets `admin={true}` and `ContentProvider` starts with `editing={false}`; the floating `VisualToolbar` renders in **Visitor preview** mode with the **Edit website** control.
3. **Owner selects Edit website** from the floating toolbar on the public page (or via the **Edit website ↗** / **Open website editor ↗** link to `/?edit=1` from `/admin` or `/admin/reviews`).
4. **Visual Editor opens:** The toolbar switches to **Editing your website**, exposing **Preview**, **Move items**, **Restore to default**, **Reviews**, **Dashboard**, **Sign out**, hover/focus edit pencils, section controls, gallery controls, and order controls.
5. **Owner edits and saves content:** Edits persist via authenticated `POST /api/visual` requests and update the rendered `VisualData` state immediately.
6. **Owner can return to visitor preview:** Selecting **Preview** exits editing mode back to **Visitor preview** (closing active modals and reorder mode) without discarding saved changes.

See [`web/OWNER_EDITOR_GUIDE.md`](web/OWNER_EDITOR_GUIDE.md) for full owner usage details.

## External requirements (remaining before public production launch)

The following external and pre-production requirements have **NOT PASSED** and remain mandatory prior to public production launch:

- **Real SQL Server migration and concurrency:** Run `npm run db:migrate` against an approved SQL Server instance; verify `AuthState`, locking, transaction rollback, and concurrency under real load.
- **Multi-instance session revocation:** Verify cross-instance `AuthState.SessionVersion` increment/revocation on logout across multiple application instances backed by SQL Server.
- **Live Cloudinary upload/delivery/deletion:** Verify live upload, URL/metadata handling, `HEAD` checks, `CLOUDINARY_DELIVERY_ORIGINS` / CSP compatibility, and asset recovery/deletion behavior against a real Cloudinary account.
- **Live SMTP delivery:** Send and receive synthetic contact/tour notifications via real SMTP and verify failure/retry behavior.
- **Linux Node.js 22 and Sharp compatibility:** Execute `npm ci`, production build, startup, and real Sharp image decoding on Linux with Node.js 22 (CI/hosting target; local evidence is Windows / Node.js `v24.15.0`).
- **Hosting limits and trusted proxy configuration:** Configure and verify HTTPS/HSTS, trusted proxy and `Host` header preservation, request body/execution timeouts, memory limits (40 MP Sharp decode overhead), and instance concurrency.
- **Distributed/edge rate limiting:** Configure and verify edge/WAF or distributed rate limiting; built-in rate limits are process-local and reset per process/instance.
- **Production backup and restore:** Execute coordinated SQL Server + legacy `MEDIA_ROOT` + Cloudinary recovery drills (including `AuthState` backup and `ADMIN_SESSION_SECRET` rotation guidance).
- **Remaining browser visual and interaction coverage:** Complete the five **NOT TESTED** browser areas listed above (full desktop visual review, full 768px visual review, actual browser image upload, gallery add/remove through browser, and mouse drag-and-drop ordering).

## Release Decision

**Decision:** `CONDITIONAL GO — READY FOR STAGING`

- **Why ready for staging:** Local implementation, `npm test`, Batch 6 (`28/28`), Maintenance (`6/6`), TypeScript, ESLint (`0` errors, `8` existing warnings), Prettier on allowed source files, `git diff --check`, isolated production build, `23/23` HTTP checks, and `15/15` Microsoft Edge + Playwright HTTPS localhost production browser checks all passed according to the supplied FreeBuff external-agent evidence.
- **Why conditional for public production:** Real SQL Server concurrency, multi-instance session revocation, live Cloudinary and SMTP integrations, Linux/Node.js 22/Sharp runtime verification, hosting/proxy/rate-limit controls, backup/restore drills, and the five **NOT TESTED** browser visual and interaction flows remain unverified externally.

---

## Prior Batch 6 corrective pass (OpenCode; retained for traceability)

- Deterministic reproduction: `node tests/batch6.cjs` initially reported `17` pass / `11` fail; `node tests/batch6-maintenance.cjs` initially reported `1` pass / `5` fail. After localized fixes both suites passed (`28/28` and `6/6`) without weakening assertions.
- Defects corrected: visual image removal and explicitly empty layouts persist without validation errors or default resurrection; post-commit response failures retain uploaded assets in `/api/admin` and `/api/visual`; an abort during pool acquisition no longer opens a transaction; a session revoked while a protected body is read can no longer authorize logout or retry; retry notifications share the store lock and are skipped when already `Sent`; `.env.example` carries a working local origin; `db:import` treats a blank data directory as unset, ignores the seeded `AuthState` row in the populated-target guard, writes empty-layout sentinel rows, and reports a lost commit acknowledgement as unknown without claiming a rollback; `db:gc` classifies legacy absolute disk URLs correctly and counts failed deletions as remaining orphans.
- Earlier limitations superseded by closeout updates: OpenCode's earlier browser check ran in development mode after an isolated production run against `127.0.0.1:3117` hit `403 Invalid origin` due to `.env.local` inlining, and its summary previously overstated Prettier coverage across all changed files. Both points are corrected in the closeout sections above.

## Batch 2 record (superseded snapshot; retained for traceability)

- Earlier isolated production build succeeded (Next.js 16.5.0, `STORE_DRIVER=json`, temporary `NADA_DATA_DIR` and `MEDIA_ROOT`, synthetic credentials, disabled SMTP/Cloudinary/SQL) with the documented dynamic `MEDIA_ROOT` tracing warning at `lib/media.mjs:28`.
- Earlier `next start` smoke test verified `/`, `/api/content`, `/admin`, `Cache-Control: no-store`, and `/api/visual-media` behavior; NFT trace inspection verified exclusion of docs and temporary QA files.
- `@playwright/test` is listed in `web/package.json` `devDependencies` (used by external Playwright verification; no committed E2E suite exists inside `web/tests/`).

## Historical handover (superseded; retained for traceability)

Source: the supplied `nada2.zip`, not an earlier release. Public design and saved website content were retained.

### Verified in the historical handover

- TypeScript: `tsc --noEmit --incremental false` passed after deleting the old Next cache and unused legacy carousel component.
- Automated API route smoke tests: 17 passed using an isolated temporary data directory and mocked Next cookie context.
- All 52 retained public and persisted image files decoded successfully; no missing referenced uploaded media.
- All eight existing submission records and saved content/layout data preserved unchanged; seven unreferenced upload files removed (the original ZIP retains a backup). Review the retained eight submission records before publishing, as they may contain test data.

### Cleanup (historical)

Excluded `node_modules`, `.next`, TypeScript build cache, and `.env.local`. Removed unused `components/carousel.tsx`. Kept original artwork sources, public art/brand/template assets, requirements, architecture notes, and `package-lock.json`. No dependency versions or approved UI were changed.

### Run on Windows (historical commands)

Node.js 22 is the CI target; local Batch 6 verification used Node.js `v24.15.0` on Windows.

```powershell
npm ci
npm run typecheck
npm test
npm run build
npm run start
```

Before starting, copy your existing private `.env.local` into `web`, or copy `.env.example` to `.env.local` and configure `ADMIN_PASSWORD` (12+ characters), `ADMIN_SESSION_SECRET` (32+ characters), and email settings if needed. For local editing use `npm run dev` instead of `npm run start`. Open `http://localhost:3000` and `http://localhost:3000/admin`. Test production authentication under HTTPS; secure cookies are enabled in production, and `NEXT_PUBLIC_SITE_URL` must match the build/runtime/browser HTTPS origin.

Earlier `SETUP.md` and `docs/STATE.md` contain historical version notes; this report takes precedence for final QA status.
