# Nada Advisory — final cleanup and QA handover

Source: the supplied nada2.zip, not an earlier release. Public design and saved website content were retained.

## Verified
- TypeScript: `tsc --noEmit --incremental false` passed after deleting the old Next cache and unused legacy carousel component.
- Automated API route smoke tests: 17 passed. Tests use an isolated temporary data directory and a mocked Next cookie context, with real route handlers and NextResponse; not browser end-to-end tests. Run `npm test` from web.
- Covered anonymous access, cross-origin login rejection, wrong password, login/session, invalid form, contact/tour submissions, review approval/rejection/name privacy, visual text persistence, gallery upload/retrieval/deletion, original photo removal/page restore, artwork URL validation, and tampered session rejection.
- All 52 retained public and persisted image files decoded successfully; no missing referenced uploaded media.
- All eight existing submission records and saved content/layout data preserved unchanged. Seven unreferenced upload files removed (the original ZIP retains a backup).

## Cleanup
Excluded node_modules, .next, TypeScript build cache and .env.local. Removed unused components/carousel.tsx. Kept original artwork sources, public art/brand/template assets, requirements, architecture notes and package-lock.json. No dependency versions or approved UI were changed. Actual credentials are not distributed in this archive; preserve your existing .env.local privately or create new credentials from .env.example.

## Run on Windows (PowerShell)
Extract to a new folder and enter web. Use Node.js 22 or a compatible supported release.

```powershell
npm ci
npm run typecheck
npm test
npm run build
npm run start
```

Before starting, copy your existing private `.env.local` into web, or copy `.env.example` to `.env.local` and configure ADMIN_PASSWORD (12+ characters), ADMIN_SESSION_SECRET (32+ characters), and email settings if needed. For local editing use `npm run dev` instead of `npm run start`. Open http://localhost:3000 and http://localhost:3000/admin. Test production authentication under HTTPS; secure cookies are enabled in production.

## Outstanding launch checks
Production build attempted but blocked: supplied dependencies contain Windows-native SWC; Linux-native SWC download failed with DNS EAI_AGAIN for registry.npmjs.org. No live browser, responsive visual, actual HTTP end-to-end, or live email delivery test completed. No dependency vulnerability audit completed. Run the build and inspect all six public pages at phone/tablet/desktop sizes, admin login/preview/edit, template insertion, section reorder/hide/restore, image operations, review moderation, and booking/contact forms on the target machine. Use a separate test data directory for destructive checks. Review the retained eight submission records before publishing; they may contain test data, and have not been silently deleted. Local JSON storage needs a single Node process, durable disk, backups, HTTPS, and appropriate production security/privacy review. Email provider setup, production persistence/hosting and domain configuration are not verified. This is a cleaned local handover, not a certified production release.

Earlier SETUP.md and docs/STATE.md contain historical version notes; this report takes precedence for final QA status.
