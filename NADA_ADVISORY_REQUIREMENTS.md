# Nada Advisory — Website Requirements

## 1. Project overview
- Brand: Nada Advisory; founder: Nada Ahmed.
- Domain: nadaadvisory.com; based in Montreal, serving clients across Canada.
- Boutique independent contemporary art advisory, curation and procurement practice for businesses, interior professionals and private collectors.
- Primary goals: communicate expertise, generate enquiries, receive private gallery tour requests, and showcase a curated artistic perspective.
- Language: English initially (French localization is not agreed; keep architecture localization-ready).
- Target delivery: approximately 15 days, with earlier delivery if ready; client review before launch and later updates available by arrangement.
- This is an advisory website, not an art shop or a gallery inventory system. No checkout, public user accounts or online payment unless separately approved.

## 2. Source materials and decisions
- Client copy draft: https://docs.google.com/document/d/1kK4H13RJnSaCAaCIR1iutupE4UbLqbz4vUYui4oJyFA/edit?usp=sharing
- Client photography: https://photos.app.goo.gl/WHY79yn995C7rBkt9
- References: https://www.pinterest.com/pin/244109242304111066/ and https://www.pinterest.com/pin/1060245937245379491/
- Testimonials reference: https://www.galerie-erga.com/
- Four supplied visual references: Artfy curved artwork carousel; Aurora serif typography and cream backgrounds; minimal black-and-white gallery with image ribbon and mixed typography; Jeff Williams editorial gallery with varied image compositions and testimonials.
- This specification uses the supplied draft and screenshots; external links are source pointers, not independently inspected. Obtain original authorized photography and final copy before production.

## 3. Design direction
Create a restrained, premium art-editorial website: a digital exhibition catalogue rather than a generic business template. The artwork is the visual focal point. Use the references as inspiration, not layouts to clone.

### Proposed visual system (subject to client approval)
| Token | Value |
|---|---|
| Paper | #F8F6F1 |
| White | #FFFFFF |
| Ink | #20211F |
| Muted text | #64635E |
| Accent | #766044 (restrained bronze) |
| Divider | #DCD8D0 |
| Display font | Cormorant Garamond or a comparable licensed editorial serif |
| UI/body font | Inter or a comparable neutral sans-serif |

Use large editorial headings, subtle italic accents, asymmetrical yet aligned grids, generous whitespace, thin rules, restrained corners, natural image proportions, and carefully cropped artwork. Avoid excessive gold, gradients, glass effects, generic cards, heavy shadows and visual clutter. Mobile must have its own intentional composition. Maintain accessible contrast.

### Motion
- Hero: staggered typography and artwork reveal; optional restrained artwork carousel with manual navigation and swipe. No autoplay by default.
- Scroll: lightweight opacity/translation and masked image reveals, once per section; text remains available without animation.
- Artwork hover: subtle scale within clipped frame; never distort the art. Elegant link underline and button feedback.
- Optional subtle desktop parallax only when performant; no scroll hijacking or custom cursor required.
- Transitions 180–350ms for controls, 500–850ms for editorial reveals. Use transform/opacity, respect prefers-reduced-motion, preserve keyboard focus and prevent layout shift. No blocking splash screen or mandatory loading animation.

## 4. Information architecture
| Route | Purpose |
|---|---|
| / | Home: introduction, service overview, art perspectives preview, tour CTA, testimonials, contact CTA |
| /about | Founder and practice introduction |
| /services | Three services with distinct editorial sections and enquiry CTAs |
| /art-perspectives | Curated artistic interests and images; optional published editorial entries if enabled |
| /private-gallery-tours | Tour description, request form, testimonials |
| /contact | General enquiry form and approved contact information |
| /privacy | Privacy notice, client-approved before launch |
| /admin/login | Secure administrator sign-in |
| /admin | Content management overview |
| /admin/content | Editable page copy and section settings |
| /admin/services | Manage services |
| /admin/media | Manage images and alt text |
| /admin/perspectives | Manage artistic interests and optional editorial entries |
| /admin/testimonials | Add, edit, approve, reject, unpublish reviews |
| /admin/enquiries | General enquiry inbox |
| /admin/tours | Tour request inbox |
| /admin/settings | Approved contact information, social links, notifications and basic site settings |

Dedicated routes are proposed for clarity; reuse shared sections and components. Navigation: Home, About, Services, Art & Perspectives, Private Gallery Tours, Contact. Footer: brand, navigation, contact/social links, privacy, copyright. Mobile menu accessible and keyboard-friendly. Do not expose admin navigation in the public header.

## 5. Content and page composition
### Home
1. Minimal header with wordmark and contact/tour CTA.
2. Hero using the approved tagline and selected client imagery; primary CTA Explore Services, secondary Discover Private Gallery Tours.
3. Brief introduction with founder portrait or authorized gallery image.
4. Three service previews with links to the relevant service sections.
5. Contemporary art perspectives: varied image-led editorial composition.
6. Private gallery tour feature and CTA.
7. Approved testimonials near the tour section, with submit-review action.
8. Contact invitation and footer.

