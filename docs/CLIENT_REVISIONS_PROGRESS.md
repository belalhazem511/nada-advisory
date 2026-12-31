# Client revisions — progress log

Resume guide: read `docs/CLIENT_REVISIONS_RECOVERY.md` first, then this file. Work only on `sallam`; never touch `stash@{0}`; never merge to `main`; never deploy to production.

## Current phase

PHASE 06 — GitHub & Vercel Preview verification (implementation & QA complete).

## Completed

- PHASE 00: Recovery audit complete; Codex WIP preserved in `artifacts/recovery/initial-wip/` and `refs/recovery/codex-wip-initial` (`1f7d405`); `docs/CLIENT_REVISIONS_RECOVERY.md` written.
- PHASE 01: Hero copy updated with new copy IDs (`app.hero.*.v2`), hero responsive sizing tuned (`client-revisions.css`), `applyClientRevisions` migration (`web/lib/client-revisions.ts`) inserts independent `private-gallery-tours-3` booking section after `home-7` and hides non-booking tours sections non-destructively, `reviews-contact.tsx` updated to `"What clients say"` with in-page `"Leave a review"` disclosure, `RequestForm` hardened against rapid double-submit races.
- PHASE 02: Fixed Edit Mode navigation (`order-editor.tsx` & `visual-toolbar.tsx` stop overlapping nav/interactive links while adding `F2` + touch-accessible interactive pencils + synchronous unsaved-changes guard); completed `TextControls` + `text-style.ts` + `Copy` formatting/hiding/restoration & structural protection; completed `CopySection` + `section-copy.ts` + `/api/visual` compatibility/placement validation and independent scoped copy.
- PHASE 03: Confirmed `minimatch@11.0.31` (dev-only) resolves `GHSA-p9q2-3w37-w9wr` with `npm audit --json` showing 0 vulnerabilities across 338 dependencies.
- PHASE 04 & 05: Passed `npm run typecheck`, `npm run lint` (0 errors, 8 pre-existing img warnings), all 20 Node test suites (including `tests/client-revisions.cjs`), production `npm run build`, and Playwright + Edge E2E QA (21 checks, 35 responsive viewports 320px–1920px, light/dark themes, screenshot review).

## Decisions

- Chose persisted idempotent read-time migration (`applyClientRevisions`) over Codex's in-memory `clientLayout`/`withBookingContent` projection to prevent silent data loss on layout saves and prevent shared mutable content across booking forms.
- Added `body:has(.ve-modal) .ve-order-control, body:has(.ve-modal) .ve-pencil { display: none !important; }` after visual inspection caught `.ve-order-control` (`z-index: 10012`) peeking over the Edit Text modal.

## Outstanding

- Create logical commits on `sallam`, push `origin/sallam`, inspect Vercel Preview status/URL, safely verify Preview (read-only), and write `docs/CLIENT_REVISIONS_FINAL_REPORT.md`.

## Exact next action

Stage and commit grouped changes on `sallam`, push to `origin/sallam`, and verify Vercel Preview deployment.
