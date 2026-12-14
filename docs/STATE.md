> **Current integrated state:** The running source is `web/`, on the `sallam` branch. It has public App Router pages, the feature-based editor and admin workspace, JSON and SQL Server storage drivers, Cloudinary media uploads with legacy local media support, optional SMTP notifications, SEO metadata, API request guards, and regression suites. Batches 1–6 are present locally. Batch 6 corrected image-removal/empty-layout persistence, post-commit upload retention, stale-session authorization, retry idempotency, pool-abort handling, local example origin, and maintenance-script directory/classification/reporting defects; both Batch 6 suites are now part of `npm test` (28/28 and 6/6). Typecheck, lint, the full test chain, an isolated production build, and a focused Microsoft Edge browser login/write/logout flow pass; lint reports eight existing image-element warnings. Real SQL Server concurrency, production provider configuration, production deployment, and full browser/responsive QA remain separate verification requirements. See [`web/README.md`](../web/README.md) and [`../FINAL_QA.md`](../FINAL_QA.md). The version-by-version notes below are historical snapshots and may describe earlier implementations.

# Historical implementation notes — earlier snapshots

The original archive contained a temporary client-side homepage that injected CSS and displayed alert-based navigation, unused placeholder sections, and a legacy Tailwind config. This snapshot replaces that UI rather than preserving it. Original project ZIP remains unchanged.

## Implemented
- Six public routes: /, /about, /services, /art-perspectives, /private-gallery-tours, /contact.
- Responsive editorial layout, shared header/footer, artwork carousel with real image switching, hover/entry/scroll motion and reduced-motion fallback.
- 19 supplied photographs converted to optimized WebP; originals retained in assets/.
- Three form previews (enquiry, tour, review), with no fake success and no data transmission.
- Tailwind v4 PostCSS configuration, remote font stylesheet moved outside CSS import chain, legacy demo files removed.

## Not implemented
- Admin dashboard, authentication, CMS, Supabase schema/RLS, media uploads, live forms, email notifications, testimonial moderation and deployment.
- Production privacy/legal content, final image credits/rights and contact details need confirmation.

## Validation
- TypeScript: pass using original bundled node_modules.
- Build: blocked by missing Linux SWC binary; registry DNS unavailable. Must verify locally on Windows.
- Visual browser QA: not performed.

## Next
Run npm ci and npm run build on Windows. Inspect all public pages at desktop/tablet/mobile sizes. Then implement the backend/CMS and connect form flows according to NADA_ADVISORY_REQUIREMENTS.md. Review brand and photo choices with client.

## Motion redesign
Rebuilt homepage with kinetic heading, seven-image perspective carousel (keyboard, touch and buttons), sticky services, horizontal artwork gallery, image parallax and scroll-triggered reveals. Existing public routes and frontend-only forms retained. TypeScript checked against original dependencies; browser and production build not verified. Admin/backend remain pending.

## Motion V3
Reworked homepage gallery with artwork-derived ambient blur, layered 3D cards, pointer swipe, keyboard controls, glass overlays, immersive feature and contrasting editorial gallery. No new dependencies. Public forms remain unconnected; production build and browser QA not verified.

## V4 — Digital gallery entrance
Rebuilt homepage with cinematic opening, framed perspective carousel, native modal, interactive service rooms and glass photo sections. Existing internal routes and forms retained. No new dependencies. Browser QA and production build pending; backend/admin remain pending.

## V6
Based directly on V4. Original gallery component and motion director retained. Refined entrance, gallery lighting, framed artwork and editorial interlude. No scroll pinning or new dependencies. TypeScript checked using available local dependencies; production build and browser motion not yet verified.

## V6.5
Added a right-to-left scroll-linked gallery entrance with progressive image offsets, preserving V6.4 native swipe, arrows and viewer. No scroll pinning or added dependencies. Reduced-motion preference and immediate reveal on interaction supported. Browser/build verification pending.

## V7 internal pages
Redesigned About, Services, Art & Perspectives, Tours, and Contact with scoped editorial CSS and a separate artwork viewer. Homepage unchanged. Forms remain preview-only; backend and admin are not implemented.

## V8 local functional release
Based on V7.4. Added persistent JSON storage, public submission API, password/signed-cookie admin, moderation, inbox status/retry, registered copy editing and existing media replacement. Email adapter requires configuration. See SETUP.md for testing and limitations. PostgreSQL/Supabase migration, arbitrary gallery editing, production security/hosting and actual email delivery remain pending.

## V9 — Visual Editor
- Authenticated edit mode on all six normal public routes; login redirects to home.
- Existing 27 top-level section templates catalogued, independent instance IDs, persistent visibility/order/add/remove, inline pencil controls for editable copy and artwork, public preview and sign-out.
- Server-side authenticated, same-origin write endpoint; public page data excludes admin entries/password/session secrets. Existing V8 operational dashboard retained.
- Local filesystem storage retained; see SETUP.md for test checklist and limitations. Browser and production verification pending.

## V11
Simplified owner editor and operational dashboard; page-level restore and additive gallery images. TypeScript static check passed; browser and production QA pending.

## Final cleanup
See ../FINAL_QA.md for the latest validation results and launch blockers.

## Theme refinement
- Centered desktop navigation with a single responsive theme control.
- Supplied monochrome logos prepared as transparent PNGs; dark footer uses the light lettering variant.
- Maroon #2E0000 accents on light surfaces, pale burgundy on dark text accents for contrast.
- Active editorial review deck, forms, gallery and interior pages themed without recoloring artworks.
- Static TS/TSX syntax and CSS parsing passed; full dependency-based build/browser checks not run in this environment.
