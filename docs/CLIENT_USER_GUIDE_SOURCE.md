# Nada Advisory — Owner Website & Content Management User Guide (Source Document)

> **Purpose:** Verified plain-English reference material for the future client-facing PDF manual. Every control, workflow, and limitation documented below was verified directly against the current Nada Advisory website and Admin Workspace.  
> **Supporting Screenshots:** `artifacts/phase-08/client-guide/01-login.png` through `20-undo-restore.png`

---

## 1. Signing In to Your Workspace

1. Open your website's administration address: `/admin` (for example, `https://nadaadvisory.com/admin`).
2. Enter your owner password and click **Sign in**.
   - **Screenshot:** `artifacts/phase-08/client-guide/01-login.png`
3. After signing in, you arrive at your **Dashboard** (**Your website at a glance**), where you can see:
   - **New messages** (contact form enquiries)
   - **Tour requests** (private gallery tour bookings)
   - **Reviews to approve** (pending client testimonials)
   - **Edit website ↗** / **Open website editor ↗** buttons to open the Visual Editor.
   - **Screenshot:** `artifacts/phase-08/client-guide/02-dashboard.png`

> **Session & Security Note:** Your login session stays active for up to **8 hours** across page refreshes. Always click **Sign out** when finished on a shared computer. Signing out immediately ends your session across all open tabs.

---

## 2. Entering & Navigating Edit Mode

### Entering Edit Mode
- From the Dashboard, click **Edit website ↗** (or **Open website editor ↗**).
- If you are already browsing the live website while signed in, look at the floating bar at the bottom of the screen. When it reads **Visitor preview**, click **Edit website** to turn on editing controls.
  - **Screenshot:** `artifacts/phase-08/client-guide/03-enter-edit-mode.png`

### Navigating Between Pages in Edit Mode
- While the bottom toolbar reads **Editing your website**, click any link in the top header bar, footer, or mobile menu (**Home**, **Services**, **Private Gallery Tours**, **About**, **Contact**), or use your browser's **Back** / **Forward** buttons.
- **Edit Mode stays active automatically** as you move from page to page, so you do not need to re-enable it on each page.
  - **Screenshot:** `artifacts/phase-08/client-guide/04-page-navigation.png`
- **Unsaved Draft Protection:** If you have started changing text or selected a new photo inside an open modal and try to close the window, press `Escape`, switch pages, or click **Preview**, the website asks you to confirm before discarding unsaved edits.

---

## 3. Editing Text & Formatting

### Changing Wording
1. In Edit Mode, click directly on any editable headline, paragraph, or label (or hover/focus an item and click its pencil icon; on buttons or navigation links, use the pencil icon beside the link or press `F2` when focused).
2. Edit the wording in the **Edit text** box and click **Save text**.
   - **Screenshot:** `artifacts/phase-08/client-guide/05-edit-text.png`
3. Changes save **immediately when you click Save text** and update on the live website right away.

### Adjusting Font Size, Style & Alignment
Inside the **Edit text** window, you can customize:
- **Font size (10–160 px):** Enter a number between `10` and `160`, or leave the box blank to keep the brand default size. (Sizes scale smoothly on narrow mobile screens.)
- **Style:** Toggle **Bold** and/or **Italic**.
- **Alignment:** Choose **Left**, **Center**, or **Right** (click an active alignment again to return to default).
- **Reset formatting:** Clears custom font size, bold, italic, and alignment back to the website's original typography without deleting your wording. Click **Save text** to apply the reset.
  - **Screenshot:** `artifacts/phase-08/client-guide/06-text-formatting.png`

---

## 4. Hiding (Removing) & Restoring Text

Optional content headings and paragraphs can be hidden without losing their text or formatting:

1. Open the **Edit text** window for an optional heading or paragraph.
2. Click **Remove text** and confirm the prompt.
   - **In Edit Mode**, the slot stays visible as a dashed placeholder labeled **`[Removed text — click to restore]`** so you can find it later.
   - **Screenshot:** `artifacts/phase-08/client-guide/07-hide-text.png`
   - **For public visitors (and in Preview mode)**, the hidden text disappears completely and collapses its spacing so no awkward blank gap appears.
3. **To restore hidden text:** Click the **`[Removed text — click to restore]`** placeholder in Edit Mode and click **Restore text**. Both the previous wording and any saved formatting return immediately.
   - **Screenshot:** `artifacts/phase-08/client-guide/08-restore-text.png`

