# Client revisions — recovery audit (Phase 00)

Audit date: 2026-12-31. Auditor: Antigravity (continuing interrupted OpenAI Codex work).

## 1. Actual repository state at takeover

| Item | Observed |
| --- | --- |
| Branch | `sallam` |
| HEAD | `c4bcdfd` (`feat: add subtle monochromatic Senvadro developer credit to footer`) — matches the stated baseline |
| Remote | `origin https://github.com/belalhazem511/nada-advisory.git` (fetch + push) |
| Staged changes | none |
| Unstaged (tracked) | `.gitignore`, `web/package-lock.json`, `web/src/app/api/visual/route.ts`, `web/src/app/globals.css`, `web/src/app/private-gallery-tours/page.tsx`, `web/src/features/editor/components/page-blocks.tsx`, `section-toolbar.tsx`, `visual-toolbar.tsx`, `web/src/features/home/sections/entrance.tsx`, `reviews-contact.tsx`, `web/src/shared/components/copy.tsx`, `web/src/shared/context/content-provider.tsx` |
| Untracked | `docs/CLIENT_REVISIONS_CHECKLIST.md`, `web/src/app/styles/client-revisions.css`, `web/src/features/editor/components/copy-section.tsx`, `text-controls.tsx`, `web/src/shared/utils/client-layout.ts`, `text-style.ts` |
| Ignored local artifacts | `Website Edits.pdf`, `artifacts/before/{home,tours}.png` (Codex baselines), `tmp/` (Codex scripts, PDF renders, a local pdf-tools install) |
| Backup stash | `stash@{0}: On sallam: Backup before syncing sallam with main` — present, untouched |
| Instructions | `web/AGENTS.md` (Next.js 16 agent notice). No `CLAUDE.md`, no root `AGENTS.md`. `.agents/skills/stitch` exists (not relevant). |
| Local secrets | No `.env`/`.env.local` in `web/` — local runs default to isolated JSON storage. |
| Toolchain | Node v24.15.0, npm 11.12.1, Microsoft Edge installed (Playwright `msedge` channel used by the existing harnesses). |
| Sandbox note | `.git` is not writable from the default command sandbox; git write operations are run individually with elevated permission. |

### Preservation of the initial working tree (non-destructive)

1. `artifacts/recovery/initial-wip/tracked.patch` — binary `git diff` of all tracked changes (git-ignored).
2. `artifacts/recovery/initial-wip/untracked/…` — byte copies of every untracked file plus `untracked-list.txt`.
3. `refs/recovery/codex-wip-initial` → `1f7d405` — a `git stash create` commit object stored under a private ref. It is **not** in the stash list, is never pushed, and `stash@{0}` is unchanged.

## 2. Classification of the Codex changes

| Change | Classification | Notes |
| --- | --- | --- |
| `.gitignore` (+PDF, `/tmp/`, `/artifacts/`) | Complete and correct | Retain. |
| `package-lock.json` minimatch 11.0.10 → 11.0.31 (+ `brace-expansion` 5.1.6, `@isaacs/nonrecursive-glob-match` 1.1.14) | Complete (to be verified by audit) | `node_modules` already resolves 11.0.31. Dev-only path (eslint, @typescript-eslint). |
| `entrance.tsx` hero copy with new IDs `app.hero.*.v2` | Complete, needs visual verification | New IDs bypass old CMS overrides without overwriting them; old records remain recoverable. |
| `client-revisions.css` hero font-size override | Partially implemented | Size reduction is needed (headline is ~3× longer than “Beyond”), must be verified for clipping at all widths. |
| `reviews-contact.tsx` heading “What clients say” (single line, new ID) | Partially implemented | Unused `RequestForm` import; added `id="testimonials"` while the “Leave a review” link still targets the tours testimonials section that the PDF removes → broken review path. |
| `client-layout.ts` `clientLayout()` | Incorrect | Presentation-time filter *drops* tours blocks; the first layout save would then persist the filtered list and silently delete those blocks from the stored layout. Revision key is reset by `restore-page`, which re-applies the migration on the old defaults. |
| `client-layout.ts` `withBookingContent()` | Incorrect | View-only inheritance of tours booking edits; it stops as soon as the home layout is saved (the home booking would silently revert to defaults) and, until then, edits to the tours booking leak into the home booking (shared mutable content). |
| `text-style.ts` | Mostly correct | Strict whitelist validation is sound; empty formats are stored as `"{}"` instead of being removed; structural-key protection to be widened (forms, nav, header, footer, reviews). |
| `route.ts` text `format` handling | Partially implemented | Validation present; reserved-key check extended to `style:`. |
| `route.ts` `copy-section` | Incorrect | Copies **every** legacy `copy` entry into the new scope (hundreds of unrelated keys), no type/destination compatibility check, no structural protection, no key-length guard, relies on the faulty `clientLayout`. |
| `copy.tsx` | Broken | Codex’s PowerShell write corrupted Unicode: the arrow/symbol regex became `[\s??????�+-�]` and the restore placeholder contains `�`. Logic otherwise reasonable. |
| `text-controls.tsx` | Partially implemented, corrupted | `Saving…` corrupted; alignment via a select only; logic otherwise reasonable. |
| `copy-section.tsx` | Partially implemented, corrupted | Button label `?`, close `�`; no compatibility filtering. |
| `visual-toolbar.tsx` | Partially implemented | Links now navigate in Edit Mode, but labels inside links can only be edited from the hover pencil, which is hidden on touch devices (`final-qa.css`), and there is no keyboard path. No unsaved-draft protection. |
| `content-provider.tsx` | Partially implemented | Session-persisted Edit Mode is fine; `withBookingContent` must be replaced. |
| `page-blocks.tsx`, `section-toolbar.tsx`, tours `page.tsx` | Partially implemented | `defaults` prop now ignored (lint warning); hidden-section discovery depends on the faulty filter. |
| `docs/CLIENT_REVISIONS_CHECKLIST.md` | Complete (as a checklist) | Retain and update. |

