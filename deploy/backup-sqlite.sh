#!/usr/bin/env bash
# CherryChic Lab - Automated SQLite Online Hot Backup (Cron)
# Safely backs up WAL-mode SQLite without interrupting reads or writes.
set -euo pipefail

APP_DIR="/var/www/cherrychic"
BACKUP_DIR="/var/backups/cherrychic"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

DB_FILE="${DATABASE_PATH:-}"
if [ -z "$DB_FILE" ] && [ -f "$APP_DIR/.env" ]; then
    DB_FILE=$(grep -E '^DATABASE_PATH=' "$APP_DIR/.env" | head -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" | tr -d '\r' || true)
fi
DB_FILE="${DB_FILE:-/var/lib/cherrychic/cherrychic.sqlite}"

mkdir -p "$BACKUP_DIR"

if [ ! -f "$DB_FILE" ]; then
    echo "ERROR: Database file not found at $DB_FILE" >&2
    exit 1
fi

TARGET="$BACKUP_DIR/cherrychic_${TIMESTAMP}.sqlite"
sqlite3 "$DB_FILE" ".backup '$TARGET'"

INTEGRITY=$(sqlite3 "$TARGET" "PRAGMA integrity_check;")
if [ "$INTEGRITY" != "ok" ]; then
    echo "ERROR: Backup integrity check failed ($INTEGRITY). Removing corrupt backup." >&2
    rm -f "$TARGET"
    exit 1
fi

gzip -f "$TARGET"
find "$BACKUP_DIR" -type f -name "cherrychic_*.sqlite.gz" -mtime +30 -delete

echo "[$TIMESTAMP] Verified SQLite backup saved: ${TARGET}.gz"
