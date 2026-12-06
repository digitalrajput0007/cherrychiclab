# CherryChic Lab – Oracle Cloud 1 GB VPS Deployment Guide

Target server:
- **OS:** Ubuntu 24.04 LTS (AMD x86_64)
- **RAM:** 1 GB (plus 2 GB disk swap as an emergency buffer)
- **Existing repo clone:** `/var/www/cherrychic` (already cloned on your Oracle VPS)
- **Persistent live database:** `/var/lib/cherrychic/cherrychic.sqlite` (kept **outside** `/var/www/cherrychic` so code updates never overwrite live data)
- **Build strategy:** All TypeScript compilation and bundling run **outside** the VPS (via GitHub Actions or your local machine), and only the compiled bundle + production dependencies (`dotenv`, `ejs`, `express`) run on the 1 GB VPS.

---

## Phase 1: First-Time Oracle VPS Setup (Run Once)

> **About swap:** On a 1 GB RAM VPS, a 2 GB swap file prevents out-of-memory crashes during OS updates or traffic bursts. Swap uses disk space and is much slower than RAM, so Node.js is still strictly capped at 384 MB heap / 512 MB total in `cherrychic.service`.

```bash
# 1. Install system packages
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git nginx sqlite3 certbot python3-certbot-nginx ufw

# 2. Add a 2 GB swap file (skip if swapon --show already lists one)
if [ ! -f /swapfile ]; then
    sudo fallocate -l 2G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
    sudo swapon /swapfile
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
    sudo sysctl vm.swappiness=10
    echo 'vm.swappiness=10' | sudo tee -a /etc/sysctl.conf
fi

# 3. Install Node.js 24 LTS (includes built-in node:sqlite; zero native compilation)
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node -v

# 4. Firewall (also open TCP 80 and 443 in Oracle Cloud VCN Security List)
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw --force enable

# 5. Create persistent data, backup, and Certbot directories
sudo mkdir -p /var/lib/cherrychic /var/backups/cherrychic /var/www/certbot
```

---

## Phase 2: Safely Update the Existing `/var/www/cherrychic` Clone

Because `/var/www/cherrychic` already exists on your Oracle VPS, **do not run `git clone` again**. Instead, back up any existing local database/env files first and update the existing clone cleanly:

```bash
# 1. Back up anything currently inside /var/www/cherrychic before touching Git
TS=$(date +%Y%m%d_%H%M%S)
if [ -f /var/www/cherrychic/data/cherrychic.sqlite ]; then
    sudo sqlite3 /var/www/cherrychic/data/cherrychic.sqlite \
        ".backup '/var/backups/cherrychic/oracle_existing_${TS}.sqlite'"
    sudo gzip -f "/var/backups/cherrychic/oracle_existing_${TS}.sqlite"
fi
if [ -f /var/www/cherrychic/.env ]; then
    sudo cp /var/www/cherrychic/.env "/var/backups/cherrychic/env_backup_${TS}"
    sudo chmod 600 "/var/backups/cherrychic/env_backup_${TS}"
fi

# 2. Inspect git state and pull safely
cd /var/www/cherrychic
git status

# If data/cherrychic.sqlite shows as modified from earlier PHP runs (you already backed it up above):
git checkout -- data/cherrychic.sqlite 2>/dev/null || true

# Pull the latest repository commits (fast-forward only)
git fetch origin main
git pull --ff-only origin main
```

> **Note:** After transitioning to the artifact workflow in Phase 3 & Phase 7, you will not even need `git pull` on the VPS for routine updates—`deploy/deploy.sh` updates only runtime files from the prebuilt release tarball.

---

## Phase 3: Build the Production Artifact Outside the VPS

Never run `npm run build`, `tsc`, or `esbuild` on the 1 GB VPS. Choose **either** Option A (GitHub Actions) or Option B (your local PC):

### Option A — GitHub Actions (Recommended)
1. Push your changes to `main` on GitHub.
2. Open **GitHub → Actions → Build Production Release Artifact** and download `cherrychic-release` (`cherrychic-release.tar.gz`).
3. Upload it to the Oracle VPS:
   ```bash
   scp cherrychic-release.tar.gz ubuntu@<ORACLE_PUBLIC_IP>:/tmp/cherrychic-release.tar.gz
   ```

### Option B — Build Locally on Your PC
```bash
npm ci
npm run typecheck
npm run build
npm test
npm run package
# Uploads dist/cherrychic-release.tar.gz to your Oracle VPS:
scp dist/cherrychic-release.tar.gz ubuntu@<ORACLE_PUBLIC_IP>:/tmp/cherrychic-release.tar.gz
```

---

## Phase 4: Configure Production Secrets (Never Overwritten)

On the Oracle VPS, create `/var/www/cherrychic/.env` **once** from the template. `deploy/deploy.sh` never overwrites `.env`.

