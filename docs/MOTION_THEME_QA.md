> **Historical verification note:** This report describes an isolated CSS/markup fixture, not a browser QA run of the integrated Next.js application. It should not be treated as current website or production validation.

# Motion and accent refinement

Base: nada-advisory-theme-refined.zip. No database, API, authentication, assets or dependency changes.

- Desktop menu: single animated underline, stable geometry, keyboard focus styling. Mobile menu: restrained wine hover fill.
- Shared reveal: initially visible content stays visible, offscreen reveals run once, focus reveals hidden items, reduced motion is respected. Removed duplicate scroll-timeline animation and disabled scroll-driven parallax shifts to prevent image jumps.
- Home advisory cards: fixed overall desktop height, controlled width/height expansion, preload all three images, staged content opacity and height, no display-mode switch during transition.
- Accent: original #2E0000 retained as brand base; richer #550A19 for visible interactive accents and #EDB2BF on dark surfaces.

Validation: TypeScript/TSX syntax and PostCSS parser checks (87 TS/TSX, 17 CSS). Chromium isolated CSS/markup fixture passed centered desktop menu, single underline hover, mobile menu visibility, advisory card content fit and stable section height at 1440x900, 1024x740 and 390x844, and dark accent token. This was not a running Next.js application test; full typecheck, production build and end-to-end visual testing remain necessary in the installed project.
