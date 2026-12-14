> **Current setup:** Use [`web/README.md`](web/README.md) for the integrated Next.js application, JSON/SQL Server storage, Cloudinary, SMTP, admin configuration, current tests, CI, deployment and backup guidance. The V8–V11 instructions below are retained as historical release notes; statements about PostgreSQL/Supabase or filesystem-only storage do not describe the current integrated implementation.

# Nada Advisory V8 — local functional release

Based on V7.4. No new npm dependencies. Original public design, logo and motion retained. Forms now save real records; admin supports review moderation, inboxes, editable registered text and replacement of the 19 existing art slots.

## Windows / PowerShell
From `web`:

```powershell
npm ci
Copy-Item .env.example .env.local
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
notepad .env.local
npm run dev
```

In `.env.local`, set ADMIN_PASSWORD to your own unique password (12+ characters) and ADMIN_SESSION_SECRET to the generated random value. Restart after changing env settings. Do not share or commit these values. Visit http://localhost:3000/admin to sign in. Public website: http://localhost:3000.

## Local workflow test
1. Submit a contact message and a future Montreal tour request. Verify entries in Admin > Enquiries and Tours.
2. Submit a review. Verify it is Pending and not publicly visible. Publish it in Admin > Testimonials, then refresh the tours page. Reject or draft it to hide it.
3. Add an admin-authored review, save as draft, then publish. Edit a review only with permission.
4. Save a content field and refresh its page; reset to restore the original. Replace an image in Media; refresh the public page. Restore original if needed.
5. Sign out. Verify /api/admin returns HTTP 401. Run `npm run build` after stopping the dev server.

## Email
Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD (or APP_PASSWORD, used for a Gmail app password), NOTIFY_FROM (an address the mailbox may send as; for Gmail it must equal SMTP_USER) and NOTIFY_TO (Nada's confirmed recipient). Without them, submissions are still saved and admin shows Not configured. Retry email from an inbox after configuring. Delivery is not a booking confirmation. Actual email delivery has not been tested.

## Image files and hosting
Uploaded and replaced photos are sent to Cloudinary. The database stores only the returned link (`MediaFile.Url`), with the file name, content type and size. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` in `web/.env` and in the host environment (Vercel: Settings > Environment Variables). `CLOUDINARY_FOLDER` sets the folder inside the account (default `nada-advisory`). No image bytes touch the server, so the app runs on Vercel without a disk. The public pages link straight to `res.cloudinary.com`.

Images uploaded before this change still live under `MEDIA_ROOT/media` (default `web/.media`) and are served by `/api/visual-media`. They work only where that folder exists. To keep them, upload them to Cloudinary and update the rows to the new links. `npm run db:gc` checks CDN links with a HEAD request and keeps size/hash checks for the old disk files.

## Storage and launch constraints
Uses a server-side JSON file and local image storage, default `.nada-data` inside web. Use a single Node process with durable writable storage and regular backups. This is not suitable for ephemeral/serverless or multi-instance hosting. Migrate to PostgreSQL/Supabase, managed auth and object storage before scalable production deployment. Public forms have basic in-process rate limiting and a honeypot; production anti-abuse and security review are still required. The admin login uses a configured password and signed HTTP-only cookie. Production uses secure cookies and requires HTTPS. No default password or credentials are included.

CMS supports registered text and service descriptions, existing image slot replacement/reset; arbitrary new galleries, removing individual image slots, article publishing, full page-builder, video testimonials, scheduling availability, settings editing, and final legal/privacy copy are not implemented. Domain connection and real provider setup require client authorization. Do not launch as-is without production build, browser testing, privacy and security review, and backup configuration.

Validation: TypeScript passed against locally available dependencies. Production build could not be completed with the available Windows-specific Next/SWC dependencies in this Linux environment. Browser/end-to-end flows and real email not verified.

## V9 — Visual website editor

1. Configure `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` in `.env.local` as above. Run `npm ci` and `npm run dev` from `web`.
2. Open `/admin` and sign in. A successful sign-in redirects to the actual homepage in edit mode. Navigate normally to the other five pages.
3. Use the pencil beside a text or artwork to edit its content, upload a JPEG/PNG/WebP (up to 5 MB), or restore the original image. The site-wide approved brand logo is fixed. Reviews and operational records are still managed in Dashboard.
4. Each section has an eye toggle, drag handle, keyboard-friendly up/down buttons, and remove button. Hidden sections stay visible (dimmed) while editing so they can be restored; they are not rendered in visitor/preview mode.
5. Use **Add section** at the end of any page to select one of the existing 27 section templates by name. New instances have independent content and image overrides. Layout changes publish immediately; text/image changes publish when saved. Preview website hides all editor controls. Dashboard opens the original operations dashboard. Sign out returns to the public site.
6. Data persists in `.nada-data/store.json` (or `NADA_DATA_DIR`); photos live on Cloudinary and only their links are stored. Back up the store and the Cloudinary account.

### Validation and known limitations

TypeScript static checking was run against the available project dependencies. No real browser end-to-end test or production build has been completed in this environment. Template selection is a named list, not a gallery of rendered thumbnails. Repeated anchor-bearing sections can reuse original HTML anchors; navigation targets need browser QA when such sections are duplicated or hidden. Dynamic status messages, legal/consent wording, artwork metadata, and review bodies are not ordinary inline copy fields. The existing dashboard remains available; its legacy copy/media tools set base values, while visual per-instance overrides take precedence. Saving is immediate rather than a separate draft/publish workflow. Do not deploy local JSON storage to an ephemeral/serverless filesystem.

## V10 owner-friendly editor
- Sign in at `/admin`; the public website opens in edit mode. Use the pencil beside editable text or images, including background images. Image editing displays the current photo before replacement.
- The Add section library now contains 27 illustrated layout previews made from the existing artwork. These are representative thumbnails rather than browser screenshots.
- Open Reviews from the editing toolbar or `/admin/reviews`. Awaiting approval, Approved, Rejected and Draft are separate filters. Approve & publish sets Published; Reject / hide sets Rejected. The public API exposes only Published reviews, without email addresses. Both the homepage review section and the private tours page read that API.
- Existing local storage and admin authentication remain unchanged. TypeScript was checked; browser interaction, visual alignment of every pencil, and production build have not been verified. Production database and email configuration are still required.

## V11 — simplified owner workspace
- Edit mode shows pencils by default; click registered text or image directly, or use its pencil. Preview hides editing tools.
- Restore to default restores the current page's initial section order, visibility, registered text and images. It removes added sections/photos and bypasses older shared base overrides for that page. Shared header/footer, reviews, messages and bookings remain unchanged. Confirm before using; there is no undo, so back up `.nada-data` first.
- Add a photo appears on the curated gallery, art wall, artwork walk and art collection. Choose JPEG/PNG/WebP up to 5 MB, preview, and add. Up to 40 extra photos per section instance. Added photos can be removed and replaced; the original composed slots can be replaced but not individually deleted. Additional art-wall images appear in a supplementary grid to preserve the original composition. A photo removed from the site is deleted from Cloudinary when nothing else uses it.
- The dashboard has Overview, Messages, Tour requests and Reviews. Reviews opens a dedicated inbox: To approve, On website, Hidden, All. Approval publishes, rejection hides, and the owner may add or edit and publish a review. Public endpoints still return only Published reviews.
- All changes publish immediately. No new dependencies. TypeScript validated; real browser QA, end-to-end flow testing, production build, production persistence and email setup remain outstanding.

## Final handover
See FINAL_QA.md for current setup and test results. Historical version notes above are retained for reference.
