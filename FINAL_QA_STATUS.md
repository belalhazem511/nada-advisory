# Nada Advisory — Final QA Fixes

## Applied
- Mobile navigation now returns focus to its trigger before the panel becomes `aria-hidden`/`inert`, including Escape, link selection, and outside-click close paths.
- Tablet navigation switches to the compact menu through 1100px, covering 1000×740 layouts.
- The home “Art is a thoughtful process” heading now has explicit word spacing and responsive glass-panel sizing.
- Footer styling is consistently dark with light text and an inverted logo treatment.
- Home contact invitation is centered with a clearer primary action.
- Review cards use a stable-height frame; long review text scrolls inside the card instead of changing the card/window height.
- Floating edit pencils are hidden on coarse-pointer devices so they do not sit over artwork; direct editing remains available.

## Validation
- CSS brace-balance check: passed.
- Source structure / JSX delimiter sanity checks: passed.
- Node syntax checks for the repository's `.cjs` and `.mjs` test / maintenance scripts: passed.
- `npm ci` could not complete in this environment (dependency installation timed out twice).
- Because dependencies were unavailable, `npm run typecheck`, `npm test`, and `npm run build` could not be completed. They must be run after installing dependencies in the target environment.