### About
Tagline (client draft): Nada Advisory is a boutique art advisory practice that connects contemporary art with the people, businesses and spaces that benefit from it.

Draft option 1: Nada Advisory is a boutique art advisory practice founded by Nada Ahmed, working with businesses, interior professionals and private collectors to discover, source and acquire contemporary artwork.

Based in Montreal and working with clients across Canada, the practice brings together knowledge of the contemporary art landscape, a considered curatorial perspective and practical acquisition services.

Draft option 2: Nada Advisory is an independent art advisory and curation practice based in Montreal, working with private collectors, businesses and interior professionals.

Through knowledge of the contemporary art landscape and an understanding of how artwork interacts with its surroundings, Nada helps clients discover, source and acquire art for private collections and professional environments.

Her practice brings together art knowledge, curatorial perspective and practical procurement services, offering clients guidance throughout the process of incorporating art into their spaces.

Use option 2 provisionally in the full About page and the shorter option 1 as source for the home introduction; client to approve. Avoid displaying both versions in full on the same page.

Additional statement: Acquiring and incorporating art should be a thoughtful process.

Nada Ahmed helps clients navigate the process of discovering, sourcing and acquiring artwork.

### Services
Intro: Nada Advisory offers art advisory and procurement services for clients looking to incorporate artwork into their professional environments and private collections.

**Art Procurement for Businesses**

Nada Advisory works with businesses and organizations to source and acquire artwork for offices, commercial properties, hospitality environments and other professional spaces.

From identifying suitable artists and artworks to coordinating acquisition, logistics and installation, the practice provides guidance throughout the procurement process. Each project considers the character of the space, the client's objectives and the role artwork can play within the environment.

**Art Curation for Interior Projects**

Working alongside interior designers, decorators and property professionals, Nada Advisory assists in sourcing artwork and developing curated selections that complement the architecture, furnishings and overall vision of a space.

The service offers access to a broader contemporary art landscape, helping professionals incorporate original artwork into their projects with a considered and cohesive approach.

**Art Advisory for Private Collections**

For individuals looking to begin or expand a private collection, Nada Advisory provides guidance in discovering, evaluating and acquiring contemporary artwork.

From exploring artists and galleries to sourcing specific works and facilitating purchases, the advisory process is tailored to each client's interests, preferences and collecting objectives.

Each service includes an authorized image and contextual enquiry CTA. No invented pricing or promises.

### Contemporary Art & Artistic Perspectives
Nada Advisory maintains an interest in a broad range of contemporary artistic practices, with particular attention to Canadian artists and the evolving Canadian art landscape.

Areas of interest: Contemporary Canadian art; Emerging artists; Inuit art; Contemporary photography; Sculpture and three-dimensional works.

Use curated imagery with optional captions and credits. Do not imply ownership, artist representation, availability for sale or affiliation without approval. Editorial article functionality is optional pending client confirmation.

### Discover Art Through a Private Gallery Tour
Draft: Begin your art journey with a private guided tour of Montreal's contemporary art galleries. Discover local artists, explore different styles and develop a better understanding of the art that resonates with their interests and personal taste.

CTA: Book a Tour ↗. Treat this as a request, not a confirmed reservation. No fabricated dates, availability, prices, duration or itinerary. Client must confirm the booking manually.

### Contact
Simple enquiry form and approved contact/social information. No invented email, phone or address.

## 6. Forms and workflows
| Form | Fields |
|---|---|
| General enquiry | Name, email, service/topic (optional), message, privacy acknowledgement |
| Tour request | Name, email, preferred date, preferred time, notes (optional), privacy acknowledgement; party size optional pending approval |
| Review submission | Display name, email (private), review text, consent to publish; rating optional pending approval |

- Validate both client and server; accessible field errors, loading, success, failure and retry states; prevent duplicate submissions and spam using rate limiting/honeypot as appropriate.
- Date/time in Montreal local time (America/Toronto); reject past requests. Preferred times do not represent availability.
- Persist enquiries and tour requests in database and notify configured client email server-side; do not report email sent if delivery failed. Track failure and allow retry. Display request receipt once stored, not booking confirmation.
- Proposed inbox statuses: New, In progress, Resolved for enquiries; New, Contacted, Confirmed, Declined, Cancelled for tours. Admin can change status; no automatic customer confirmation without an explicitly implemented notification flow.
- Reviews submitted by visitors must start Pending. Admin may approve, reject, edit with appropriate consent, unpublish or delete. Only published approved reviews appear publicly. Admin-authored reviews can be drafted then published. Never publish private email. No fictional reviews or fabricated ratings. Video testimonials not confirmed; omit until approved.
- Testimonials may appear on home and tour page using the same records. Hide empty carousel/section gracefully or show invitation to submit feedback without inventing reviews.

