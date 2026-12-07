# Nada Advisory — Owner Visual Editor

Sign in at `/admin`, open the website, and select **Edit website**. The existing admin session gates the editor and every write. Preview exits editing without removing saved changes.

- **Text:** hover a content label, title, paragraph, link label or form label to reveal the pencil; click to edit. On touch, tap the text. Edit the menu titles in the same way. The navigation URLs are unchanged.
- **Navigation:** hover a menu entry for its grip; drag to another entry. The header, mobile menu and footer share the saved order. Home remains the `/` route regardless of its displayed position.
- **Content layout:** use the hover grip on a text block to reorder sibling blocks inside the same content group, or on a supported split-layout column to exchange columns. Whole sections use their existing drag, up/down, hide, remove and background controls. The editor intentionally does not support absolute-positioning individual words or dragging across unrelated containers.
- **Photos:** hover an existing image for the pencil and replace it or reset to original. The two theme logos are editable independently. Gallery grips reorder artworks, keeping replacements attached to their original IDs.
- **Add photos:** the plus button is enabled in the curated gallery, artwork wall, artwork walk and art collection. Single-image sections support replacement, not arbitrary additions. JPEG/PNG/WebP, up to 5 MB per image and 40 added images per gallery.
- **Touch and keyboard:** select **Move items**, tap the item and choose Move earlier / Move later. Section controls also support the existing up/down buttons. The pencil appears on keyboard focus; Enter opens the text editor.
- **Saving:** all edits use the existing authenticated `/api/visual` endpoint. New order entries use the existing `VisualText` storage; no SQL schema migration is needed. Persistent SQL storage and persistent media filesystem configuration are still required for hosting; ephemeral deployment filesystems alone cannot guarantee image retention.
- **Reset:** Restore to default resets the current page's section layout, scoped text/images and orders, not global navigation or review/booking data. Global navigation can be moved back manually.

## Validation
TypeScript transpile syntax checks, PostCSS parse checks, order helper unit assertions, and isolated API route tests using the JSON driver (with Next response/cookies and external dependencies mocked). A real Next.js build, SQL Server integration, and browser end-to-end editor validation are still required before production deployment.