```bash
cd /var/www/cherrychic
if [ ! -f /var/www/cherrychic/.env ]; then
    sudo cp /var/www/cherrychic/deploy/env.production.example /var/www/cherrychic/.env
    ADMIN_SECRET=$(openssl rand -hex 24)
    sudo sed -i "s|REPLACE_WITH_LONG_RANDOM_SECRET|${ADMIN_SECRET}|" /var/www/cherrychic/.env
    echo "Generated unique ADMIN_TOKEN inside /var/www/cherrychic/.env"
fi

sudo chown www-data:www-data /var/www/cherrychic/.env
sudo chmod 600 /var/www/cherrychic/.env
```

Review `/var/www/cherrychic/.env` with `sudo nano /var/www/cherrychic/.env`:
- During **staging** (before DNS points to Oracle), set `SITE_URL=http://<ORACLE_PUBLIC_IP>`.
- At **DNS cutover**, change it to `SITE_URL=https://cherrychic.in`.
- Keep `DATABASE_PATH=/var/lib/cherrychic/cherrychic.sqlite`.
- Keep `CUELINKS_PUB_ID=` empty until approved, or paste your Cuelinks ID when ready.
- **Keep a copy of `ADMIN_TOKEN` in your password manager** (you will use it as the password to open `/insights`).

---

## Phase 5: Database Comparison & Safe Transfer from AWS

Do **not** assume the repository's `data/cherrychic.sqlite` matches the live AWS database (AWS may have newer reader product requests or affiliate clicks).

### Step 5.1 — Seed Initial Oracle Database (Outside Git Tree)
If `/var/lib/cherrychic/cherrychic.sqlite` does not exist yet, initialize it from the migrated repository database:
```bash
sudo cp /var/www/cherrychic/data/cherrychic.sqlite /var/lib/cherrychic/cherrychic.sqlite
sudo chown -R www-data:www-data /var/lib/cherrychic
sudo chmod 750 /var/lib/cherrychic
sudo chmod 640 /var/lib/cherrychic/cherrychic.sqlite
```

### Step 5.2 — Take a Read-Only Snapshot from AWS (Zero Risk to AWS)
On your **AWS server**, create an online hot backup (never copies/locks the live file directly and never alters AWS):
```bash
# Run on AWS (read-only snapshot)
sqlite3 /var/www/cherrychic/data/cherrychic.sqlite ".backup '/tmp/aws-prod-snapshot.sqlite'"
```
Copy that snapshot to your Oracle VPS (via your PC or `scp`) as `/tmp/aws-prod-snapshot.sqlite`, then delete `/tmp/aws-prod-snapshot.sqlite` from `/tmp` on AWS when done.

### Step 5.3 — Compare Both Databases on Oracle (Read-Only)
```bash
cd /var/www/cherrychic
sudo node scripts/compare-and-merge-db.mjs \
    --aws /tmp/aws-prod-snapshot.sqlite \
    --target /var/lib/cherrychic/cherrychic.sqlite \
    --compare-only
```
Review the printed table counts, ASIN counts, latest timestamps, and any catalog slug differences.

### Step 5.4 — Merge Latest AWS Requests & Clicks Safely into Oracle
When you are ready to bring over the latest AWS production activity (this creates a verified backup of `/var/lib/cherrychic/cherrychic.sqlite` first, keeps all 34 ASINs and corrected savings, and merges missing `product_requests` and `affiliate_clicks` without duplicates):
```bash
sudo systemctl stop cherrychic 2>/dev/null || true
cd /var/www/cherrychic
sudo node scripts/compare-and-merge-db.mjs \
    --aws /tmp/aws-prod-snapshot.sqlite \
    --target /var/lib/cherrychic/cherrychic.sqlite \
    --merge

sudo chown -R www-data:www-data /var/lib/cherrychic
sudo chmod 640 /var/lib/cherrychic/cherrychic.sqlite*
rm -f /tmp/aws-prod-snapshot.sqlite
```

---

## Phase 6: Deploy & Test Independently on Oracle Public IP (Staging)

Before touching DNS for `cherrychic.in`, deploy the artifact and test via `http://<ORACLE_PUBLIC_IP>`:

```bash
# 1. Install systemd unit
sudo cp /var/www/cherrychic/deploy/cherrychic.service /etc/systemd/system/cherrychic.service
sudo systemctl daemon-reload
sudo systemctl enable cherrychic

# 2. Deploy the prebuilt release tarball into /var/www/cherrychic/releases/ + atomic `current` symlink
sudo bash /var/www/cherrychic/deploy/deploy.sh /tmp/cherrychic-release.tar.gz

# 3. Enable staging Nginx config (HTTP :80 on Public IP, noindex header, no cherrychic.in redirect)
sudo cp /var/www/cherrychic/current/deploy/nginx-staging.conf /etc/nginx/sites-available/cherrychic-staging.conf
sudo rm -f /etc/nginx/sites-enabled/default /etc/nginx/sites-enabled/cherrychic.conf
sudo ln -sf /etc/nginx/sites-available/cherrychic-staging.conf /etc/nginx/sites-enabled/cherrychic-staging.conf
sudo nginx -t && sudo systemctl reload nginx

# 4. Run full staging test suite against your Oracle Public IP
sudo bash /var/www/cherrychic/current/deploy/verify-staging.sh "http://<ORACLE_PUBLIC_IP>" --test-writes
```

