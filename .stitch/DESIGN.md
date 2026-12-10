# Design System: Nada Advisory

Premium contemporary art advisory & curation practice (Montreal). Editorial luxury-gallery aesthetic: warm paper surfaces, museum-dark rooms, serif display typography, framed artwork presented as curated pieces.

## 1. Visual Theme & Atmosphere

Warm off-white paper canvas with hairline rules and generous editorial whitespace. Sections alternate between airy "gallery wall" light rooms and permanent dark "exhibition" rooms (deep green-black) that frame artwork. Frosted glass panels float over full-bleed photography. Motion is cinematic and restrained — slow fades, masked line reveals, no bounce. Dual theme modes (light/dark) share the same structure; dark mode turns the paper into a near-black gallery at night with champagne-gold accents.

## 2. Color Palette & Roles

### Primary Foundation
- **Gallery Paper (`#f8f6f1`)**: Primary light-mode canvas (`--paper`), softened by radial warm glow.
- **Paper Soft (`#f1ede5`)**: Secondary light surface, footer band, section alternation (`--paper-soft`).
- **Night Gallery (`#151a17`)**: Primary dark-mode canvas (`--paper` in dark), deep green-black.
- **Night Panel (`#222925`)**: Dark-mode cards and form panels (`--panel`).
- **Exhibition Black (`#202622`)**: Permanent dark rooms (footer, interludes, review windows) that stay dark in both themes.

### Accent & Interactive
- **Maroon Signature (`#2E0000`)**: Primary brand accent (`--accent` light) — eyebrows, solid CTA buttons, active states, salon kickers.
- **Champagne Gold (`#d8c8ad`)**: Dark-mode accent (`--accent` dark) — eyebrows, links, progress bars on dark surfaces.
- **Warm Taupe (`#786549`)**: Legacy editorial accent for hairline underlines and ambient glows.

### Typography & Text Hierarchy
- **Ink (`#252521`)**: Primary light-mode text (`--ink`).
- **Ivory (`#fffaf5`)**: Primary dark-mode text.
- **Muted Stone (`#625f57`)**: Body copy and captions light (`--muted`); **Ash (`#c6c1b8`)** dark equivalent.
- **Hairline (`#dcd8d0`)**: 1px rules and borders light; **Moss Line (`#3c4540`)** dark.

### Functional States
- **Success (`#263a2c` on `#d6ecd9`)**, **Error (`#391c20` on `#ffdedb`)** form feedback chips (dark variants included).
- **Focus**: 2px `--accent` outline with 4px offset on all interactive elements.

## 3. Typography Rules

- **Cormorant Garamond** (serif, 400/500/600 + italic): all display headings — `h1` `clamp(64px, 8.7vw, 144px)` / `h2` `clamp(43px, 5vw, 86px)` / `h3` `clamp(29px, 3vw, 45px)`, weight 500, line-height 1.03, letter-spacing -0.035em (editorial heroes tighten to -0.05em/-0.065em). Italic `<em>` (weight 400) creates the two-tone headline cadence ("A considered *approach to art.*").
- **Inter** (sans, 400/500/600): body at 15px/1.75, nav at 12px, buttons at 12px/500.
- **Eyebrow labels**: Inter 10px, 600, uppercase, letter-spacing 0.19em, colored `--accent`.
- **Captions/figure notes**: 9–10px uppercase, letter-spacing 0.14–0.17em, muted.

## 4. Component Stylings

- **Buttons**: 1px `--ink` outline, transparent fill, 13px 20px padding, min-height 48px, 12px/500 label with `↗` arrow, gap 22px; hover inverts to solid fill. `.button.dark` = solid Maroon (`#2E0000`) with ivory text. Zero border-radius (sharp gallery edges).
- **Header**: sticky, 82px nav, `--header-bg` translucent (88% paper) with 16–18px backdrop blur, hairline bottom border; centered nav links with 1px underline that scales in from right on hover; pill theme toggle (99px radius) with sliding thumb.
- **Glass panels** (`v4-entry-glass`, `immersive-glass`): translucent dark `#171b195c`, backdrop blur 22px saturate 1.2, 1px `#ffffff45` border, white text, generous clamp padding — floating over full-bleed photography.
- **Artwork frames** (`v4-frame`, `.ed-art-wall figure`): white `#fffefb` mat, 1px `#c9c1b1` border, layered soft shadow (`0 22px 35px #423a2926`); artwork `object-fit: contain` on warm mat — never cropped, never e-commerce styled.
- **Cards / review papers**: `--review-surface` (`#fffefa` light / `#242b26` dark), 1px `--line` border, editorial shadow `0 22px 56px -20px #25252135`, serif quote at `clamp(22px, 2.6vw, 34px)`.
- **Forms**: inputs with 1px `--line` bottom-weighted borders on `--panel` fill; focus turns border `--accent` with 3px 10% accent halo; inline feedback chips animate open (max-height + fade).
- **Footer**: permanent Exhibition Black (`#202622`) with ivory text, oversized wordmark, hairline `#ffffff30` dividers.

## 5. Layout Principles

- **Container**: `.wrap` = `min(1420px, calc(100% - 112px))`; editorial pages use 6% side padding.
- **Spacing rhythm**: sections 112px block padding (80px ≤1000px, 60px ≤700px); 8px base unit; heading→copy gaps 24px.
- **Grid**: 12-column conceptual; heroes split ~1.02fr/1fr; statements 1fr/3fr; story splits 1.1fr/0.9fr.
- **Breakpoints**: 1180px (nav collapses to burger), 1000px, 900px (editorial single-column), 700px, 480px, 420px.
- **Touch targets**: min 44–48px; hover-only effects gated behind `(hover: hover) and (pointer: fine)` plus `data-input="touch"` opt-out.

## 6. Design System Notes for Stitch Generation

- **Atmosphere keywords**: luxury contemporary gallery, warm paper editorial, museum dark room, champagne on near-black, frosted glass over photography, framed fine-art mats, cinematic slow reveals, Cormorant serif display with italic accents.
- **Component prompts**:
  1. "Editorial hero: oversized Cormorant headline (roman + italic two-tone) beside a framed artwork photo, eyebrow row with 01 / SECTION label left and location right, thin underline CTA."
  2. "Glass info panel floating over full-bleed gallery photography: translucent near-black, 22px backdrop blur, 1px white hairline border, serif heading, underline link with arrow."
  3. "Curated artwork card: white mat frame, 1px warm-grey border, layered soft shadow, caption row with uppercase micro-label and index number — gallery piece, never product tile."