## 7. Admin and editable content
Confirmed: Nada can edit site text, descriptions, services, and add/remove/replace images; manage testimonials and approve visitor reviews.

Proposed additional settings: hero headline/CTA, founder biography, artistic categories, tour information, contact/social links, image ordering/captions/alt text, page SEO title/description, section visibility. Confirm scope before final delivery. Do not build an unrestricted drag-and-drop page builder unless requested.

Admin UX: dashboard overview of new enquiries, tour requests and pending reviews; sidebar; searchable lists; forms; validation; preview; save/publish confirmation; empty/loading/error states; delete confirmation. Keep it easy for a nontechnical owner. Protect all admin routes and mutations server-side. Media upload must validate type/size, use safe storage and unique filenames; prevent removal of actively used media or require replacement. Preserve unpublished drafts separately where practical.

## 8. Technical architecture (proposed defaults)
- Next.js App Router + TypeScript, Tailwind CSS or well-structured CSS, Motion for React where justified; use existing stack if suitable rather than rewrite blindly.
- PostgreSQL with managed authentication/storage (e.g. Supabase) or equivalent existing backend. Keep provider configurable. Use server-side authorization, secure sessions, least privilege and database policies; never expose privileged keys to clients.
- Email delivery through an SMTP account on the site's domain, configured server-side; configurable recipient. Use user email as Reply-To, not spoofed From.
- Data entities: AdminUser (or auth provider identity), Page, ContentSection, Service, MediaAsset, ArtisticInterest, optional EditorialEntry, Enquiry, TourRequest, Testimonial, SiteSettings, NotificationDelivery. Include IDs, timestamps, order/status fields as appropriate; store publication state separately from private submissions.
- Public reads expose published content only. Admin writes require authorization. Validate inputs, escape/sanitize user text, protect against CSRF where applicable, rate-limit public forms, use secure cookies and HTTPS.
- Environment variables documented in .env.example; no secrets in repository. Provide migrations, setup instructions and seed data from actual client copy; development placeholders clearly marked and removed before production.
- If external credentials are unavailable, implement integration adapters and explicit setup requirements; do not claim real email/auth/storage works until tested. Avoid fake success responses.

## 9. Accessibility, SEO, privacy and performance
- Semantic landmarks, headings, labels, keyboard access, visible focus, alt text, accessible carousel/menu controls, reduced motion, WCAG 2.2 AA target.
- Responsive layouts at 375, 768, 1024, 1440px and wider; no horizontal overflow or clipped text; support zoom.
- Optimize images with responsive sizes, modern formats and lazy loading below fold; prioritize hero assets; minimize scripts and fonts; avoid animation-driven layout shift.
- Page-specific metadata, Open Graph, canonical URLs, sitemap and robots; no indexing admin or private records. Use accurate structured data only.
- Privacy notice, data minimization, retention/deletion process and consent wording reviewed by client for applicable Canadian/Quebec requirements. Do not install analytics or nonessential tracking by default. French language and regulatory obligations need client/legal review; no compliance certification claimed.

## 10. Delivery phases
1. Establish content map, asset inventory, design tokens and architecture.
2. Build visual system and all public pages, responsive layouts and motion.
3. Implement backend, admin, media, content editing, forms, email and review moderation.
4. Test end-to-end, accessibility, performance and responsive behavior; client preview and revisions.
5. Deploy after approval; connect nadaadvisory.com using authorized DNS access without disrupting existing email records. Configure HTTPS, sender verification, backups and production secrets; verify real submissions and admin access.
6. Handover: admin guide, deployment notes, repository, environment template, test results, remaining limitations. Future changes available; ongoing maintenance terms to be agreed.

## 11. Acceptance criteria
- Every listed public route and required admin workflow implemented, connected and tested; no dead links or decorative nonfunctional controls.
- Client can update approved content and images without editing code; persisted edits appear on public website after publication.
- General enquiries and tour requests persist and email delivery tested with real configuration; failed delivery handled honestly.
- Submitted reviews never display until approved; rejection and unpublishing work; private fields not publicly accessible.
- Unauthorized users cannot access admin data or operations.
- Real authorized assets used, no fabricated testimonials or contact details, no draft placeholders at launch.
- Production build, lint/type checks, unit/integration tests and key end-to-end tests pass; screenshots for desktop/mobile; document actual results and blockers.

## 12. Items awaiting client confirmation
Final About option and copy; brand logo and visual identity; original photo files and usage rights/credits; contact recipient and social links; tour availability, party size and confirmation policy; rating/video testimonial support; optional editorial publishing and extra editing permissions; French/localization needs; hosting/backend/email providers, privacy wording and retention; domain access at launch. Do not request passwords in plain text; use delegated access where available.
