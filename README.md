# CherryChic Beauty & Fragrance Lab (`cherrychic.in`)

Independent Indian skincare dupe directory, Middle Eastern & Indian perfume clone finder, active clash & fungal acne checker, cross-brand foundation shade matcher, and editorial beauty buying guides.

## Architecture

- **Runtime:** Node.js 22.5+ / 24 LTS (`node:sqlite` built-in SQLite driver, zero native build dependencies)
- **Web Server & Templates:** Express 4 + EJS server-side rendering + Alpine.js + Tailwind CSS
- **Database:** SQLite 3 in WAL mode (`data/cherrychic.sqlite` locally; `/var/lib/cherrychic/cherrychic.sqlite` in production via `DATABASE_PATH`)
- **Production Bundle:** `esbuild` compiles `server.ts` into a single `dist/server.mjs` entrypoint outside the VPS
- **Reverse Proxy:** Nginx + systemd (tuned for a 1 GB RAM Ubuntu 24.04 LTS VPS)

## Local Development

```bash
# Install dependencies
npm install

# Run typechecking
npm run typecheck

# Verify SQLite database integrity
npm run db:verify

# Start development server with watch reload
npm run dev
```

Visit: `http://127.0.0.1:3000` (set `HOST=0.0.0.0` in `.env` if accessing from another device on LAN).

## External Production Build & Packaging

Build and test **outside** the 1 GB VPS (locally or via `.github/workflows/ci-build.yml`):

```bash
# Typecheck, compile dist/server.mjs, run automated tests, and package dist/cherrychic-release.tar.gz
npm run typecheck
npm run build
npm test
npm run package
```

To run the compiled server locally:
```bash
npm start
```

## Oracle Cloud 1 GB VPS Deployment

All production deployment scripts, Nginx staging/production configs, and the step-by-step guide for your existing `/var/www/cherrychic` clone live in [`deploy/DEPLOYMENT.md`](deploy/DEPLOYMENT.md):

- [`deploy/cherrychic.service`](deploy/cherrychic.service) — systemd unit with 512M memory cap & hardening (`ReadWritePaths=/var/lib/cherrychic`)
- [`deploy/nginx-staging.conf`](deploy/nginx-staging.conf) — IP-based staging Nginx config (`noindex`, no DNS change required)
- [`deploy/nginx.conf`](deploy/nginx.conf) — Production HTTPS Nginx reverse proxy, static caching & rate limiting
- [`deploy/deploy.sh`](deploy/deploy.sh) — Zero-build artifact deploy & `--rollback` script (preserves `.env` and live DB)
- [`deploy/backup-sqlite.sh`](deploy/backup-sqlite.sh) — Daily cron online WAL backup with integrity verification
- [`deploy/verify-staging.sh`](deploy/verify-staging.sh) — Automated staging/production verification script
- [`scripts/compare-and-merge-db.mjs`](scripts/compare-and-merge-db.mjs) — Read-only AWS DB comparison and safe merge utility
- [`deploy/env.production.example`](deploy/env.production.example) — Production `.env` template