You can also open `http://<ORACLE_PUBLIC_IP>` in your browser to test mobile responsiveness, search, guides, routine checker, shade finder, and `http://<ORACLE_PUBLIC_IP>/insights` (username: `admin`, password: your `ADMIN_TOKEN` from `.env`).

---

## Phase 7: Routine Code Updates & Rollback

### Deploy a New Version
1. Build `cherrychic-release.tar.gz` via GitHub Actions or `npm run package` locally.
2. Upload to `/tmp/cherrychic-release.tar.gz` on the Oracle VPS.
3. Run:
   ```bash
   sudo bash /var/www/cherrychic/current/deploy/deploy.sh /tmp/cherrychic-release.tar.gz
   rm -f /tmp/cherrychic-release.tar.gz
   ```
`deploy.sh` automatically backs up `/var/lib/cherrychic/cherrychic.sqlite`, installs production-only packages inside a new release folder, atomically switches `/var/www/cherrychic/current`, restarts systemd, and auto-rolls back if `/health` fails.

### Instant Rollback (Zero Rebuild)
```bash
sudo bash /var/www/cherrychic/current/deploy/deploy.sh --rollback
```

---

## Phase 8: Automated Backups, Database Restore & Logs

### Daily Cron Backup
```bash
sudo chmod +x /var/www/cherrychic/current/deploy/backup-sqlite.sh
(sudo crontab -l 2>/dev/null; echo "0 3 * * * /var/www/cherrychic/current/deploy/backup-sqlite.sh >> /var/log/cherrychic-backup.log 2>&1") | sudo crontab -
```

### Restore Database from Backup
```bash
sudo systemctl stop cherrychic
gunzip -c /var/backups/cherrychic/cherrychic_YYYYMMDD_HHMMSS.sqlite.gz > /tmp/restore.sqlite
sqlite3 /tmp/restore.sqlite "PRAGMA integrity_check;"
sudo rm -f /var/lib/cherrychic/cherrychic.sqlite-wal /var/lib/cherrychic/cherrychic.sqlite-shm
sudo mv /tmp/restore.sqlite /var/lib/cherrychic/cherrychic.sqlite
sudo chown www-data:www-data /var/lib/cherrychic/cherrychic.sqlite
sudo chmod 640 /var/lib/cherrychic/cherrychic.sqlite
sudo systemctl start cherrychic
curl -s http://127.0.0.1:3000/health
```

### View Logs
- Application logs: `sudo journalctl -u cherrychic -n 100 --no-pager` (follow live: `sudo journalctl -u cherrychic -f`)
- Nginx logs: `/var/log/nginx/cherrychic_access.log` and `/var/log/nginx/cherrychic_error.log`

---

## Phase 9: Eventual DNS Cutover & Let's Encrypt HTTPS

Only perform this phase when staging verification in Phase 6 has completely passed and you are ready to switch live traffic from AWS to Oracle:

1. **(Recommended) Re-run Phase 5.2–5.4** right before DNS cutover to capture any final AWS clicks/requests.
2. **Update `.env` `SITE_URL` back to HTTPS domain:**
   ```bash
   sudo sed -i 's|^SITE_URL=.*|SITE_URL=https://cherrychic.in|' /var/www/cherrychic/.env
   sudo systemctl restart cherrychic
   ```
3. **Update DNS `A` records** for `cherrychic.in` and `www.cherrychic.in` to your Oracle VPS public IP and wait for DNS propagation (`dig +short cherrychic.in`).
4. **Issue Let's Encrypt SSL certificates and switch to production Nginx config:**
   ```bash
   # Keep port 80 open with /.well-known/acme-challenge/ while issuing cert
   sudo tee /etc/nginx/sites-available/cherrychic-certbot.conf >/dev/null <<'EOF'
   server {
       listen 80;
       listen [::]:80;
       server_name cherrychic.in www.cherrychic.in;
       location /.well-known/acme-challenge/ { root /var/www/certbot; }
       location / { return 200 'SSL verification ready'; add_header Content-Type text/plain; }
   }
   EOF
   sudo rm -f /etc/nginx/sites-enabled/cherrychic-staging.conf
   sudo ln -sf /etc/nginx/sites-available/cherrychic-certbot.conf /etc/nginx/sites-enabled/cherrychic.conf
   sudo nginx -t && sudo systemctl reload nginx

   sudo certbot certonly --webroot -w /var/www/certbot \
       -d cherrychic.in -d www.cherrychic.in \
       --email you@example.com --agree-tos --non-interactive

   # Activate full HTTPS production Nginx config
   sudo rm -f /etc/nginx/sites-available/cherrychic-certbot.conf
   sudo cp /var/www/cherrychic/current/deploy/nginx.conf /etc/nginx/sites-available/cherrychic.conf
   sudo ln -sf /etc/nginx/sites-available/cherrychic.conf /etc/nginx/sites-enabled/cherrychic.conf
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot renew --dry-run
   ```
5. **Run final production check:**
   ```bash
   sudo bash /var/www/cherrychic/current/deploy/verify-staging.sh "https://cherrychic.in"
   ```
