> **Historical report:** This document records a prior frontend-refactor branch and its then-current verification. Its branch, commit, file inventory and QA status are not the current integrated `sallam` state. The current source map and validation guidance are in [`web/README.md`](../web/README.md); this report is retained for project history.

# Nada Advisory frontend refactor — final report

Baseline tag: `baseline` (commit `a719cc1`)
Branch: `refactoring` — 12 commits — **not pushed**

Constraint for every step: **zero visual change, zero behaviour change**, backend untouched,
one commit per step, and a gate of build → tsc → tests → built-CSS hash → HTML diff →
screenshot diff → behaviour harness.

---

## 1. Final layout (`web/src`)

```
src/
  app/                              App Router
    layout.tsx  page.tsx  error.tsx
    globals.css                     @import "tailwindcss" + 14 partials
    styles/                         base, motion-direction, gallery-v4,
                                    gallery-refinements, lightbox, salon-gallery,
                                    exhibition-rooms, owner-workspace, testimonials,
                                    reviews-light, reviews-editorial, client-experience,
                                    final-qa, reviews-final          (14 files)
    about/ services/ art-perspectives/ private-gallery-tours/ contact/   page.tsx each
    admin/ (layout, page, reviews/page)
    api/ (admin, art/[id], content, submissions, visual, visual-media/[name])  route.ts
    robots.ts  sitemap.ts
  config/
    env.public.ts                   SITE_URL (single source, same fallback)
  features/
    home/sections/                  entrance, curated-gallery, about-glass, art-wall,
                                    service-rooms, artwork-walk, tour-invitation,
                                    reviews-contact                            (8)
    about/sections/                 hero, philosophy, story, immersive-art, closing (5)
    services/sections/              hero, navigation, details, closing           (4)
    art-perspectives/sections/      hero, areas-of-interest, collection, closing (4)
    private-gallery-tours/sections/ hero, story, booking-form, testimonials,
                                    closing                                    (5)
    contact/sections/               contact-form                               (1)
    gallery/components/             gallery-v4, gallery-photos, perspective-gallery
    reviews/components/             testimonials
    requests/components/            request-form
    editor/                         use-modal-focus.ts
      components/                   page-blocks, section-toolbar, visual-toolbar,
                                    image-picker, icons
  lib/
    section-catalog.tsx             the 27-entry registry (order/labels/types frozen)
  services/
    api/client.ts                   errorOf, isRecord
    submissions.ts  visual.ts  admin.ts
  shared/
    components/                     copy, editable-image, editorial, footer, header,
                                    mobile-menu, motion-director
    constants/                      navigation, routes, sections, services
    context/                        content-provider, visual
    types/                          api, visual
    utils/                          artwork
```

Backend stays where it was: `web/lib/store*`, `web/lib/db/`, `web/lib/media.*`,
`web/lib/email-template.ts`, `web/scripts/`, plus `web/lib/section-types.json`.

---

## 2. Commits (`baseline..refactoring`)

| # | Hash | Commit | Files | +/− |
|---|---|---|---|---|
| 1 | `6d73b38` | Add lint and format tooling without touching application code | 5 | +1615 / −57 |
| 2 | `f18cef7` | Move the frontend into `src/` without changing behaviour | 34 | +12 / −12 |
| 3 | `ac68065` | Split `src/components` into shared components, context and constants | 22 | +81 / −47 |
| 4 | `1ced4bc` | Move the UI's fetch calls behind typed services | 13 | +362 / −12 |
| 5 | `ed47fb2` | Move the eight home sections into `features/home` | 9 | +67 / −13 |
| 6 | `a755427` | Move the remaining 19 sections into per-feature modules | 20 | +138 / −29 |
| 7 | `c85c555` | Move the gallery, reviews and request components into their features | 14 | +11 / −11 |
| 8 | `b3c9bd2` | Split the visual editor into editor feature modules | 15 | +204 / −67 |
| 9 | `087ce35` | Split `globals.css` into ordered partials without changing a byte | 15 | +435 / −421 |
| 10 | `558d2dc` | Delete the dead site components and their unused bindings | 6 | +4 / −14 |
| 11 | `52e8f45` | Single source for the public site URL and section type ids | 9 | +76 / −15 |
| 12 | `7c83831` | Add an app-level error boundary using existing styles | 1 | +14 / 0 |

Totals: **110 files changed, 2982 insertions, 661 deletions**
(75 added, 8 deleted, 27 modified/renamed).

What each step proved, in one line: 1 tooling only; 2 HTML identical after the move;
3 Header/Footer character-identical (528 / 737 chars); 4 eight fetch sites reproduced
with their own fallback strings, behaviour harness byte-identical; 5–6 every section
JSX character-identical to its previous catalog entry; 7 five files 100 % renames;
8 listener accounting 7 add / 7 remove, 6 `useEffect`, one portal, unchanged;
9 concatenated CSS byte-identical and built hash unchanged; 10 nothing referenced the
deleted symbols; 11 robots.txt byte-identical, sitemap identical except `lastmod`;
12 boundary observed rendering in a browser.