## 3. Verified architecture

- Next.js 16.5 App Router (`web/src/app`), React 19.3. Root layout reads the whole store server-side (`lib/store.read()`) and hands it to `ContentProvider`; admins receive the full store, visitors receive `publicVisualData()` (hidden-block content stripped).
- Pages render `PageBlocks` with a layout (`layouts[page]`, else defaults); each block is wrapped in a `Scope` of `page/blockId`. `Copy` resolves `visualCopy[scope/id] ?? copy[id] (legacy, unless page restored) ?? default`.
- Storage: `lib/store.ts` selects SQL Server (`DATABASE_CONNECTION_STRING`/`STORE_DRIVER`) or local JSON (`NADA_DATA_DIR/store.json`). Every mutation runs inside one `change()`; the SQL driver diffs before/after and writes in a single transaction (atomic). `VisualText` keys are ≤ 350 chars; `PageLayoutBlock` ids ≤ 100.
- Read-time migrations already exist: `mergePerspectives()` runs on every read/change and is persisted with the next ordinary transaction, guarded by a marker in `visualCopy`. This is the precedent used for the client revisions.
- Auth: signed HTTP-only session cookie + persistent session version; `/api/visual` checks same-origin + `authorized()` and re-validates the version at commit (`changeAuthorized`).
- Images: Cloudinary URLs (legacy `/api/visual-media/…`), referenced from `visualImages`/`galleryPhotos`.
- Booking: one `RequestForm` component → `/api/submissions` (rate-limited, optional SMTP).
- Tests: Node scripts in `web/tests` with isolated temporary JSON and mocked Cloudinary/SMTP; Playwright + Edge harnesses for browser QA.

## 4. Outstanding requirements (from the PDF, all four pages visually inspected)

1. Hero: overline “Art advisory and procurement services”; headline “Discover, source / and *acquire art*” (italic on the second phrase, as in the existing `em` style).
2. Home: “Plan your visit” booking section directly beneath “Experience art at your local galleries”.
3. Home reviews: heading “What clients say”, remove the old second heading line and its spacing; keep slider and reviews.
4. Tours page: hide hero (“Discover art with new eyes”) and story (“Take a moment to look closer”) and every other non-booking section — “Only this” booking section remains, plus shared header/footer.
5. Editor: navigation in Edit Mode, text formatting, recoverable text removal, cross-page section copy, security review.
6. Dependency advisory GHSA-p9q2-3w37-w9wr (minimatch 11.0.0 – < 11.0.25, dev-only ReDoS/complexity DoS).

## 5. Risks and blockers

- **Data preservation**: the tours sections must be hidden (recoverable), never dropped. The home booking must get an independent, persisted copy of any customised tours booking text.
- **Review submission path**: the only public review form lives in the tours testimonials section, which the PDF removes. To avoid losing functionality, the review form will be offered from the home “What clients say” section (the existing “Leave a review” link becomes an in-place disclosure using the same `RequestForm kind="review"`).
- **Encoding**: Codex’s PowerShell writes corrupted UTF-8. All source edits are made with UTF-8-safe file tools.
- **Production data**: no `.env` locally; all mutation tests use temporary JSON stores and mocked integrations. Vercel preview may share production storage — to be verified before any preview mutation.
- No blockers identified that require approval.

## 6. Implementation plan

1. Replace `clientLayout`/`withBookingContent` with a persisted, idempotent read-time migration `applyClientRevisions()` (pattern of `mergePerspectives`): home gets an inserted booking block with copied (not shared) content; tours non-booking blocks are marked `hidden` (kept, restorable). Update the page defaults so “Restore to default” yields the new design.
2. Fix Unicode corruption; finish `Copy`, `TextControls` (size, bold, italic, left/centre/right, reset, remove/restore) with server-side whitelist validation and structural-key protection.
3. Edit Mode navigation: links navigate; labels inside links edit via pencil (also on touch), keyboard F2; unsaved-draft guard; Edit Mode persists across pages.
4. Rewrite `copy-section` server action: compatibility rules, structural protection, scoped record copy only, key-length validation, atomic single transaction, unique ids.
5. Tests: unit tests for the migration and text-style validation; route tests for copy/format/hide (auth, validation); Playwright browser QA on an isolated build.
6. Dependency verification, review pass, commits on `sallam`, push, Vercel preview verification, final report.
