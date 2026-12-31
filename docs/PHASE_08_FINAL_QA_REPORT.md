# NADA Advisory — Phase 08 Final QA & Release Readiness Report

**Repository:** `https://github.com/belalhazem511/nada-advisory.git`  
**Active Branch:** `sallam`  
**Production Branch:** `main` (untouched at `03b128ef46c466013431dbbbef261db51bb163d0` — Pull Request #22)  
**Backup Stash:** `stash@{0}` (`14d1b6dd787968526e4ac9c3752ae992798cf40e`) — intact and untouched  
**Report Date:** 2026-12-31

---

## 1. Executive Summary

Phase 08 final verification, Preview origin-validation remediation, defensive security/data-integrity review, isolated end-to-end QA across all five public routes and admin workflows, responsive/visual verification, and client handover source preparation have been completed on branch `sallam`.

- **Preview authentication bug (`403 Invalid origin`)** was diagnosed and fixed in `web/lib/store-common.ts` with isolated Vercel Preview origin support (`VERCEL_BRANCH_URL`, `VERCEL_URL`, optional `PREVIEW_ALLOWED_ORIGINS`) while preserving strict Production isolation and CSRF protections.
- **All automated checks pass** after the final code edit: TypeScript (`0` errors), ESLint (`0` errors, `8` pre-existing `<img>` warnings), `20/20` Node test suites, `npm audit` (`0` vulnerabilities across `338` packages; `minimatch@11.0.31`), and Next.js production build (`17` routes).
- **Isolated browser QA passes**: `8/8` Visual Editor functional tracks, booking/contact/reviews end-to-end flows with a local loopback mock SMTP server (`3` emails captured, including retry after simulated `451` failure), `70` responsive/theme combinations (`320px–1920px`, Light & Dark), `21/21` checks in `artifacts/qa/run-qa.mjs`, `CLS = 0` across all 5 routes, and `18` clean client-guide screenshots (`artifacts/phase-08/client-guide/`).
- **Final Release Recommendation:** **`READY WITH DOCUMENTED LIMITATIONS`** (live Vercel Preview browser login requires an authorized team member signed in past Vercel SSO, and live external SQL Server / Cloudinary / SMTP production accounts were not exercised per data-safety rules).

---

## 2. Initial Git and Deployment State

At Phase 08.1 start:
- **Local branch:** `sallam` at `b5eaacf5463889b51e0d496f7d039cd03622ed45`, working tree clean.
- **Remote `origin/sallam`:** `b5eaacf5463889b51e0d496f7d039cd03622ed45`.
- **Remote `origin/main`:** `03b128ef46c466013431dbbbef261db51bb163d0` (`Merge pull request #22 from belalhazem511/sallam`, parents `c4bcdfd` and `b5eaacf`). File tree diff between `origin/sallam` and `origin/main` was empty (`0` file differences; `sallam` already contained all production changes).
- **Backup stash:** `stash@{0}` (`14d1b6dd787968526e4ac9c3752ae992798cf40e`) intact.
- **Local workspace config:** Only `web/.env.example` existed locally; no `.env`, `.env.local`, `.nada-data`, `.media`, or `.vercel` directory existed.
- **Live read-only probes:**
  - Production (`https://nada-advisory-six.vercel.app/`): HTTP `200`, `<link rel="canonical" href="https://nada-advisory-six.vercel.app"/>`, `<meta name="robots" content="index, follow"/>`, `/robots.txt` advertising `Sitemap: https://nada-advisory-six.vercel.app/sitemap.xml`.
  - Preview (`https://nada-advisory-git-sallam-belalhazem511-3598s-projects.vercel.app/`): HTTP `302` redirecting to `https://vercel.com/sso-api?...` (Vercel Deployment Protection), `x-robots-tag: noindex`.

---

## 3. Preview Authentication Root Cause

1. All three state-changing API endpoints (`POST /api/admin`, `POST /api/visual`, `POST /api/submissions`) enforce `sameOrigin(req)` from `web/lib/store-common.ts`.
2. Previously, `sameOrigin(req)` called `expectedOrigin(req)`, which returned **only one** origin: `process.env.NEXT_PUBLIC_SITE_URL` (set to `https://nada-advisory-six.vercel.app` on the Vercel project, as confirmed by Production canonical/sitemap tags) or the `SITE_URL` fallback (`https://nadaadvisory.com`).
3. On Vercel Preview deployments (`VERCEL=1`, `VERCEL_ENV=preview`), browsers access the app on Preview hostnames (`nada-advisory-git-sallam-belalhazem511-3598s-projects.vercel.app` or the per-deployment `VERCEL_URL`).
4. Because `expectedOrigin(req)` returned `https://nada-advisory-six.vercel.app` (or `https://nadaadvisory.com`) instead of the Preview origin, both `requestHostMatches(req, expected)` and `origin === expected.origin` failed, causing `POST /api/admin` (as well as `POST /api/visual` and `POST /api/submissions`) to return HTTP `403` (`{ "error": "Invalid origin" }`).

---

## 4. Preview Authentication Resolution

- **Code change (`web/lib/store-common.ts`):**
  - Replaced single-origin `expectedOrigin()` with `expectedOrigins(req)` plus strict validators `parseVercelHostOrigin()`, `parseStrictOrigin()`, `trustedPreviewOrigins()`, `originMatches()`, and paired matching inside `sameOrigin()`.
  - When `process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'preview'`, `sameOrigin()` accepts requests only when `Host` and `Origin` (or `Sec-Fetch-Site: same-origin` fallback when `Origin` is absent) match the **same** explicitly trusted Preview origin from:
    - `VERCEL_BRANCH_URL` (`https://<branch-hostname>`)
    - `VERCEL_URL` (`https://<deployment-hostname>`)
    - Optional comma-separated `PREVIEW_ALLOWED_ORIGINS` (strict `https://` origins; wildcards, paths, query/hash, userinfo, IP literals, and loopback hosts rejected).
  - **Isolation from Production:** In Preview mode, `NEXT_PUBLIC_SITE_URL` is not added to Preview trusted origins, and `VERCEL_PROJECT_PRODUCTION_URL` plus `https://nadaadvisory.com` are explicitly excluded so Production origins cannot post to Preview. If no valid Preview origin is configured, Preview fails closed (`[]`).
  - **Production & Local preserved:** When `VERCEL_ENV !== 'preview'`, behavior is identical to prior Production and local loopback logic.
  - **Cookie isolation:** `nada_admin` remains a host-only cookie (`httpOnly`, `sameSite=strict`, `secure` in production, no `Domain` attribute), so Preview browser cookies cannot be sent to Production.
- **Preview-only configuration note:** No manual Vercel env var changes are required when Vercel's default "Automatically expose System Environment Variables" is active (`VERCEL`, `VERCEL_ENV`, `VERCEL_BRANCH_URL`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`). If custom staging aliases are attached to Preview, set `PREVIEW_ALLOWED_ORIGINS` (comma-separated HTTPS origins) scoped exclusively to Preview (documented in `web/.env.example`). Keep `NEXT_PUBLIC_SITE_URL` pointing to Production so canonical/sitemap metadata remains correct.
- **Regression coverage:** Added comprehensive unit and route-handler tests across `/api/admin`, `/api/visual`, and `/api/submissions` in `web/tests/api-hardening.cjs` (`34/34` checks passing).

---

## 5. Environment Isolation Status

| Component | Local Test Configuration | Production / Preview Isolation Status |
| --- | --- | --- |
| Storage Driver | `STORE_DRIVER=json` in ephemeral `os.tmpdir()` (`NADA_DATA_DIR`) | **Isolated** — `web/.nada-data` does not exist; `DATABASE_CONNECTION_STRING` unset |
| SQL Server | Disabled locally (`STORE_DRIVER=json`) | **IMPLEMENTED — NOT VERIFIED** against live DB (mocked SQL transaction/lock tests pass in `batch6.cjs`) |
| Cloudinary | Unset in browser QA; mocked via `globalThis.fetch` in `api-smoke.cjs` | **Isolated** — no live Cloudinary uploads/deletes executed |
| SMTP / Email | Local loopback mock TCP SMTP (`127.0.0.1`) in `tmp/phase08-qa.mjs` | **Isolated** — 3 MIME emails captured in memory; zero real emails sent |
| Auth Secrets | Ephemeral `randomBytes` passwords/secrets per QA run | **Isolated** — zero production secrets present locally |
| Vercel Preview vs Production DB/Services | Private Vercel env vars not exposed locally | **Assumed potentially shared** — per safety rules, zero mutations were executed against live Vercel Preview |

---

## 6. Issues Discovered

| ID | Severity | Description | Status |
| --- | --- | --- | --- |
| **ISS-01** | **High** | Preview admin login (and `/api/visual` / `/api/submissions` POSTs) failed with `403 Invalid origin` because `sameOrigin()` only matched `NEXT_PUBLIC_SITE_URL` / `SITE_URL`. | **Fixed** (`web/lib/store-common.ts`, `web/tests/api-hardening.cjs`) |
| **ISS-02** | **Medium** | `POST /api/visual` (`action: 'restore-page'`) deletes all `visualCopy`, `visualImages`, `galleryPhotos`, and `removedPhotos` matching `${page}/*` and sets `restoredPages[page] = true`. On `/private-gallery-tours`, invoking **Restore to default** also deletes preserved legacy hidden sections (`private-gallery-tours-1`, `-2`, `-4`, `-5`). | **Open (Documented — Needs Product Approval)**; warned in `docs/CLIENT_USER_GUIDE_SOURCE.md` |
| **ISS-03** | **Low** | Vercel Preview root metadata did not emit `<meta name="robots" content="noindex, nofollow"/>` in HTML (relied solely on Vercel's edge `X-Robots-Tag: noindex`). | **Fixed** (`web/src/app/layout.tsx`, `web/tests/seo-metadata.cjs`) |
| **ISS-04** | **Low** | `.ve-block-edit > .ve-section-tools` intentionally uses `z-index: 25` below sticky `.header` (`z-index: 30`) so floating section buttons do not overlap site navigation while scrolling. When a section's top edge sits under the top `82px` header, scrolling down ~90px brings the toolbar out from behind the header. Additionally, HTML5 mouse `dragTo` on tall sections requires both source grip and target block inside the viewport, whereas **Move section up/down** (`↑`/`↓`) and **Move items** (`Move earlier`/`Move later`) work regardless of section height. | **Documented (Accepted Design Trade-off)** |
| **ISS-05** | **Low** | In `web/src/features/about/sections/story.tsx`, the heading copy `"Connecting art,"` + `<em>"people and spaces."</em>` lacks a trailing space after the comma (`Connecting art,people` visually tight in `about-1440.png`), pre-existing before Phase 08. | **Documented (Low — Preserved Existing Copy)** |
| **ISS-06** | **Low** | `npm run build` (Turbopack junction creation) and `import-preflight.cjs` / `batch6-maintenance.cjs` (NTFS hardlinks) require execution outside Windows sandbox restrictions. Pre-existing `lib/media.mjs:28:10` dynamic `MEDIA_ROOT` tracing warning and `8` ESLint `@next/next/no-img-element` warnings remain. | **Documented (Environment / Pre-existing)** |

---

## 7. Issues Corrected

1. **Preview Origin Validation (`ISS-01`):** Updated `web/lib/store-common.ts`, documented optional `PREVIEW_ALLOWED_ORIGINS` in `web/.env.example`, updated isolated runner env cleanup in `web/tests/auth-browser-runner.mjs`, and added Preview/Production/untrusted origin & route tests in `web/tests/api-hardening.cjs`.
2. **Preview HTML Robots Directive (`ISS-03`):** Updated `web/src/app/layout.tsx` to output `{ index: false, follow: false }` when `process.env.VERCEL_ENV === 'preview'` while keeping `{ index: true, follow: true }` for Production, with an assertion added to `web/tests/seo-metadata.cjs`.

---

## 8. Files Modified (and Created)

| File | Change Summary |
| --- | --- |
| `web/lib/store-common.ts` | Strict Preview origin validation isolated from Production |
| `web/src/app/layout.tsx` | Preview-only `noindex, nofollow` HTML robots directive |
| `web/.env.example` | Documented optional `PREVIEW_ALLOWED_ORIGINS` |
| `web/tests/api-hardening.cjs` | Preview/Production/untrusted origin & route regression tests |
| `web/tests/auth-browser-runner.mjs` | Clear `VERCEL`, `VERCEL_BRANCH_URL`, `PREVIEW_ALLOWED_ORIGINS` in local isolation |
| `web/tests/seo-metadata.cjs` | Verify Preview `noindex` metadata guard in `layout.tsx` |
| `docs/CLIENT_USER_GUIDE_SOURCE.md` | Non-technical owner manual source documentation (created) |
| `docs/PHASE_08_PROGRESS.md` | Phase 08 progress & checkpoint log (created/updated) |
| `docs/PHASE_08_FINAL_QA_REPORT.md` | This release readiness report (created) |

---

## 9. Visual Editor Testing Matrix

All checks executed against isolated production build (`https://localhost:3443`, `STORE_DRIVER=json`, synthetic admin credentials):

| Track | Scope Tested | Status | Notes |
| --- | --- | --- | --- |
| **A. Authentication** | Login, `/admin` redirect, refresh persistence, expired/tampered cookie rejection (`401`), editor hidden for visitors, logout revocation | **VERIFIED PASS** | Verified in `tmp/phase08-qa.mjs` & `artifacts/qa/run-qa.mjs` |
| **B. Edit Mode Navigation** | All 5 routes (`/`, `/services`, `/private-gallery-tours`, `/about`, `/contact`) via header, footer, mobile menu (`390px`), `Back`/`Forward`, unsaved-change confirm guard | **VERIFIED PASS** | `sessionStorage('nada-editing')` stays active across all transitions |
| **C. Text Editing** | Headings, paragraphs, CTA/button labels, font size bounds (`9`/`161` blocked, `24px` saved), Bold, Italic, Left/Center/Right, Reset formatting, 320px wrapping, cross-session persistence | **VERIFIED PASS** | Unrelated text preserved intact |
| **D. Textbox Removal & Restoration** | Optional text removal -> `[Removed text — click to restore]` in Edit Mode -> `display: none` / `0px` height in Preview -> Restore preserving text & `fontWeight: 600` -> structural keys protected | **VERIFIED PASS** | Structural form/nav/CTA keys omit `Remove text` |
| **E. Image Editing** | Invalid type (`bad.txt`) & `>5 MB` rejection, valid PNG `data:` preview, safe error alert on unconfigured Cloudinary, `Use original photo` reset, gallery order persistence | **PARTIALLY VERIFIED** | Live Cloudinary upload/CDN persistence not executed against real account (route upload mocked in `api-smoke.cjs` PASS) |
| **F. Cross-Page Section Copy** | `about-2`→`home` (end), `about-3`→`services` (start), `about-2`→`contact` (end), `about-3`→`about` (after `about-2`), independent text/style edits, safe copy removal, structural block protection | **VERIFIED PASS** | Tested in `tmp/phase08-qa.mjs` + `tests/client-revisions.cjs` |
| **G. Drag & Drop / Reordering** | `OrderEditor` text flow reorder (`Move earlier`/`Move later`), gallery artwork reorder, section `↑`/`↓` buttons & `DragEvent` reorder | **PARTIALLY VERIFIED** | Playwright synthetic mouse `dragTo` did not trigger drop across tall/hovered section boundaries (`nativeDrag=false`), while `DragEvent` dispatch, `↑`/`↓` arrows, and `Move items` menu persisted cleanly across reload |
| **H. Restore to Default** | Cancel confirmation preserves store; confirm restores page scope without touching `entries` or other pages | **VERIFIED PASS (with ISS-02 risk)** | On `/private-gallery-tours`, deletes historical hidden section keys (`-1/-2/-4/-5`); documented & warned |

---

## 10. Booking, Contact and Review Testing Results

Executed in `tmp/phase08-qa.mjs` using isolated JSON store and local loopback mock TCP SMTP (`127.0.0.1`):

| Flow | Verification Scope | Status | Evidence |
| --- | --- | --- | --- |
| **Booking (Home `#tour-request`)** | Required validation, past-date rejection (`2020-01-01`), Montreal future-date check, optional notes, double-click duplicate prevention, mock SMTP capture (`Reply-To`, `X-Nada-Request-Id`), admin status `Confirmed` | **VERIFIED PASS** | 1 entry created on double-click; email #1 captured |
| **Booking (Tours `/private-gallery-tours`)** | Required & date validation, submission, mock SMTP capture | **VERIFIED PASS** | Email #2 captured |
| **Contact Form (`/contact`)** | Required validation, topic selection (`Business art procurement`), consent, simulated SMTP `451` error (`Delivery: Failed`, submission still saved), admin inbox **Retry notification** recovery | **VERIFIED PASS** | Email #3 captured on retry |
| **Reviews (`/#testimonials` & `/admin/reviews`)** | Visitor review saved as `Pending` (excluded from `GET /api/submissions`), email privacy preserved, **Approve & publish**, **Hide review** (reject), **Publish**, `showName` privacy checkbox toggle, testimonial slider `Next`/`Previous` (`01 / 03` → `02 / 03` → `01 / 03`) | **VERIFIED PASS** | Zero reviewer emails exposed publicly |

---

## 11. Responsive Testing Matrix

Tested across **7 widths** (`320`, `375`, `390`, `768`, `1024`, `1440`, `1920`) × **5 public routes** (`/`, `/services`, `/private-gallery-tours`, `/about`, `/contact`) × **2 themes** (`light`, `dark`) = **70 combinations** in `tmp/phase08-qa.mjs` (plus `35` combinations in `artifacts/qa/run-qa.mjs`):
- **Horizontal overflow (`scrollWidth <= innerWidth + 1`):** `0` failures across all `70` combinations (`overflow = 0`).
- **Broken images (`complete && naturalWidth > 0` after scroll):** `0` across all `70` combinations.
- **Distorted images:** `0` across all `70` combinations.
- **Mobile menu vs desktop nav:** Mobile trigger visible at `<= 1024px`; desktop `.navlinks` visible at `>= 1440px`.
- **320px Editor Modal (`320×640`):** `.ve-panel` width `<= 320px`, `overflowY: auto` confirmed.
- **Booking Section Comparison (`#tour-request` Home vs `/private-gallery-tours` at `390`, `768`, `1024`, `1440`, `1920`):**
  - `h2` (`39px` @ `390`, `43px` @ `768`, `51.2px` @ `1024`, `72px` @ `1440`, `78px` @ `1920`), `p` (`15px`), `gap`, left/right/bottom padding, image dimensions (`343×360` @ `390`, `438×360` @ `1440`), and form panel dimensions (`657×696` @ `1440`) are **identical**.
  - Only `paddingTop` differs intentionally due to `.ed-tours .ed-form-section { padding-top: clamp(56px, 7vw, 100px) }` (`56px`/`71.68px`/`100px` on Tours vs `55px`/`90px` on Home).

---

## 12. Browser Compatibility Results

| Browser / Engine | Scope Verified | Status |
| --- | --- | --- |
| **Microsoft Edge (Chromium)** (`msedge.exe` via Playwright) | Full interactive QA (`tmp/phase08-qa.mjs`), deep audit (`tmp/phase08-deep-audit.mjs`), client-guide captures, `run-qa.mjs` (`21/21` + `35` viewports) | **VERIFIED PASS** |
| **Firefox / WebKit (Safari)** | Not executed locally | **IMPLEMENTED — NOT VERIFIED** |

---

## 13. Performance Measurements

Measured against local HTTPS production server (`next start`, `1440×900`, `tmp/phase08-qa.mjs` & `tmp/phase08-deep-audit.mjs`; Lighthouse CLI not installed in workspace):

| Route | `CLS` | `LCP` (local) | `domInteractive` | `load` | Requests |
| --- | --- | --- | --- | --- | --- |
| `/` | `0` | `168 ms` | `189 ms` | `204 ms` | `63` |
| `/services` | `0` | `132 ms` | `93 ms` | `123 ms` | `33` |
| `/private-gallery-tours` | `0` | `144 ms` | `76 ms` | `95 ms` | `30` |
| `/about` | `0` | `68 ms` | `107 ms` | `126 ms` | `33` |
| `/contact` | `0` | `76 ms` | `82 ms` | `97 ms` | `31` |

- `document.fonts.size`: `53` loaded faces; zero JS errors, zero hydration warnings; below-the-fold images use `loading="lazy"`.
- Note: Localhost timings exclude real internet/CDN latency; real-world Lighthouse scores on Vercel remain unmeasured.

---

## 14. SEO Review

| Check | Result | Status |
| --- | --- | --- |
| Page titles, meta descriptions, OG tags (`url`, `title`, `images`) | Present and valid on all 5 public routes | **VERIFIED PASS** |
| Canonical URLs & `sitemap.xml` | Match `SITE_URL` (`5` public routes; `/admin`, `/api`, `/art-perspectives` excluded) | **VERIFIED PASS** |
| `/art-perspectives` redirect | Permanent redirect (`307`/`308`) to `/#art-perspectives` | **VERIFIED PASS** |
| Heading hierarchy (`h1` count) | Exactly `1` `<h1>` per public route; zero heading level gaps on interior pages | **VERIFIED PASS** |
| Image `alt` attributes & broken internal links | `0` missing `alt` attributes; `0` broken internal links | **VERIFIED PASS** |
| Admin indexing restriction | `/admin` emits `noindex, nofollow`; `/robots.txt` disallows `/admin` and `/api/` | **VERIFIED PASS** |
| Preview indexing restriction | Edge `X-Robots-Tag: noindex` verified live; `VERCEL_ENV === 'preview'` HTML `noindex, nofollow` added (`layout.tsx`) | **VERIFIED PASS** |

---

## 15. Accessibility Review

- **Keyboard navigation & focus:** First `Tab` hits `.skip-link` (`#main-content`); focused links show `2px` outline; modals trap/restore focus via `useModalFocus` and close on `Escape`. **VERIFIED PASS**
- **Labels & buttons:** `0` unlabeled visible buttons and `0` unlabeled visible inputs across all 5 routes; invalid fields receive `aria-invalid="true"` and `role="alert"` feedback. **VERIFIED PASS**
- **Color contrast (WCAG 2.1 AA/AAA):**
  - Light theme: `body-p` `5.9:1`, `eyebrow` `17.42:1`, `h1` `14.24:1`, `submit-btn` `18.14:1`, `nav-link` `14.24:1`, `footer-text` `9.45:1`.
  - Dark theme (settled after transition): `body-p` `9.83:1`, `eyebrow` `10.73:1`, `h1` `16.98:1`, `submit-btn` `18.14:1`, `nav-link` `16.98:1`, `footer-text` `9.45:1`.
- **Reduced motion:** `prefers-reduced-motion: reduce` hides `.v4-door` (`display: none`) and disables CSS transitions/animations. **VERIFIED PASS**

---

## 16. Security and Data Integrity Review

- **Auth & Sessions:** Signed HMAC-SHA256 cookies (`httpOnly`, `sameSite=strict`, `secure` in production, host-only, 8h TTL) bound to persistent `AuthState.SessionVersion`; revalidated pre-body, post-body, and inside `changeAuthorized`. **VERIFIED PASS**
- **Origin Validation:** Strict `Host` + `Origin` (or `Sec-Fetch-Site: same-origin`) matching across `/api/admin`, `/api/visual`, `/api/submissions`; `X-Forwarded-Host`/`Proto` ignored; Preview isolated from Production. **VERIFIED PASS**
- **Input, XSS & Style Safety:** Byte-capped JSON reader (`4 KiB`/`64 KiB`/`8 MiB`), React-escaped text rendering, strict `validateTextStyle` property allowlist, structural-key & structural-section protections, container+Sharp image validation with EXIF/XMP metadata sanitization (`image-validation.ts`, `image-metadata.ts`). **VERIFIED PASS**
- **Rate Limits & Concurrency:** Fixed-window limiters (`10/10m` login, `8/10m` submissions) keyed via `X-Vercel-Forwarded-For` only when `VERCEL=1` (process-local; edge/WAF rate limiting recommended in production). Writes serialized via JSON atomic rename queue / SQL `sp_getapplock`. **PARTIALLY VERIFIED** (JSON/mocked SQL verified; real multi-instance SQL load unverified).

---

## 17. Dependency Audit Results

- `cd web && npm audit --json`: **`0` vulnerabilities** (`info: 0`, `low: 0`, `moderate: 0`, `high: 0`, `critical: 0`) across `338` total packages (`108` prod, `185` dev, `98` optional).
- `minimatch` remediation confirmed: `node_modules/minimatch` resolved at **`11.0.31`** in `web/package-lock.json`.
- Note: On `origin/main` (`03b128e`), `minimatch@11.0.31` is already merged; no new packages were added or upgraded in Phase 08.

---

## 18. Production Build Results

- `cd web && npm run build` (`next build`, Next.js 16.5.0 Turbopack, outside Windows sandbox due to Turbopack junction creation): **VERIFIED PASS**.
- Compiled cleanly in ~1.5s; TypeScript finished in ~2.7s (`0` errors); all **17 routes** built (`/`, `/_not-found`, `/about`, `/admin`, `/admin/reviews`, `/api/admin`, `/api/art/[id]`, `/api/content`, `/api/submissions`, `/api/visual`, `/api/visual-media/[name]`, `/art-perspectives`, `/contact`, `/private-gallery-tours`, `/robots.txt`, `/services`, `/sitemap.xml`) plus Proxy middleware.
- Retains only the pre-existing `lib/media.mjs:28:10` dynamic `MEDIA_ROOT` tracing warning.

---

## 19. Screenshots and Evidence Locations

All QA screenshots, client guide screenshots, and telemetry JSONs reside in git-ignored `artifacts/phase-08/`:
- **Client Guide Screenshots (18 high-res PNGs):** `artifacts/phase-08/client-guide/01-login.png` … `18-sign-out.png`
- **Responsive / Booking / Hero / Theme Captures (14 PNGs):** `artifacts/phase-08/screenshots/` (`hero-320.png`, `hero-390.png`, `hero-1440.png`, `booking-home-1440.png`, `booking-tours-1440.png`, `home-1440-light.png`, `home-1440-dark.png`, `home-390-light.png`, `home-390-dark.png`, `tours-1440-light.png`, `tours-1440-dark.png`, `about-1440.png`, `services-1440.png`, `contact-1440.png`)
- **Telemetry JSONs:** `artifacts/phase-08/qa-telemetry.json`, `artifacts/phase-08/qa-deep-audit.json`, `artifacts/phase-08/dark-contrast-settled.json`
- **Existing QA regression evidence:** `artifacts/qa/qa-report.json`

---

## 20. Git Commit Hashes

- **Previous development HEAD:** `b5eaacf5463889b51e0d496f7d039cd03622ed45`
- **Phase 08 implementation & handover source commit on `sallam`:** `011fd1dcabbb0c6f9f030e19d4aa1b33a3d862d7`
- **Final Phase 08 report commit on `sallam`:** Recorded immediately after committing this report.
- **Production `main`:** Untouched at `03b128ef46c466013431dbbbef261db51bb163d0` (PR #22).
- **Backup stash:** `stash@{0}` untouched at `14d1b6dd787968526e4ac9c3752ae992798cf40e`.

---

## 21. GitHub Branch Status

- `origin/sallam`: updated (`011fd1d`, followed by this final report commit).
- `origin/main`: untouched (`03b128e`). No merges into `main`, no force pushes, no production deployments triggered.

---

## 22. Verified Preview URL

- **Vercel Preview URL:** `https://nada-advisory-git-sallam-belalhazem511-3598s-projects.vercel.app`
- **Deployment for `011fd1d`:** Vercel commit status `success` (`Deployment has completed`) — [Vercel Deployment Inspector](https://vercel.com/belalhazem511-3598s-projects/nada-advisory/9akL9sCZ24hkjP5TDkVmeUjS7ENR)
- **Preview Verification Status:** **BLOCKED** for unauthenticated automated HTTP/browser login verification due to Vercel Deployment Protection SSO (`302 -> vercel.com/sso-api`, `x-robots-tag: noindex`). Deployment completion confirmed via GitHub status API; authenticated Preview login must be confirmed interactively by a team member signed in to Vercel.

---

## 23. Remaining Limitations

1. **Vercel Preview SSO Gate (`BLOCKED`):** Automated headless browser testing could not bypass Vercel team SSO to verify `/admin` login live on Preview; verified via isolated unit/route tests (`api-hardening.cjs`) and Preview build completion.
2. **External Production Services (`IMPLEMENTED — NOT VERIFIED`):** Live Azure/SQL Server concurrency & `AuthState` migration, live Cloudinary image upload/CDN delivery/deletion, real SMTP mailbox delivery, and Linux Node.js 22 Sharp runtime behavior were not exercised against production accounts/infrastructure per safety rules.
3. **Browser Engine Coverage (`PARTIALLY VERIFIED`):** Tested extensively on Chromium/Microsoft Edge (Windows); Safari (WebKit) and Firefox were not executed.
4. **Known Minor UX/Data Notes (`ISS-02`, `ISS-04`, `ISS-05`):** `Restore to default` on `/private-gallery-tours` removes hidden historical sections' CMS records (`ISS-02`); section toolbars sit under the `82px` sticky header when scrolled flush to `y = 0`, and tall section HTML5 drag requires both elements in view (`ISS-04`).
5. **Distributed Rate Limiting:** Built-in rate limiters are process-local; Vercel edge/WAF rate limiting is recommended for high-traffic defense.

---

## 24. Client Handover Preparation Status

- **VERIFIED PASS:**
  - `docs/CLIENT_USER_GUIDE_SOURCE.md` created with complete, accurate plain-English owner documentation matching only actually implemented features, including explicit warnings for **Restore to default**, protected structural text/sections, image upload constraints, Montreal timezone booking requests, and review moderation/privacy.
  - All `18` high-resolution (`2880×1800` @2x) screenshots (`01-login.png` through `18-sign-out.png`) captured cleanly under `artifacts/phase-08/client-guide/` using synthetic demo records and zero credentials/PII.

---

## 25. Final Release Recommendation

**Recommendation: `READY WITH DOCUMENTED LIMITATIONS`**

**Basis:** All local verification gates passed after final code edits (`typecheck` 0 errors, `lint` 0 errors / 8 existing warnings, `20/20` Node test suites, `npm audit` 0 vulnerabilities, production build 17 routes, isolated browser QA across Visual Editor / mocked-SMTP forms / 70 responsive+theme matrix checks / deep SEO+accessibility+vitals checks), the Preview origin validation fix (`011fd1d`) deployed cleanly to Vercel Preview, and client handover source material is complete. Final sign-off requires only: (1) an authorized team member signing in past Vercel SSO on `https://nada-advisory-git-sallam-belalhazem511-3598s-projects.vercel.app/admin` to confirm Preview login interactively (read-only if Preview shares Production storage), and (2) reviewing whether `ISS-02` (`Restore to default` on `/private-gallery-tours` hidden sections) should be narrowed before merging `sallam` to `main`.
