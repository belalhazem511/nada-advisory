# Client revisions implementation checklist

Audit completed against `c4bcdfd` on `sallam`. Remote `sallam` and `main` matched that baseline before work began. Initial WIP from interrupted Codex session preserved non-destructively in `artifacts/recovery/initial-wip/` and `refs/recovery/codex-wip-initial`; `stash@{0}` untouched. All four PDF pages were rendered and visually inspected locally; PDF and renders excluded from Git.

- [x] Hero: supporting text “Art advisory and procurement services”; headline “Discover, source and acquire art”. Retain brand typography, imagery, themes and animation.
- [x] Insert the shared Plan your visit section directly after the local galleries invitation on home.
- [x] Client experiences: single heading “What clients say”, no obsolete second line or textbox spacing; retain published reviews, slider, and expandable in-page “Leave a review” disclosure.
- [x] Tours page: retain booking, shared navigation/footer; hide non-booking tour sections from presentation (`applyClientRevisions` + `TOURS_DEFAULT_BLOCKS`) while retaining all stored CMS content and media records.
- [x] Editor navigation: preserve links, keyboard and mobile navigation in edit mode; resolve `OrderEditor` / pencil overlap on nav links; retain pencil + `F2` editing of labels and unsaved-change confirmation.
- [x] Text: bounded font size (`10–160 px`), weight, italic, alignment, and reset; safe text rendering; recoverable removal of content text only, protecting navigation/form/structural labels.
- [x] Copy section: copy scoped text, formatting, ordering, images, galleries, and relevant legacy overrides into a new independent instance on a compatible page with placement selection; reject structural/incompatible copies cleanly.
- [x] Tests: authenticated/unauthorized writes, persistence, isolated forms, duplicate submission protection, responsive/theme/browser checks, lint, typecheck, all 20 Node test suites, and production build.
- [x] Security: confirmed minimatch advisory `GHSA-p9q2-3w37-w9wr` (dev-only transitive dependency via ESLint); `package-lock.json` updated to `minimatch@11.0.31`, `npm audit --json` reports `0` vulnerabilities.
- [x] Review diff, descriptive commits, push `origin/sallam`, verify existing Vercel preview, complete final handover report. No `main` merge or production release. (Re-verified after the unexpected shutdown; see `CLIENT_REVISIONS_FINAL_REPORT.md` §21.)

Architecture: Next.js App Router in `web/src/app`; shared section catalog and `PageBlocks`; `ContentProvider` and `Copy` provide scoped overrides. `lib/client-revisions.ts` runs a one-time idempotent migration (`global/site:client-revisions-v1`) patterned on `mergePerspectives`, preserving all stored CMS records and creating an independent copy of customized tours booking records for the homepage booking block.