> **Protected Text:** Essential structural text—such as top navigation labels, form field names (*Name*, *Email*, *Preferred date*, etc.), consent checkboxes, submit buttons, and core service titles—cannot be removed so the website's forms and navigation never break. For those elements, the **Remove text** button is intentionally omitted.

---

## 5. Replacing Photos & Managing Galleries

### Replacing a Photo or Section Background
1. Hover over any editable photo (or click the **picture icon** on a section's toolbar for a section background) and click the pencil icon to open **Replace photo**.
2. Click **Choose a new photo** and select a still **JPEG, PNG, or WebP** image up to **5 MB** (maximum **10,000 px** per side / **40 megapixels**; animated images are not accepted).
3. Preview the selected image, then click **Save photo** to upload and publish it immediately.
4. To revert a customized image back to the website's original photo, open **Replace photo** and click **Use original photo**.
   - **Screenshot:** `artifacts/phase-08/client-guide/09-edit-image.png`

> **Note:** On the website's logo in the header/footer, the light-theme and dark-theme logo images are edited separately. Alt text and manual crop tools are not currently part of the image modal; prepare your image framing before uploading.

### Adding & Removing Gallery Photos
- On supported artwork gallery sections (*Curated gallery*, *Art wall*, *Artwork walk*, and *Art collection*), Edit Mode displays:
  - **＋ Add a photo** (`+` button) to add up to **40 additional artworks** per gallery section.
  - **Remove photo** on individual artworks (with a confirmation prompt) to hide an original shipped artwork or remove an added photo.

---

## 6. Reordering Elements & Sections

### Reordering Paragraphs, Headings, Columns & Artworks (**Move items**)
1. Click **Move items** in the bottom toolbar (the button turns maroon and reads **Done moving**).
2. Click or hover over any sibling text block, split-column pair, gallery artwork, or navigation link to open its **move grip**.
3. Drag the grip onto another item in the same group—or click the grip and choose **Move earlier** / **Move later**—then wait for the automatic save.
   - **Screenshot:** `artifacts/phase-08/client-guide/10-reorder-elements.png`
4. Click **Done moving** when finished so normal click-to-edit behavior resumes.

> **Navigation Order Note:** Moving a link in the top navigation bar updates the header, mobile menu, and footer together, while keeping each page's web address (such as `/` for Home) unchanged.

### Reordering, Hiding & Removing Whole Sections
Hover over any section in Edit Mode to reveal its top-right **Section Toolbar**:
- **Screenshot:** `artifacts/phase-08/client-guide/11-section-toolbar.png`
- **Eye icon (Show / Hide section):** Hides the section from public visitors while keeping all its saved text and photos recoverable in Edit Mode (hidden sections appear dimmed in Edit Mode—such as the historical sections on **Private Gallery Tours**).
- **Drag grip (`⋮⋮`) / Up (`↑`) & Down (`↓`) arrows:** Reorder sections on the current page. On desktop, dragging the grip highlights the target section and scrolls gently near the top/bottom edges of the screen; for very tall sections or touch/mobile screens, use the **Up (`↑`)** and **Down (`↓`)** buttons. Changes save immediately.
- **Photo icon:** Opens **Replace photo** for the section's main background/feature image.
- **Copy icon:** Opens **Copy section** (available on all non-structural sections).
- **Trash icon (Remove section):** Permanently removes that section instance from the page after confirmation.
- **＋ Add a section** (at the bottom of the page): Lets you add a new blank section from the visual template library.

---

## 7. Copying a Section to Another Page (or Duplicating on the Same Page)

1. Hover over a compatible section and click its **Copy** icon in the section toolbar.
   - **Screenshot:** `artifacts/phase-08/client-guide/12-copy-section.png`
2. Choose a **Destination page** (only pages visually compatible with that section layout are listed—for example, *Home*, *Services*, *Private Gallery Tours*, *About*, or *Contact*).
3. Choose **Placement**:
   - **At the end of the page**
   - **At the beginning of the page**
   - **After [Section Name]** (insert directly after any existing section on the destination page)
   - **Screenshot:** `artifacts/phase-08/client-guide/13-section-placement.png`
4. Click **Copy to page**. Once complete, click the link in the confirmation message to jump straight to the destination page.
5. **Independent Copies:** The copied section receives its own independent text, formatting, order, and image slots. Editing or deleting the copy will **never** alter the original section (and vice versa).

> **Protected Structural Sections:** Main page heroes (*Home Entrance*, *About Hero*, *Services Hero*, *Service Navigation Index*, *Tour Hero*, and the *Contact Form* section) cannot be duplicated via **Copy section**.

---

## 8. Previewing Changes & Restore to Default

### Preview Mode (Before Signing Out)
- Click **Preview** in the bottom toolbar at any time to hide all editor outlines, pencils, and hidden sections and inspect the site exactly as a visitor sees it.
- Click **Edit website** in the toolbar to return to editing.
  - **Screenshot:** `artifacts/phase-08/client-guide/14-preview-mode.png`

### Restore to Default (Protected & Recoverable)
Clicking **Restore to default** in the bottom toolbar opens a confirmation window listing the exact page being restored:
- **Screenshot:** `artifacts/phase-08/client-guide/19-restore-confirmation.png`
- **What will change:** Visible text edits, custom formatting, replaced photos, added gallery photos, and visible added/copied sections or custom section ordering on **that page** return to the page's default layout.
- **What stays preserved:**
  - All **hidden and legacy sections** on the page (including the hidden historical sections on **Private Gallery Tours**) and their saved text and photos remain preserved.
  - All **uploaded image files**, client reviews, tour booking requests, contact enquiries, global navigation order, and edits on **other pages** remain completely untouched.
- **Cancel safely:** Click **Cancel** (or press `Escape`) at any time to close the window without making any changes.
- **Recovering with Undo restore:** Every time you confirm a restore, the website automatically saves a backup snapshot of that page's previous edits. Immediately afterward, an **Undo restore** button appears in the bottom toolbar (and remains available even if you refresh the page). Click **Undo restore** to recover your previous layout, wording, formatting, and photo selections on that page.
  - **Screenshot:** `artifacts/phase-08/client-guide/20-undo-restore.png`

> **Tip:** To revert a single item instead of the whole page, you can also use **Reset formatting**, **Restore text**, **Use original photo**, or remove an individual added section.

---

## 9. Managing Reviews, Bookings & Enquiries

### Managing Client Reviews (`/admin/reviews`)
Open **Reviews** from the Dashboard sidebar or the bottom editor toolbar:
- **Filter tabs:** **To approve** (Pending), **On website** (Published), **Hidden** (Rejected), and **All**.
- **Approve & publish / Hide review:** New visitor reviews submitted on the homepage (**What clients say → Leave a review**) arrive in **To approve** and never appear publicly until you approve them.
- **Show client name on website:** Uncheck this box on any review card to display the testimonial quote anonymously without the client's name.
- **Reviewer email privacy:** Reviewer email addresses are visible only to you in the Admin Workspace and are **never** published on the public website.
- **＋ Add a review / Edit / Delete:** Add a testimonial directly, edit wording before publishing, or permanently delete a review (with confirmation).
  - **Screenshot:** `artifacts/phase-08/client-guide/15-manage-reviews.png`

### Managing Private Gallery Tour Requests (`/admin` → **Tour requests**)
- Displays booking requests submitted from both the **Homepage (*Plan your visit*)** and **Private Gallery Tours** booking sections, including the visitor's preferred date and time in **Montreal timezone** and any optional notes.
- Note that submitting the form sends a **request**, not an automatic confirmed booking.
- Update **Status** (`New`, `Contacted`, `Confirmed`, `Declined`, `Cancelled`), click **Reply by email ↗** to respond directly, or open **More** to **Retry notification** (if an email alert failed) or **Delete request** (with confirmation).
  - **Screenshot:** `artifacts/phase-08/client-guide/16-manage-bookings.png`

### Managing General Enquiries (`/admin` → **Messages**)
- Displays contact form messages from `/contact` along with the selected **Service or topic**.
- Update **Status** (`New`, `In progress`, `Resolved`), click **Reply by email ↗**, or open **More** to **Retry notification** or **Delete request**.
  - **Screenshot:** `artifacts/phase-08/client-guide/17-manage-enquiries.png`

---

## 10. Signing Out Safely

- Click **Sign out** in either the Dashboard sidebar or the floating website toolbar.
- You are redirected to the public homepage (`/`), the editing toolbar disappears, and your administrative session is permanently invalidated.
  - **Screenshot:** `artifacts/phase-08/client-guide/18-sign-out.png`