---

## 3. Manual verification checklist

Run `npm run dev` in `web/` and work through these. "Expected" is the baseline
behaviour, so any deviation is a regression.

### Public routes (6)
- [ ] `/` — entrance, curated gallery, about glass, art wall, service rooms, artwork walk, tour invitation, reviews + contact all render in that order.
- [ ] `/about` — five sections; immersive art block present.
- [ ] `/services` — hero, service navigation, details, closing.
- [ ] `/art-perspectives` — hero, areas of interest, collection, closing.
- [ ] `/private-gallery-tours` — hero, story, booking form, testimonials, closing.
- [ ] `/contact` — single contact block, form visible.
- [ ] Desktop 1440 / tablet 820 / mobile 390 breakpoints look as before; nav collapses to the mobile menu at 700.

### Forms
- [ ] Tour form: valid submit → `✓ Thank you. Your message has been received, and we will be in touch soon.`
- [ ] Tour form: server error with `error` → that message is shown prefixed `!`.
- [ ] Contact form: server error without `error` → `! We could not send your request. Please try again.`
- [ ] Client-side failure (offline) → `Something went wrong. Please try again in a moment.` unless the thrown error has its own message.

### Reviews and galleries
- [ ] Public reviews carousel: next/previous arrows, counter `01 / 0N`, long copy scrolls inside a fixed-height card.
- [ ] Gallery dialogs (home gallery, gallery page) open, close, keyboard-dismiss.
- [ ] Art-perspectives viewer: click an artwork, lightbox opens, Escape/close works, no stray focus left behind.

### Navigation
- [ ] Mobile menu opens, staggers links, transforms the mark, closes; `aria-expanded` toggles.

### Admin (needs `ADMIN_PASSWORD`)
- [ ] `/admin` signed out → password form; wrong password → error; correct → redirect to `/`.
- [ ] Inbox loads entries; `/admin/reviews` lists review rows with four filters.
- [ ] Moderation: publishing a review shows `Review published on your website.`; the public carousel picks it up.
- [ ] Logout returns to `/`; reloading `/admin` shows the form again.

### Visual editor
- [ ] `?edit=1` (signed in) enters edit mode and strips the query.
- [ ] Text: pencil → modal → change words → Save text → copy updates and persists after reload; Escape cancels.
- [ ] Image: pencil → choose JPEG/PNG/WebP under 5 MB → preview → Save photo; `Use original photo` restores.
- [ ] Reorder: drag a section by its grip onto another → order changes and persists; Move up/down buttons match.
- [ ] Hide/show: eye toggles the section (hidden sections disappear for visitors); Remove asks for confirmation.
- [ ] Focus trap: modal opens with the textarea focused; Tab and Shift+Tab stay inside; Escape closes and returns focus to the same pencil.

### Machine-readable endpoints
- [ ] `/robots.txt` — `User-Agent: *`, `Allow: /`, `Disallow: /admin`, `Disallow: /api/`, sitemap line.
- [ ] `/sitemap.xml` — six `<loc>` entries in the order home, about, services, art-perspectives, private-gallery-tours, contact.
- [ ] Error boundary — see §4 for how to trigger it.

---

## 4. Behaviour notes

### 4.1 Two accepted hardenings from Step 4 (unreachable paths)
1. **`errorOf` with a non-object error body.** The old inline code read `payload.error`
   and threw `TypeError` if a failure response had `null`/non-object JSON. The service
   now falls back to the call site's message instead. Unreachable: every endpoint
   returns a JSON object.
2. **`loadEntries` with a 200 body lacking `entries`.** Old code threw on `.entries`;
   the guard yields `[]`, matching what a failed load already produced for callers.
   Unreachable: `/api/admin` always returns `entries`.

No other semantic change was accepted anywhere.

### 4.2 Step 6b props-lifting (handler diff)
The toolbar's button behaviours moved out of `PageBlocks`' JSX into `SectionToolbar`
props. Bodies were copied, not rewritten:

Before (inline in `PageBlocks`):
```jsx
<button title={block.hidden?'Show section':'Hide section'}
        aria-label={block.hidden?'Show section':'Hide section'}
        disabled={busy}
        onClick={()=>update(blocks.map(x=>x.id===block.id?{...x,hidden:!x.hidden}:x))}>
```

After (call site keeps the same body, passes it as a prop):
```jsx
<SectionToolbar label={t.label} hidden={block.hidden} busy={busy}
  onToggle={()=>update(blocks.map(x=>x.id===block.id?{...x,hidden:!x.hidden}:x))} … />

// section-toolbar.tsx
<button title={hidden?'Show section':'Hide section'}
        aria-label={hidden?'Show section':'Hide section'}
        disabled={busy} onClick={onToggle}>
```

Same for drag start (`drag.current=block.id; …setData…`), drag end, move up/down, the
background picker (which still resolves `.ve-block` via `e.currentTarget.closest`, so it
works from inside the child component) and remove. Rendered HTML is identical, which the
7/7 HTML gate confirms.

