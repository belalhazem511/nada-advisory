# Nada Advisory — Owner Visual Editor

## Owner workflow

Verified against the current UI (/admin, the floating toolbar in isual-toolbar.tsx):

1. **The owner signs in.** Open /admin and sign in with the owner password.
2. **Login redirects to the website in visitor preview mode.** Successful sign-in redirects to /. The toolbar shows **Visitor preview** (editing controls hidden).
3. **The owner selects Edit website.** Select **Edit website** in the toolbar (or use an **Edit website** / **Open website editor** link from the workspace, or open /?edit=1).
4. **The Visual Editor opens.** The toolbar switches to **Editing your website** and shows **Preview**, **Move items**, **Restore to default**, **Reviews**, **Dashboard**, and **Sign out**. Edit pencils and section/gallery/order controls become available.
5. **The owner edits and saves website content.** Edit text, photos, gallery items, section layout/visibility, or order. Each change is saved through the authenticated /api/visual endpoint.
6. **The owner can return to visitor preview.** Select **Preview** to return to **Visitor preview** without removing saved changes. Use **Sign out** when finished.
- **Text:** hover a content label, title, paragraph, link label or form label to reveal the pencil; click to edit. On touch, tap the text. Edit the menu titles in the same way. The navigation URLs are unchanged.
- **Navigation:** hover a menu entry for its grip; drag to another entry. The header, mobile menu and footer share the saved order. Home remains the `/` route regardless of its displayed position.
- **Content layout:** use the hover grip on a text block to reorder sibling blocks inside the same content group, or on a supported split-layout column to exchange columns. Whole sections use their existing drag, up/down, hide, remove and background controls. The editor intentionally does not support absolute-positioning individual words or dragging across unrelated containers.
- **Photos:** hover an existing image for the pencil and replace it or reset to original. The two theme logos are editable independently. Gallery grips reorder artworks, keeping replacements attached to their original IDs.
- **Add photos:** the plus button is enabled in the curated gallery, artwork wall, artwork walk and art collection. Single-image sections support replacement, not arbitrary additions. Still JPEG/PNG/WebP images are limited to 5 MiB, 10,000 pixels per edge, and 40 megapixels; animated images are not accepted. A busy server may ask you to retry.
- **Touch and keyboard:** select **Move items**, tap the item and choose Move earlier / Move later. Section controls also support the existing up/down buttons. The pencil appears on keyboard focus; Enter opens the text editor.
- **Saving:** all edits use the existing authenticated `/api/visual` endpoint. New order entries use the existing `VisualText` storage; no SQL schema migration is needed. Choose JSON or SQL Server through `STORE_DRIVER`. New image uploads require Cloudinary; older local image references still need their `MEDIA_ROOT` files available.
- **Reset:** Restore to default resets the current page's section layout, scoped text/images and orders, not global navigation or review/booking data. Global navigation can be moved back manually.

## Validation and release status

**Release Decision: `CONDITIONAL GO — READY FOR STAGING`**

- **Reported external-agent verification (FreeBuff closeout, not independently re-executed in closeout):** On Windows with Node.js `v24.15.0`, synthetic credentials, isolated JSON storage, and Cloudinary/SMTP/SQL disabled, FreeBuff reported an isolated production build (`PASS`, retaining the existing dynamic `MEDIA_ROOT` tracing warning at `lib/media.mjs:28`), `23/23` HTTP checks passing, `15/15` Microsoft Edge + Playwright browser checks passing over HTTPS localhost with matching `NEXT_PUBLIC_SITE_URL` at build and runtime and identical browser origin (no weakening of origin security; `0` page errors, `0` CSP violations, `3` expected HTTP `401`/`400` network messages), `npm test` `PASS` (including Batch 6 `28/28` and Maintenance `6/6`), TypeScript `PASS`, ESLint `0` errors and `8` existing warnings, Prettier `PASS` on allowed source files (five manually formatted files remain intentionally excluded per project formatting policy), and `git diff --check` clean.
- **Remaining browser coverage (NOT TESTED):** Full desktop visual review, full 768px visual review, actual browser image upload, gallery add/remove through browser, and mouse drag-and-drop ordering.
- **Remaining external requirements before public production launch:** Real SQL Server migration and concurrency, multi-instance session revocation, live Cloudinary upload/delivery/deletion, live SMTP delivery, Linux Node.js 22 and Sharp compatibility, hosting limits and trusted proxy configuration, distributed/edge rate limiting, production backup and restore, and the remaining browser coverage above.

For local setup, storage and integration configuration, architecture, and QA provenance, see [the web application README](README.md) and [`../FINAL_QA.md`](../FINAL_QA.md).
