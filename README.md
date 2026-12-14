# Nada Advisory

An editorial website for an art advisory practice, combining a curated digital gallery with an owner workspace for managing content, enquiries, tour requests, and reviews.

<p align="center">
  <a href="https://github.com/belalhazem511/nada-advisory/actions/workflows/ci.yml"><img src="https://github.com/belalhazem511/nada-advisory/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/belalhazem511/nada-advisory/releases/latest"><img src="https://img.shields.io/github/v/release/belalhazem511/nada-advisory" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT">
  <img src="https://img.shields.io/badge/Next.js-16-black?logo=next.js" alt="Next.js 16">
  <img src="https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white" alt="TypeScript 5">
  <a href="https://nada-advisory2.vercel.app/"><img src="https://img.shields.io/badge/live-demo-000?logo=vercel&logoColor=white" alt="Live demo"></a>
</p>

**Live site:** https://nada-advisory2.vercel.app/

<p align="center">
  <img src="web/public/art/art-01.webp" alt="A curated collection of artworks and gallery interiors" width="100%">
</p>

## A glimpse inside the gallery

Discover a selection of the artwork and exhibition spaces featured throughout the website.

<p align="center">
  <img src="web/public/art/art-04.webp" alt="Portrait artwork displayed in a gallery" width="32%">
  <img src="web/public/art/art-07.webp" alt="A gallery wall displaying framed artworks" width="32%">
  <img src="web/public/art/art-10.webp" alt="Colorful artwork featuring stylized fish" width="32%">
</p>

## Features

- Responsive public pages for the practice, services, art perspectives, private gallery tours, and contact.
- An authenticated visual editor for supported text, images, and page sections.
- Enquiry and tour request inboxes, with optional email notifications over SMTP.
- Review moderation: reviews appear publicly only after publication.
- JSON storage for isolated local use or SQL Server persistence, with new image uploads stored in Cloudinary and legacy local media still supported.

## Technology

The application uses Next.js App Router, React, TypeScript, Tailwind CSS, and Framer Motion. The application source and its package manifest are in [`web/`](web/).

## Getting started

Use Node.js 22 or a compatible supported version and npm:

```powershell
cd web
npm ci
Copy-Item .env.example .env.local
```

Set `ADMIN_PASSWORD` to a unique password of at least 12 characters and `ADMIN_SESSION_SECRET` to a random secret of at least 32 characters in `web/.env.local`. Generate a secret with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the site and [http://localhost:3000/admin](http://localhost:3000/admin) for the owner workspace. Never commit real credentials or local data.

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (or `APP_PASSWORD` for a Gmail app password), `NOTIFY_FROM`, and `NOTIFY_TO` to enable email notifications. Without them, submissions are saved locally and notifications remain unconfigured. `NADA_DATA_DIR` optionally changes the local data directory.

## Checks

Run these commands from `web/`:

```powershell
npm run typecheck
npm test
npm run build
```

The tests exercise API route handlers; they are not browser end-to-end tests. See [FINAL_QA.md](FINAL_QA.md) for the existing handover and outstanding checks.

## Deployment and data

Local JSON storage is intended for isolated development or a single process with durable writable storage. SQL Server is available for persistent application data; image uploads use Cloudinary, while legacy local media still depends on its configured disk files. Production deployment requires HTTPS, private environment configuration, verified SQL/Cloudinary/SMTP setup as needed, backups, and browser/security/privacy review. See [the current application guide](web/README.md) for setup, architecture, tests, navigation, and known limits. The historical notes in `docs/` and `SETUP.md` are labeled as such.

## License

The source code is available under the [MIT License](LICENSE). Artwork, photographs, logos, and other brand assets are excluded; their rights remain with their respective owners and must be cleared separately before reuse.
