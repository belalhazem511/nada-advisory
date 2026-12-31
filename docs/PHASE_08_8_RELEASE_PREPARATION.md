# NADA Advisory — Phase 08.8 Release & Production Recovery Preparation

**Date:** 2026-12-31  
**Workspace:** `D:\nada-advisory-main\nada-advisory-main`  
**Development Branch:** `sallam` (base commit `40aa074`)  
**Production Branch:** `main` (current remote `origin/main` at `a9d6124e13ca05bc64170c4a23ff4ac70a9f5358` — `Revert d916ea9 and restore the production source tree from 03b128e`; untouched)  
**Backup Stash:** `stash@{0}` (`14d1b6dd787968526e4ac9c3752ae992798cf40e`) — intact and untouched  
**Status:** **PREPARED — PREVIEW DB SEPARATION POSTPONED; NO LIVE DB WRITES, NO VERCEL ENV CHANGES, NO MERGE TO `main`**

---

## 1. Approved Local Content Backup (`D:\NADA-Approved-Recovery\`)

The owner personally reviewed and approved the reconstructed homepage running on `http://localhost:3000` (strictly isolated JSON storage: `artifacts/recovery/isolated-preview-data/store.json`). A permanent, sanitized, checksum-verified recovery package has been created at:

- **Package Root:** `D:\NADA-Approved-Recovery\`
- **Sanitized Master Export (input to SQL recovery):** `D:\NADA-Approved-Recovery\approved-homepage-export.json`
- **Granular Verified Exports:**
  - `D:\NADA-Approved-Recovery\approved-layout.json` (`11` blocks: `7` visible, `4` hidden; `art-perspectives-3` excluded)
  - `D:\NADA-Approved-Recovery\approved-text.json` (`10` approved `home/*` `VisualText` overrides)
  - `D:\NADA-Approved-Recovery\approved-formatting.json` (`{}` — no custom `style:*` overrides)
  - `D:\NADA-Approved-Recovery\approved-gallery-ordering.json` (`home/home-2/order:gallery`, preserved under hidden `home-2`)
  - `D:\NADA-Approved-Recovery\approved-image-references.json` (`{}` — shipped `/art/art-*.webp` defaults active)
- **Approved Visual Reference Screenshots:** `D:\NADA-Approved-Recovery\screenshots\` (`home-390-light.png`, `home-768-light.png`, `home-1440-light.png`, `home-1440-dark.png`, `home-1920-light.png`)
- **Recovery Scripts:**
  - `D:\NADA-Approved-Recovery\scripts\apply-home-recovery.mjs` (local JSON utility)
  - `D:\NADA-Approved-Recovery\scripts\recover-home-sql.mjs` (transactional SQL Server homepage-only recovery utility)
- **Offline Simulation Evidence:** `D:\NADA-Approved-Recovery\docs\offline-sql-simulation.json`
- **Verification Checksums:** `D:\NADA-Approved-Recovery\SHA256SUMS.txt` (`16` files verified)
- **Sanitization Verified:** Contains **zero** credentials, **zero** `AuthState`/session tokens, **zero** customer PII (`Entries` / bookings / enquiries / reviews), and **zero** unrelated pages.

---

## 2. Production Database Backup Requirements (MANDATORY BEFORE ANY WRITE)

Before executing `--apply` against Production SQL Server:

1. **Take a full fresh database backup** (`.bak` / `.bacpac` export or provider manual snapshot) of the live Production SQL Server database and confirm backup completion + checksum/size.
2. **Verify Point-in-Time Recovery (PITR)** status and retention window in the database host console.
3. **Freeze admin edits** on both Production and Preview during the recovery window (~5 minutes).
4. **Never restore a full backup over Production** and **never** run `db:import` with local `store.json` against Production.

---

## 3. Preview Environment Isolation Instructions (Phase 4)

### Current Status & Decision (Postponed)
Production (`https://nada-advisory-six.vercel.app`) and Preview (`https://nada-advisory-git-sallam-belalhazem511-3598s-projects.vercel.app`) currently share the same SQL Server `DATABASE_CONNECTION_STRING` on Vercel project `nada-advisory`. **Per project owner decision, Preview database separation is postponed for now** (no Vercel environment variables are changed and no new database is created). **Operational rule while shared:** never run mutations, Restore to Default, or Undo Restore tests on Preview.

### Local Isolated SQL Database Availability Check
- Checked locally: `sqllocaldb` is **not installed** on this workstation, and no separate non-production `DATABASE_CONNECTION_STRING` exists locally.
- **No paid resources were created** and **no live Vercel env vars were changed**.

### Exact Vercel Environment Variable Separation Plan (Preview Scope ONLY — Keep Production Unchanged)
In **Vercel Dashboard → Project `nada-advisory` → Settings → Environment Variables**, ensure Production variables are scoped strictly to **Production**, and configure **Preview**-scoped overrides:

| Environment Variable | Production Scope | Preview Scope (Required Change) | Purpose |
| --- | --- | --- | --- |
| `DATABASE_CONNECTION_STRING` | **Unchanged** (live Prod SQL DB) | **Separate Preview SQL DB** (or dedicated separate schema via `DB_SCHEMA=preview` ONLY if a second DB is not available — separate DB strongly preferred) | Prevents Preview CMS/layout/restore/logout writes from touching Production |
| `DB_SCHEMA` | **Unchanged** (`dbo`) | `dbo` (on separate Preview DB) or `preview` (only as temporary fallback if sharing a server; run `npm run db:migrate` against Preview target first) | Isolates CMS tables & `AuthState` |
| `CLOUDINARY_FOLDER` | **Unchanged** (`nada-advisory`) | `nada-advisory-preview` (or dedicated Preview Cloudinary account) | Separates Preview image uploads from live client media |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `APP_PASSWORD`, `NOTIFY_FROM`, `NOTIFY_TO` | **Unchanged** | **Unset / removed** for Preview | Guarantees Preview tests can never send real customer/owner emails (`Delivery: Not configured`) |
| `ADMIN_PASSWORD` | **Unchanged** | **Unique Preview-only password** (`>= 12` chars) | Separates Preview admin credentials from Production |
| `ADMIN_SESSION_SECRET` | **Unchanged** | **Unique Preview-only 32+ byte random hex** | Cryptographically isolates Preview session tokens from Production |
| `NEXT_PUBLIC_SITE_URL` | **Unchanged** (`https://nada-advisory-six.vercel.app`) | **Keep pointing to Production** (canonical SEO unchanged; Preview origin validation uses Vercel's `VERCEL_BRANCH_URL` / `VERCEL_URL` automatically) | Keeps SEO canonicals accurate while `sameOrigin()` stays isolated |
| `PREVIEW_ALLOWED_ORIGINS` | Unset | Optional (only if custom Preview aliases are added) | Explicit Preview-only alias allowlist |

---

## 4. Dedicated Homepage-Only SQL Recovery Script

- **Workspace Path:** `web/scripts/recover-home-sql.mjs`
- **Permanent Package Copy:** `D:\NADA-Approved-Recovery\scripts\recover-home-sql.mjs`
- **Regression Suite:** `web/tests/recover-home-sql.cjs` (`4/4` PASS)

### Built-In Safety Protections
- **Strict `home`-only scope:** Touches ONLY `PageLayoutBlock WHERE Page = N'home'` and the validated `home/*` keys in `VisualText` (plus idempotent check of `global/site:perspectives-merged-v1` and `global/site:client-revisions-v1`).
- **Zero collateral writes:** Never touches `Entries`, `AuthState`, `MediaFile`, `ArtworkMedia`, `VisualImage`, `GalleryPhoto`, `RemovedPhoto`, `ContentText`, `RestoredPage`, `global/order:navigation`, or any other page (`about`, `services`, `contact`, `private-gallery-tours`, `art-perspectives`).
- **Transactional lock & invariants:** Runs inside `sql.Transaction` guarded by `sp_getapplock @Resource = N'nada:store'`, checks pre- and post-write row counts of `Entries`, `MediaFile`, `AuthState`, and non-`home` `PageLayoutBlock` rows, and rolls back automatically if any invariant fails.
- **Unexpected-change detection:** Aborts with exit code `2` before writing if unexpected `home` layouts, differing `home/*` `VisualText` edits, or a **non-empty** `global/site:restore-backup:home` snapshot exist (unless `--allow-overwrite` is explicitly supplied).
- **Backup preservation:** Never deletes `global/site:restore-backup:home` unless `--clean-empty-backup` is explicitly passed **and** the existing snapshot is verified empty (`hadLayout: false`, `visualCopy/visualImages/galleryPhotos/removedPhotos` all `{}`) **and** archived via `--audit-out`.
- **Safe execution modes:**
  1. `--offline-simulate` (zero DB/network calls)
  2. `--dry-run` (default — strictly read-only `SELECT` diff against target SQL DB)
  3. `--rollback-test` (runs full transaction against target SQL DB and explicitly executes `tx.rollback()`)
  4. `--apply --confirm-home-recovery` (commits only when explicitly confirmed)

---

## 5. Offline Dry-Run & Verification Results (Phase 5)

> **SQL Integration Testing Disclosure:** Because no local SQL Server instance (`sqllocaldb` unavailable) and no isolated non-production `DATABASE_CONNECTION_STRING` exist on this workstation, actual live SQL Server integration testing remains **PENDING** until executed against an isolated SQL Server database (first with `--dry-run`, then `--rollback-test`). Complete offline/mocked SQL verification passed cleanly.

### Offline SQL Simulation Results (`D:\NADA-Approved-Recovery\docs\offline-sql-simulation.json`)
Executed `node web/scripts/recover-home-sql.mjs --source D:\NADA-Approved-Recovery\approved-homepage-export.json --offline-simulate`:
- **`dryRun`:** `committed: false`, `blockedByConflicts: false`, `layoutAction: REPLACE_HOME_BLOCKS` (`0 -> 11` blocks), `textUpserts: 11`, `backupSnapshot: { exists: true, isEmpty: true, action: ARCHIVE_AND_DELETE_EMPTY_BACKUP }`.
- **`rollbackTest`:** `committed: false`, `rolledBack: true`, verified `11` layout blocks + `11` text keys inside tx before full rollback.
- **`firstApply`:** `committed: true`, `rolledBack: false`, `afterHomeLayoutCount: 11`, `afterHomeTextCount: 11`.
- **`secondApplyIdempotent`:** `committed: true`, `idempotentNoOp: true`, `layoutAction: NOOP_ALREADY_MATCHES`, `textUpserts: 0` (proves safe re-execution).
- **Unrelated Record Preservation:** `EntriesCount: 3 -> 3`, `MediaFileCount: 12 -> 12`, `AuthStateCount: 1 -> 1`, `OtherLayoutRows: 2 -> 2`, `OtherVisualTextRows: 4 -> 4`.

### Automated Quality & Regression Verification
- `npm run typecheck`: **PASS** (`0` errors)
- `npm run lint`: **PASS** (`0` errors, `8` pre-existing `<img>` warnings)
- Automated Node test suites: **`23/23` PASS**
  - Existing `20` core suites (`api-smoke`, `session-revocation`, `auth-session-login`, `media-lifecycle`, `media-safety`, `provider-error-safety`, `image-validation`, `resource-limits`, `sql-media-cleanup`, `database-integrity`, `import-preflight`, `seo-metadata`, `api-hardening` [34/34], `csp-security`, `editor-order`, `merge-perspectives`, `smooth-scroll`, `batch6` [28/28], `batch6-maintenance` [6/6], `client-revisions` [6/6])
  - Updated `restore-safety.cjs` (**`11/11` PASS** — includes new Phase 3 empty-snapshot prevention, useful-backup preservation, public projection isolation, and HTTP `409` Undo overwrite confirmation tests!)
  - New `home-recovery.cjs` (**`4/4` PASS**)
  - New `recover-home-sql.cjs` (**`4/4` PASS**)
- `npm run build`: **PASS** (`17` routes + Proxy middleware)
- Browser verification:
  - Phase 08.7 Edge verification on `http://localhost:3000`: **PASS** (exact 9-item sequence, 0 overflow, 0 broken images, Light/Dark, reload & Visual Editor persistence, other pages intact)
  - Phase 08.8 Undo overwrite confirmation browser test (isolated): verified cleanly below.

---

## 6. Expected Database Changes on Production (When Approved)

| SQL Table | Expected Change |
| --- | --- |
| `dbo.PageLayoutBlock` (`Page = 'home'`) | Insert **11 rows** (`SortOrder 0..10`): `home-1` (visible), `home-2` (hidden), `home-3` (hidden), `home-4` (hidden), `home-5` (visible), `home-6` (hidden), `art-perspectives-1` (visible), `art-perspectives-2` (visible), `home-7` (visible), `home-booking` (`private-gallery-tours-3`, visible), `home-8` (visible). |
| `dbo.VisualText` (`home/*`) | Upsert **11 keys**: `home/home-5/service.0.title`, `home/home-5/service.1.title`, `home/home-2/order:gallery`, `home/art-perspectives-2/app/art-perspectives/page:1`, `page:2`, `app.art-perspectives.page.extra.1`, `interest.0`..`interest.4`. |
| `dbo.VisualText` (`global/site:restore-backup:home`) | Archived to `--audit-out` JSON and deleted **only if** verified empty and `--clean-empty-backup` is passed. |
| `dbo.Entries`, `dbo.AuthState`, `dbo.MediaFile`, `dbo.VisualImage`, `dbo.GalleryPhoto`, `dbo.RemovedPhoto`, `dbo.RestoredPage`, `dbo.ContentText`, `dbo.ArtworkMedia`, non-`home` rows | **0 rows modified.** |

---

## 7. Rollback Procedure

1. **Before commit (`--dry-run` / `--rollback-test`):** Zero changes persisted.
2. **Immediately after `--apply` if an issue is spotted:**
   - **Fastest scoped rollback:** Use the `--audit-out` JSON captured before apply to restore exact pre-apply `PageLayoutBlock WHERE Page = N'home'` and `VisualText WHERE [Key] LIKE N'home/%'` rows (or restore from the full pre-recovery SQL Server backup taken in Step 2 into an isolated DB and copy back).
   - **Full DB rollback (last resort only):** Restore the full fresh backup taken immediately before Step 4 (only if no new customer bookings/enquiries arrived in the interim; otherwise merge `Entries` first and rotate `ADMIN_SESSION_SECRET`).

---

## 8. Git Changes Prepared on `sallam` (Not Committed Yet)

| File | Purpose |
| --- | --- |
| `web/lib/page-restore.ts` | Phase 3 safeguards: `isMeaningfulRestoreBackup`, never write empty snapshot, never overwrite useful backup with empty restore, `hasPostRestoreEdits`, `UndoOverwriteConfirmationError` |
| `web/src/app/api/visual/route.ts` | Pass `confirmOverwrite` to `undoPageRestore`; return HTTP `409 Conflict` (`requiresConfirmation: true`) when newer edits would be overwritten |
| `web/src/services/visual.ts` | `VisualActionError` carrying `status` & `requiresConfirmation` |
| `web/src/features/editor/components/visual-toolbar.tsx` | Hide non-meaningful backups; display explicit branded **Overwrite newer edits?** modal before Undo Restore overwrites newer saved content |
| `web/tests/restore-safety.cjs` | Added regression tests for empty-snapshot prevention, stale-empty undo rejection, and HTTP `409` -> confirmed Undo overwrite flow (`11/11` PASS) |
| `web/scripts/apply-home-recovery.mjs` | Local JSON recovery utility |
| `web/scripts/recover-home-sql.mjs` | Transactional SQL Server homepage-only recovery utility |
| `web/tests/home-recovery.cjs` | Isolated unit tests for local recovery utility (`4/4` PASS) |
| `web/tests/recover-home-sql.cjs` | Offline mocked SQL tests for SQL recovery utility (`4/4` PASS) |
| `docs/PHASE_08_8_RELEASE_PREPARATION.md` | This release checklist and recovery runbook |

---

## 9. Recommended Deployment & Recovery Sequence (After Explicit Approval)

1. **Keep Preview strictly read-only** until Preview DB separation is scheduled (Step 3 above).
2. **Verify `origin/sallam` Preview deployment** completes cleanly (read-only check; zero Preview mutations).
3. **Take a full fresh Production SQL Server backup** (Step 2).
4. **Run SQL recovery in strictly read-only `--dry-run` mode** against Production (`--audit-out` saved locally) and inspect the exact proposed diff and unrelated invariants.
5. **Merge `sallam` → `main` via Pull Request** (bringing Production from `a9d6124` to `sallam` so `publicVisualData()` strips `global/site:restore-backup:*` and default-hidden blocks, and the hardened restore/undo safeguards replace the old destructive `restore-page`).
6. **Execute `--apply --confirm-home-recovery --clean-empty-backup --audit-out <path>`** against Production only after owner sign-off on the `--dry-run` diff and pre-recovery backup. *(Do not run `--rollback-test` directly against live Production; test against an isolated copy if available.)*
7. **Final live sanity check** on Production (`GET /`, `/services`, `/private-gallery-tours`, `/about`, `/contact`, and owner read-only `/admin` login).

---

## 10. Remaining Risks & Open Items

1. **Live SQL Server integration untested locally:** `recover-home-sql.mjs` is thoroughly tested via mocked SQL transactions (`4/4` PASS + offline simulation), but must be dry-run (`--dry-run` + `--rollback-test`) against a real SQL Server connection before `--apply`.
2. **Client-uploaded homepage photos:** The approved local homepage uses shipped `/art/art-*.webp` defaults (`visualImages: {}`). If the owner wishes to re-attach previously uploaded Cloudinary photos from `dbo.MediaFile`, those can be inspected read-only and re-linked safely via the Visual Editor after recovery.
3. **Production still runs `a9d6124` (source tree of `03b128e`) until `sallam` is merged to `main`:** Until merged, Production still has the old destructive `restore-page` and exposes `global/site:restore-backup:*` if present — **do not click Restore to default on Production or Preview until after merge**.
4. **Vercel Preview SSO verification:** Interactive Preview `/admin` login behind Vercel SSO should be confirmed by an authorized team member once Preview points to its own isolated database.