### 4.3 `'use client'` count: 11 → 15
Baseline: 11 files. After Step 3: 13 (`copy.tsx`, `editable-image.tsx`,
`content-provider.tsx` gained directives when they were extracted as client components).
Step 6b: 14 — `visual-editor.tsx` became `page-blocks.tsx` + `visual-toolbar.tsx`, both
needing their own directive because pages and `layout.tsx` import them from server
components; `section-toolbar`, `image-picker`, `icons` and `use-modal-focus.ts` are
imported only by client modules and deliberately have none. Step 9b: 15 — `error.tsx`,
which Next requires to be a client boundary.

### 4.4 Tests: 18 → 19
`tests/api-smoke.cjs` gained *Section type constants match lib/section-types.json*
(deep-equal of the TS tuple against the stored JSON). The eight pre-existing checks were
untouched. `tests/behavior.mjs` (new) is not part of `npm test`; it runs against a live
build via `npm run test:behavior` and compares two builds.

### 4.5 Font-subset pixel noise
`next/font` regenerates woff2 subsets on every build, so 12 of 18 font files differed
byte-wise between the baseline and the refactored build even with identical CSS and HTML.
Those different glyph outlines shift antialiased edges by a pixel or two, which is why the
screenshot gate uses a **2,500 px glyph-edge floor** instead of zero. The capture itself is
deterministic: a same-build control run produced 29/29 byte-identical screenshots, and the
worst observed diff across all steps was **1,773 px**, always at the same text edges.

---

## 5. Risks, assumptions, follow-ups

### Risks / assumptions
- **Rename history.** The `content.tsx` and `site.tsx` splits are recorded by git as
  delete + create, so `git log --follow` does not trace them. Everything else (`src/`
  move, Step 6a, section moves) is a proper rename.
- **Gate coverage.** HTML/screenshot gates sample signed-out pages only. Admin, edit mode
  and modals are covered by the behaviour harness with mutation endpoints mocked, so no
  rows were written during verification (login/logout in the harness are real).
- **Pixel floor is machine-local.** Baselines were captured on this machine at DPR 1 with
  reduced motion; a different host or font stack may need a fresh baseline.
- **Two sources for section types.** The tuple in `src/shared/constants/sections.ts` and
  `lib/section-types.json` must agree; the new test enforces it, but they are still
  duplicated by design.
- **`SITE_URL` is build-time.** `NEXT_PUBLIC_*` is inlined, so changing the domain needs
  a rebuild — unchanged from before.
- **CSS is frozen.** No dead CSS was removed, so unused selectors remain in the bundle.

### Follow-ups (also in `%TEMP%/nada-baseline/follow-ups.md` outside the repo)
1. 2 px horizontal overflow on mobile — present in the baseline, not introduced here.
2. Retry `eslint-config-next` (its `@typescript-eslint/types@8.75.0` resolution 404s; the
   project currently uses a flat config with `@next/eslint-plugin-next` + parser only).
3. `/api/content` is unused by the frontend — decide whether to keep it as a backend API.
4. 86 dead-CSS candidates — see the read-only audit (295 class selectors: 120 rendered,
   89 runtime-only, 86 candidates) at `%TEMP%/nada-baseline/dead-css-audit.md`.
5. Format the long single-line section files with Prettier once a pixel-level Playwright
   baseline exists (`src/features/*/sections/*.tsx`, `src/lib/section-catalog.tsx`).
6. Add `global-error.tsx` and `not-found.tsx` — the new `error.tsx` covers below-root
   segment errors only, not 404s or root-layout failures.

---

## 6. Final state

```
branch           refactoring
commits          12 ahead of baseline
upstream         none (nothing pushed)
working tree     clean
temp files       none tracked (no .tmp-*, no probe route, no screenshots)
```

Verification of the untouched backend:

```
git diff --quiet baseline..HEAD -- web/lib/store*.ts web/lib/db web/lib/media.* \
  web/lib/email-template.ts web/lib/section-types.json   → unchanged
git diff --name-status baseline..HEAD -- web/lib         → D web/lib/section-catalog.tsx
```

The single backend-directory change is `lib/section-catalog.tsx` moving to
`src/lib/section-catalog.tsx` in Step 2, which was the documented frontend move.
`web/scripts/` is untouched; `web/tests/api-smoke.cjs` changed by 7 lines (require paths
after the `src/` move, plus the drift test).

---

## 7. How this was verified

```bash
cd web
npm run build && npx tsc --noEmit && npm test
# built CSS hash vs baseline
find .next/static -name '*.css' -exec sha256sum {} \;
# HTML + screenshots vs baseline captures
node .tmp-gateN.mjs          # normalised HTML on 7 routes + pixelmatch vs baseline
# behaviour parity against two live builds
BASE_URL=http://127.0.0.1:3200 node tests/behavior.mjs > old.json
BASE_URL=http://127.0.0.1:3300 node tests/behavior.mjs > new.json && diff old.json new.json
```

The gate scripts themselves were temporary and are not committed; the commands above
describe what they did so the checks can be rebuilt if needed.