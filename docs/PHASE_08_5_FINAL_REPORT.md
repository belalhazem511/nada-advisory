# NADA Advisory — Phase 08.5 Final Data Protection & Release Corrections Report

**Repository:** `https://github.com/belalhazem511/nada-advisory.git`  
**Active Branch:** `sallam`  
**Production Branch:** `main` (untouched at `03b128ef46c466013431dbbbef261db51bb163d0` — Pull Request #22)  
**Backup Stash:** `stash@{0}` (`14d1b6dd787968526e4ac9c3752ae992798cf40e`) — intact and untouched  
**Report Date:** 2026-12-31

---

## 1. Root Cause of ISS-02 (Page Restore Data Loss Risk)

A full audit of the restoration lifecycle across `web/src/app/api/visual/route.ts`, `web/lib/store-common.ts`, `web/lib/store-sql.ts`, `web/lib/store-json.ts`, `web/lib/store-sql-validation.ts`, `web/src/shared/components/copy.tsx`, `web/src/shared/components/editable-image.tsx`, and `web/src/features/editor/components/visual-toolbar.tsx` confirmed five compounding risks in the prior `restore-page` implementation:

1. **Unconditional page-prefix deletion:** `POST /api/visual` (`action: 'restore-page'`) deleted `s.layouts[page]` and removed **every** key matching `${page}/` across `visualCopy`, `visualImages`, `galleryPhotos`, and `removedPhotos`. On `/private-gallery-tours`, this wiped all saved text, formatting, and image references inside the four preserved hidden legacy sections (`private-gallery-tours-1`, `private-gallery-tours-2`, `private-gallery-tours-4`, `private-gallery-tours-5`). On all other supported pages (`home`, `about`, `services`, `contact`), any owner-hidden section or hidden legacy section (such as `art-perspectives-4` on `home`) was also permanently wiped.
2. **Legacy fallback loss via `restoredPages[page] = true`:** Setting `s.restoredPages[page] = true` instructs `<Copy>` and `<EditableImage>` to ignore legacy `store.copy[id]` and `store.media[slot]` across the entire page — silently stripping unmaterialized legacy text/artwork from hidden legacy sections even if their scoped keys were retained.
3. **Media cleanup coupling:** `restore-page` appended restored image/gallery URLs into `stale` and passed `'restore-page'` to `pruneUnusedMedia(stale)`. Although automatic orphan deletion is currently deferred in both drivers, restoring a page must never target uploaded media assets for deletion.
4. **No recovery mechanism & bare confirmation:** `VisualToolbar` used a single native `window.confirm()` dialog with no pre-restore snapshot and no Undo capability.
5. **Default-hidden public projection gap (`web/lib/store-common.ts`):** When `store.layouts[page]` was `undefined`, `publicVisualData()` did not filter out default-hidden blocks (`private-gallery-tours-1/-2/-4/-5`).

---

## 2. Implemented Protection Strategy (Zero Schema Migration)

Implemented in `web/lib/page-restore.ts` and wired through `web/src/app/api/visual/route.ts`, `web/lib/store-common.ts`, `web/src/shared/utils/section-copy.ts`, `web/src/features/editor/components/visual-toolbar.tsx`, and `web/src/app/styles/client-revisions.css`:

- **Hidden & legacy section preservation across all supported pages:**
  - `restorePageSafely(store, page)` identifies all protected blocks on the target page: every block currently marked `hidden === true` in `effectiveLayout(store.layouts, page)` **plus** the four preserved legacy sections on `private-gallery-tours` (`private-gallery-tours-1`, `private-gallery-tours-2`, `private-gallery-tours-4`, `private-gallery-tours-5`) regardless of whether `layouts['private-gallery-tours']` is customized or default.
  - All `visualCopy`, `visualImages`, `galleryPhotos`, and `removedPhotos` keys belonging to protected blocks are **never deleted** by `restore-page`.
  - Before setting `s.restoredPages[page] = true`, any legacy `store.copy[id]` or `store.media[slot]` values belonging to protected hidden blocks are materialized into their own block-scoped `visualCopy`/`visualImages` records (within SQL's 350-char key limit), guaranteeing zero fallback loss.
  - Restored layouts retain hidden blocks (including custom/copied hidden sections and merged hidden `art-perspectives-4` on `home`); when the resulting layout matches `defaultBlocksForPage(page)` exactly, `s.layouts[page]` is cleanly deleted so existing default-layout invariants remain intact.
- **Uploaded media protection:**
  - Removed `'restore-page'` from `stale` collection and from the post-commit `pruneUnusedMedia` invocation list in `web/src/app/api/visual/route.ts`. Uploaded files and `MediaFile` registry rows are never deleted as a side effect of restoring a page.
- **Unrelated data & transaction atomicity:**
  - Unrelated pages, `entries` (bookings, enquiries, reviews), `global/order:navigation`, legacy `copy`, and `media` are never modified.
  - Both `restore-page` and `undo-restore-page` execute strictly inside `changeAuthorized(...)` behind `sameOrigin(req)` + `authorized()`, so SQL Server transactions (`sp_getapplock` + `validateSqlStore` + `tx.rollback()`) and JSON writes (temp file + atomic rename) are all-or-nothing.
- **Public payload isolation (`web/lib/store-common.ts`):**
  - `publicVisualData()` now excludes all `global/site:restore-backup:*` keys and excludes default-hidden blocks (including `private-gallery-tours-1/-2/-4/-5`) even when `store.layouts[page]` is `undefined`.
- **Branded confirmation modal (`web/src/features/editor/components/visual-toolbar.tsx`):**
  - Replaced native `window.confirm()` with an accessible modal (`useModalFocus`, `role="dialog"`, `aria-modal="true"`, `aria-labelledby="ve-restore-title"`) displaying the affected page name (`PAGE_LABELS[restorePage]`), explicit **What will change** and **What stays preserved** sections, an explicit **Cancel** button, synchronous ref + `busy` double-submission prevention (`restoreInFlight`), and clear `role="status"` / `role="alert"` feedback.

---

## 3. Recovery Behavior

- **Zero-migration durable snapshot:** Inside the same atomic `restore-page` transaction, `restorePageSafely()` serializes a compact, validated `PageRestoreBackup` JSON snapshot (`version: 1`, `page`, `savedAt`, `hadLayout`, `layout`, `restoredBefore`, and cleared non-protected `visualCopy`, `visualImages`, `galleryPhotos`, `removedPhotos`) into `store.visualCopy['global/site:restore-backup:' + page]`.
  - Compatible with both SQL Server (`VisualText.[Key]` `nvarchar(350)` / `[Value]` `nvarchar(max)`) and the JSON driver without any database migration.
  - Protected from arbitrary text-action tampering by the existing `b.key.startsWith('global/site:')` guard in `/api/visual`.
  - Stripped from `publicVisualData()` so visitors never receive backup payloads.
- **Repeated-restore safety:** If `restore-page` is invoked repeatedly on an already-default page with no new visible changes (`hasRestorableChanges === false`), any existing backup snapshot is **preserved intact** rather than overwritten with an empty default snapshot.
- **Authenticated Undo (`action: 'undo-restore-page'` & toolbar button):**
  - When a backup exists for the active page, an **Undo restore** button renders in the bottom editor toolbar (persisting across page reloads).
  - Clicking **Undo restore** executes `undoPageRestore(store, page)` inside `changeAuthorized(...)`, strictly validating the snapshot before atomically restoring the exact pre-restore layout, `restoredPages[page]` flag, custom text, formatting, uploaded image references, gallery photos, and removed photo lists, while leaving all protected hidden sections untouched and clearing the backup key upon completion.

---

## 4. Data Preservation Test Evidence

Added dedicated isolated regression test suite `web/tests/restore-safety.cjs` (wired into `web/package.json` `npm test`), verifying **9/9** passing checks against disposable local storage and mocked SQL Server transactions:

| Check | Coverage | Result |
| --- | --- | --- |
| 1 | Unauthorized (`403` missing cookie), cross-origin (`403`), invalid page (`400`), and missing-backup undo (`400`) rejections | **VERIFIED PASS** |
| 2 | Restoring `private-gallery-tours` preserves all 4 hidden legacy sections (`-1/-2/-4/-5`), their text/formatting/images, legacy `copy` fallback, unrelated pages, `entries`, `media`, and triggers `0` `pruneUnusedMedia`/`discardImage`/Cloudinary `DELETE` calls; `publicVisualData` hides backup and default-hidden data | **VERIFIED PASS** |
| 3 | Repeated `restore-page` requests preserve the existing backup snapshot and protected hidden legacy data | **VERIFIED PASS** |
| 4 | `undo-restore-page` recovers exact pre-restore `private-gallery-tours` layout, visible text, formatting, uploaded image ref, copied section, and `restoredPages` state | **VERIFIED PASS** |
| 5 | Restoring `home` preserves hidden sections (`art-perspectives-4`, custom hidden section + image), resets visible text/formatting/gallery/removedPhotos/copied section/order, leaves `about` untouched, and recovers all on undo | **VERIFIED PASS** |
| 6 | Failed JSON restore write (`fsPromises.rename` failure) leaves zero partial changes on disk | **VERIFIED PASS** |
| 7 | Corrupt backup JSON fails undo (`400`) atomically without mutating store | **VERIFIED PASS** |
| 8 | `restorePageSafely` + `undoPageRestore` round-trip passes `validateSqlStore()` and materializes legacy `copy`/`media` for hidden Tours sections | **VERIFIED PASS** |
| 9 | Mocked SQL Server transaction failure mid-restore triggers `tx.rollback()` and leaves zero partial SQL changes | **VERIFIED PASS** |

---

## 5. ISS-04 Investigation Results (Drag and Drop Reliability)

Live instrumented Chromium (`msedge.exe`) diagnostics against the production build (`scratch/drag-diag.mjs`) separated automation behavior from real user-facing defects:

1. **Why Playwright `locator.dragTo()` failed in Phase 08 (`nativeDrag=false`):**
   - Event logging confirmed `dragTo()` fired `pointerdown` and `mousedown` on the `<svg>` inside the grip button, then jumped in a single step toward an off-screen/tall target block (`About story`, `810px` tall), never triggering Chromium's native HTML5 `dragstart` threshold.
   - In contrast, **real pointer movement** (`mouse.move` -> `mouse.down` -> stepped `mouse.move` -> `mouse.up`) fired the full native sequence (`pointerdown` -> `mousedown` -> `dragstart` -> `dragover` -> `drop` -> `dragend`) and immediately reordered sections on desktop.
2. **Real user-facing UX defects confirmed & fixed (`web/src/features/editor/components/page-blocks.tsx`, `web/src/app/styles/editor-full-access.css`):**
   - **Tall-section scroll block:** Sections such as `Curated gallery` (`2249px`), `Art collection` (`1587px`), and `Reviews and contact` (`1148px`) pushed adjacent drop targets far below the viewport with no drag-edge scrolling. Added throttled `window.scrollBy({ top: delta, left: 0, behavior: 'instant' })` edge auto-scroll within `130px` of top/bottom edges during active section drags.
   - **Hover collapse & pencil interference during drag:** Leaving the source block faded `.ve-section-tools` to `opacity: 0; pointer-events: none;` mid-drag, and floating `.ve-pencil` overlays remained interactive. Added `html[data-ve-section-dragging]` (suppressing `.ve-pencil`), `.ve-block-dragging` (keeping source toolbar visible and slightly dimming source block), and `.ve-block-drop-target` (dashed `#550a19` drop indicator).
   - **Cross-drag isolation & `dataTransfer` fallback:** Tagged section drags with custom MIME `application/x-nada-section` so `PageBlocks` only intercepts section drags (never `OrderEditor` item drags) and supports `dataTransfer` fallback in `onDrop`.
   - **Sticky header & touch behavior verified:** `.header` (`z-index: 30`, `height: 82px`) remains intentionally above `.ve-section-tools` (`z-index: 25`, `position: absolute; top: 8px; right: 8px;`) so editor controls never obscure site navigation or alter visitor geometry; at `scrollY = 0`, `.ve-section-tools` sits cleanly below the header (`top: 91px` vs header `bottom: 83px`). On touch viewports (`390×844`, `hasTouch: true`, `pointer: coarse`), `.ve-section-tools` is permanently visible (`opacity: 1; pointer-events: auto`) with `40px` touch targets, and **Move section up/down (`↑`/`↓`)** + **Move items (`Move earlier`/`Move later`)** work reliably via touch tap.

---

## 6. Native Drag Verification Status

Verified interactively in isolated Chromium (`scratch/phase085-browser-qa.mjs`) against the production build (`https://localhost:3462`):

| Control / Interaction | Verification Method | Status |
| --- | --- | --- |
| Desktop native section drag (`Philosophy` -> `About story`) | Real pointer sequence (`mouse.move` -> `mouse.down` -> 18-step `mouse.move` -> `mouse.up`) + reload check | **VERIFIED PASS** (`sawDraggingAttr: true`, `sawDropTargetClass: true`, `persistedAfterReload: true`) |
| Desktop tall-section edge auto-scroll (`Curated gallery`, `2249px`) | Real pointer drag held near bottom viewport edge (`y = 850`) | **VERIFIED PASS** (window scrolled smoothly during drag) |
| Desktop section arrows (`Move section up` / `Move section down`) | Real click + saved order check | **VERIFIED PASS** |
| Element reordering (`Move items` -> `Move earlier` / `Move later`) | Real click on `about/about-3/order:story-1` | **VERIFIED PASS** |
| Mobile/Touch section reordering (`390×844`, `hasTouch: true`) | Real `.tap()` on `Move section down` | **VERIFIED PASS** |

---

## 7. Preview Authentication Status

- **Origin validation code (`web/lib/store-common.ts`):** Unchanged and verified passing all `34/34` checks in `web/tests/api-hardening.cjs` (isolated Preview `VERCEL_BRANCH_URL` / `VERCEL_URL` / `PREVIEW_ALLOWED_ORIGINS` acceptance, Production isolation, untrusted origin rejection).
- **Latest Preview Deployment (`d8a1b6f`):** Built and deployed cleanly on Vercel (`state: success`, `Deployment has completed`, inspector: `https://vercel.com/belalhazem511-3598s-projects/nada-advisory/7mfLPntZFF8pVuaxDA1K5Bo5dA14`).
- **Live Read-Only Probe:** `curl -sI https://nada-advisory-git-sallam-belalhazem511-3598s-projects.vercel.app/admin` returned `HTTP/1.1 302 Found` -> `https://vercel.com/sso-api?...` with `X-Robots-Tag: noindex`.
- **Interactive Preview Login Status:** **BLOCKED** for automated headless browser verification due to Vercel Deployment Protection SSO (kept enabled per safety rules). No mutations were attempted against Preview because Preview/Production backend env isolation cannot be inspected locally without exposing credentials.

---

## 8. Updated Client Guide Status

- **VERIFIED PASS:** Updated `docs/CLIENT_USER_GUIDE_SOURCE.md` to accurately document:
  - The new branded **Restore to default** confirmation modal, explicit **What will change** / **What stays preserved** guarantees (including hidden/legacy sections on Private Gallery Tours), and **Cancel** option.
  - Automatic pre-restore backup snapshot and **Undo restore** recovery workflow (persisting across refresh).
  - Updated desktop drag visual feedback / edge auto-scroll and `↑`/`↓` arrow guidance for tall sections and touch screens.
- **Screenshots (`artifacts/phase-08/client-guide/`):** Preserved all `18` existing screenshots (`01-login.png` – `18-sign-out.png`) and added `2` new high-resolution (`2880×1800` @2x) screenshots visually verified free of credentials/PII/clutter:
  - `19-restore-confirmation.png`
  - `20-undo-restore.png`

---

## 9. ZIP Asset Package Location

- **Local Git-Ignored Path:** `artifacts/phase-08/NADA_Client_Guide_Assets.zip`
- **Verified Contents:** `21` entries (`CLIENT_USER_GUIDE_SOURCE.md` + `client-guide/01-login.png` through `client-guide/20-undo-restore.png`), `20,740,526` bytes (~19.8 MiB).
- **Hygiene Check:** Confirmed excluded from Git (`git status` clean of artifacts/ZIP/PDF), containing zero credentials, zero customer PII, zero database files, and zero development artifacts.

---

## 10. Modified & Created Files

| File | Summary |
| --- | --- |
| `web/lib/page-restore.ts` *(new)* | Safe, recoverable page restoration (`restorePageSafely`, `undoPageRestore`, legacy fallback materialization, protected hidden sections, repeated-restore backup protection, strict snapshot validation) |
| `web/src/shared/utils/section-copy.ts` | Shared `RESTORE_BACKUP_PREFIX` & `restoreBackupKey` helper |
| `web/lib/store-common.ts` | Strip `global/site:restore-backup:*` and default-hidden blocks from `publicVisualData()` |
| `web/src/app/api/visual/route.ts` | Wire `restore-page` -> `restorePageSafely`, add `undo-restore-page` -> `undoPageRestore`, remove `'restore-page'` from `pruneUnusedMedia` |
| `web/src/features/editor/components/visual-toolbar.tsx` | Branded accessible Restore confirmation modal, double-submit guard, status/error feedback, and **Undo restore** toolbar recovery control |
| `web/src/features/editor/components/page-blocks.tsx` | Section drag MIME isolation, visual source/target states, pencil suppression, and instant edge auto-scroll for tall sections |
| `web/src/app/styles/client-revisions.css` | Styles for Restore confirmation modal, Undo button, and toolbar status/error banners |
| `web/src/app/styles/editor-full-access.css` | Keep source section toolbar visible during drag, dim dragging section, dashed drop target outline, hide pencils during section drag |
| `web/tests/restore-safety.cjs` *(new)* | 9-check isolated data-preservation, media-safety, rollback, and recovery regression suite |
| `web/package.json` | Wired `tests/restore-safety.cjs` into `npm test` |
| `docs/CLIENT_USER_GUIDE_SOURCE.md` | Updated Section 6 & Section 8 for safe/recoverable Restore, Undo restore, and drag guidance |
| `docs/PHASE_08_5_PROGRESS.md` *(new)* | Phase 08.5 execution checkpoint log |
| `docs/PHASE_08_5_FINAL_REPORT.md` *(new)* | This Phase 08.5 final report |

---

## 11. Automated Testing Results

All checks executed after the final code edit:

- **TypeScript (`cd web && npm run typecheck`):** **VERIFIED PASS** (`0` errors)
- **ESLint (`cd web && npm run lint`):** **VERIFIED PASS** (`0` errors, `8` pre-existing `@next/next/no-img-element` warnings)
- **Node Test Suites (`21/21` suites):** **VERIFIED PASS**
  - `api-smoke.cjs` (22/22), `session-revocation.cjs`, `auth-session-login.cjs`, `media-lifecycle.cjs`, `media-safety.cjs`, `provider-error-safety.cjs`, `image-validation.cjs`, `resource-limits.cjs`, `sql-media-cleanup.cjs`, `database-integrity.cjs`, `import-preflight.cjs` (15/15, outside Windows sandbox for NTFS hardlinks), `seo-metadata.cjs`, `api-hardening.cjs` (34/34), `csp-security.cjs`, `editor-order.cjs` (8/8), `merge-perspectives.cjs`, `smooth-scroll.cjs`, `batch6.cjs` (28/28), `batch6-maintenance.cjs` (6/6, outside Windows sandbox for NTFS hardlinks), `client-revisions.cjs` (6/6), **`restore-safety.cjs` (9/9)**
- **Dependency Audit (`cd web && npm audit --json`):** **VERIFIED PASS** (`0` vulnerabilities across `338` packages)
- **Isolated Browser QA:**
  - `phase085-browser-qa.mjs`: **VERIFIED PASS** (Restore modal + Cancel + Confirm + hidden Tours preservation + reload + Undo restore; real desktop pointer drag + reload; tall-section edge auto-scroll; Up/Down arrows; `Move items`; mobile `390×844` touch tap reorder)
  - `artifacts/qa/run-qa.mjs`: **VERIFIED PASS** (`21/21` checks, `35` responsive viewports)

---

## 12. Build Results

- `cd web && npm run build` (Next.js `16.5.0` Turbopack, executed outside Windows sandbox due to Turbopack junction creation): **VERIFIED PASS**
  - Compiled in `1464 ms`, TypeScript finished in `3.1 s` (`0` errors), all `17` routes + Proxy middleware built cleanly.
  - Only the pre-existing `lib/media.mjs:28:10` dynamic `MEDIA_ROOT` tracing warning remains.

---

## 13. Commit Hashes

- **Previous `sallam` HEAD (end of Phase 08):** `6fd52e8afc665f532dbad4d208476fb7c5e71b1d`
- **Phase 08.5 implementation, tests & client guide commit on `sallam`:** `d8a1b6f2078fa5d1f7e47d6aca7003823646a243`
- **Phase 08.5 final report & progress log commit on `sallam`:** Committed immediately after generating this report.
- **Production `origin/main`:** Untouched at `03b128ef46c466013431dbbbef261db51bb163d0` (PR #22).
- **Backup Stash (`stash@{0}`):** Untouched at `14d1b6dd787968526e4ac9c3752ae992798cf40e`.

---

## 14. Verified Preview URL

- **Vercel Preview Branch URL:** `https://nada-advisory-git-sallam-belalhazem511-3598s-projects.vercel.app`
- **Latest Deployment (`d8a1b6f`):** `state: success` (`Deployment has completed`) — [Vercel Deployment Inspector](https://vercel.com/belalhazem511-3598s-projects/nada-advisory/7mfLPntZFF8pVuaxDA1K5Bo5dA14)

---

## 15. Remaining Limitations

1. **Vercel Preview SSO Gate (`BLOCKED`):** Interactive `/admin` login on the live Vercel Preview URL remains gated behind Vercel team SSO (`302 -> vercel.com/sso-api`); must be confirmed interactively by an authorized Vercel team member (read-only if Preview shares Production storage).
2. **External Production Services (`IMPLEMENTED — NOT VERIFIED`):** Live production SQL Server, Cloudinary, and SMTP accounts were not exercised per data-safety rules (covered via isolated JSON, mocked SQL transactions/validation, mocked Cloudinary fetch, and local loopback SMTP).
3. **Browser Engine Coverage (`PARTIALLY VERIFIED`):** Interactive browser QA executed on Chromium/Microsoft Edge (Windows); Safari (WebKit) and Firefox were not executed locally.
4. **Pre-existing Minor Items:** Low-priority pre-existing copy spacing in `web/src/features/about/sections/story.tsx` (`Connecting art,people`) and `8` pre-existing ESLint `<img>` warnings were preserved intentionally to avoid unrelated edits.

---

## 16. Final Release Recommendation

**Recommendation: `READY WITH DOCUMENTED LIMITATIONS`**

**Basis:** Both remaining release risks from Phase 08 are resolved and verified with automated and live-browser evidence:
- **ISS-02 (Critical Data Protection):** `restore-page` now preserves all hidden and legacy sections (including `private-gallery-tours-1/-2/-4/-5`), never deletes uploaded media, saves a durable zero-migration backup snapshot with **Undo restore** recovery, and presents an accessible branded confirmation modal (`9/9` new regression checks + browser verification passing).
- **ISS-04 (Drag-and-Drop Reliability):** Confirmed real desktop pointer dragging works natively, added drop-target highlights, source-toolbar persistence, pencil suppression, MIME isolation, and tall-section edge auto-scroll, and verified desktop drag, arrow controls, `Move items`, and mobile touch controls (`21/21` automated suites + `21/21` `run-qa.mjs` + `phase085-browser-qa.mjs` passing).
- **Handover Assets:** Updated `docs/CLIENT_USER_GUIDE_SOURCE.md`, captured 20 clean screenshots, and packaged `artifacts/phase-08/NADA_Client_Guide_Assets.zip`.
- **Only remaining manual gate before merging `sallam` -> `main`:** An authorized team member signing in past Vercel SSO on `https://nada-advisory-git-sallam-belalhazem511-3598s-projects.vercel.app/admin` to confirm Preview login interactively.
