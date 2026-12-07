# Contributing

Thanks for your interest in improving Nada Advisory. This guide keeps changes
consistent and easy to review.

## Getting started

The application lives in [`web/`](web/). You need Node.js 22 or a compatible
version.

```powershell
cd web
npm ci
Copy-Item .env.example .env.local
```

Set `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` in `web/.env.local`, then run
`npm run dev` and open http://localhost:3000.

## Before you open a pull request

Run the full check suite from `web/`:

```powershell
npm run typecheck
npm test
npm run build
```

All three must pass. CI runs the same commands on Node.js 22.

## Branch and commit conventions

- Branch from `main` using a descriptive name, e.g. `fix/mobile-menu-focus` or
  `feat/review-carousel`.
- Keep pull requests focused; avoid unrelated changes.
- Write imperative commit messages, e.g. `Add side-mounted review navigation`.
- Link related issues in the pull request description.

## Code style

- Follow the conventions of the surrounding files.
- Keep components accessible: labelled controls, keyboard support, and
  `prefers-reduced-motion` fallbacks for animations.
- Never commit secrets, credentials, or local data directories.

## Reporting bugs and requesting features

Use the issue templates. For security issues, follow
[SECURITY.md](SECURITY.md) and report privately.
