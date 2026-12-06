#!/usr/bin/env bash
# CherryChic Lab - Atomic Release Deployment & Rollback Script (Zero Build on 1 GB VPS)
#
# Usage:
#   sudo bash /var/www/cherrychic/current/deploy/deploy.sh /tmp/cherrychic-release.tar.gz
#   sudo bash /var/www/cherrychic/current/deploy/deploy.sh --rollback
#
# Safety guarantees:
#   - Enforces DATABASE_PATH == /var/lib/cherrychic/cherrychic.sqlite (outside /var/www/cherrychic).
#   - Validates tar entries (no absolute paths, .. traversal, symlinks, hard links, DBs, or .env) BEFORE extracting.
#   - Uses versioned releases under /var/www/cherrychic/releases/ + atomic `current` symlink switch.
#   - Preserves .env and /var/lib/cherrychic/cherrychic.sqlite across deploys and rollbacks.
#   - Automatically rolls back `current` if nginx validation, service restart, or /health fails.
set -euo pipefail

APP_DIR="${DEPLOY_APP_DIR:-/var/www/cherrychic}"
DB_DIR="${DEPLOY_DB_DIR:-/var/lib/cherrychic}"
BACKUP_DIR="${DEPLOY_BACKUP_DIR:-/var/backups/cherrychic}"
SERVICE_NAME="cherrychic"
HEALTH_URL="${DEPLOY_HEALTH_URL:-http://127.0.0.1:3000/health}"
HEALTH_RETRIES="${DEPLOY_HEALTH_RETRIES:-10}"
HEALTH_DELAY="${DEPLOY_HEALTH_DELAY:-1}"
SKIP_ROOT_CHECK="${DEPLOY_SKIP_ROOT_CHECK:-0}"
SKIP_CHOWN="${DEPLOY_SKIP_CHOWN:-0}"

ARG="${1:-}"
if [ -z "$ARG" ]; then
    echo "Usage:" >&2
    echo "  sudo bash $APP_DIR/current/deploy/deploy.sh /tmp/cherrychic-release.tar.gz" >&2
    echo "  sudo bash $APP_DIR/current/deploy/deploy.sh --rollback" >&2
    exit 1
fi

if [ "$SKIP_ROOT_CHECK" != "1" ] && [ "${EUID:-$(id -u)}" -ne 0 ]; then
    echo "ERROR: Please run this script with sudo (root privileges required for systemd/permissions)." >&2
    exit 1
fi

if [ ! -d "$APP_DIR" ]; then
    echo "ERROR: Application directory $APP_DIR does not exist." >&2
    exit 1
fi

if [ ! -f "$APP_DIR/.env" ]; then
    echo "ERROR: Missing $APP_DIR/.env. Configure production secrets before deploying." >&2
    exit 1
fi

read_env_var() {
    local key="$1"
    grep -E "^${key}=" "$APP_DIR/.env" | head -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" | tr -d '\r' || true
}

# -------------------------------------------------------------
# 1. STRICT ENVIRONMENT & DATABASE_PATH VALIDATION
# -------------------------------------------------------------
ENV_DB_PATH=$(read_env_var "DATABASE_PATH")
ENV_SITE_URL=$(read_env_var "SITE_URL")
ENV_AMZ_TAG=$(read_env_var "AMAZON_AFFILIATE_TAG")
ENV_ADMIN_TOKEN=$(read_env_var "ADMIN_TOKEN")

if [ -z "$ENV_SITE_URL" ] || [ -z "$ENV_AMZ_TAG" ]; then
    echo "ERROR: SITE_URL and AMAZON_AFFILIATE_TAG must be set in $APP_DIR/.env." >&2
    exit 1
fi

if [ -z "$ENV_ADMIN_TOKEN" ] || [ "$ENV_ADMIN_TOKEN" = "REPLACE_WITH_LONG_RANDOM_SECRET" ]; then
    echo "ERROR: ADMIN_TOKEN is missing or still set to the placeholder value in $APP_DIR/.env." >&2
    exit 1
fi

if [ -z "$ENV_DB_PATH" ]; then
    echo "ERROR: DATABASE_PATH must be explicitly set in $APP_DIR/.env (expected $DB_DIR/cherrychic.sqlite)." >&2
    exit 1
fi

if [[ "$ENV_DB_PATH" != /* ]]; then
    echo "ERROR: DATABASE_PATH must be an absolute path: $ENV_DB_PATH" >&2
    exit 1
fi

if [[ "$ENV_DB_PATH" =~ (^|/)\.\.(/|$) ]] || [[ "$ENV_DB_PATH" == *\\* ]]; then
    echo "ERROR: DATABASE_PATH contains forbidden traversal or backslash characters: $ENV_DB_PATH" >&2
    exit 1
fi

DB_PARENT_RAW=$(dirname "$ENV_DB_PATH")
if [ -L "$ENV_DB_PATH" ] || [ -L "$DB_PARENT_RAW" ]; then
    echo "ERROR: DATABASE_PATH and its parent directory must not be symlinks: $ENV_DB_PATH" >&2
    exit 1
fi

if [ ! -d "$DB_PARENT_RAW" ]; then
    echo "ERROR: Database parent directory does not exist: $DB_PARENT_RAW" >&2
    exit 1
fi

APP_DIR_REAL=$(readlink -f "$APP_DIR")
EXPECTED_DB_DIR_REAL=$(readlink -f "$DB_DIR")
DB_PARENT_REAL=$(readlink -f "$DB_PARENT_RAW")
DB_REAL="${DB_PARENT_REAL}/$(basename "$ENV_DB_PATH")"

if [ "$DB_REAL" = "$APP_DIR_REAL" ] || [[ "$DB_REAL" == "$APP_DIR_REAL/"* ]]; then
    echo "ERROR: DATABASE_PATH resolves inside $APP_DIR_REAL ($DB_REAL). Must be at $EXPECTED_DB_DIR_REAL/cherrychic.sqlite." >&2
    exit 1
fi

if [ "$DB_REAL" != "${EXPECTED_DB_DIR_REAL}/cherrychic.sqlite" ]; then
    echo "ERROR: DATABASE_PATH ($DB_REAL) must resolve strictly to ${EXPECTED_DB_DIR_REAL}/cherrychic.sqlite." >&2
    exit 1
fi

if [ ! -f "$DB_REAL" ]; then
    echo "ERROR: Production database not found at $DB_REAL." >&2
    echo "Initialize or migrate ${EXPECTED_DB_DIR_REAL}/cherrychic.sqlite separately before deploying." >&2
    exit 1
fi

if [ ! -w "$DB_PARENT_REAL" ]; then
    echo "ERROR: Database parent directory is not writable: $DB_PARENT_REAL" >&2
    exit 1
fi

DB_FILE="$DB_REAL"

# -------------------------------------------------------------
# 2. HELPER FUNCTIONS (ARCHIVE INSPECTION, ATOMIC SWITCH, HEALTH)
# -------------------------------------------------------------
validate_archive_safety() {
    local archive="$1"
    if [ ! -f "$archive" ]; then
        echo "ERROR: Archive not found: $archive" >&2
        return 1
    fi

    local verbose_list
    verbose_list=$(tar -tzvf "$archive")
    if [ -z "$verbose_list" ]; then
        echo "ERROR: Archive is empty: $archive" >&2
        return 1
    fi

    # Reject symlinks (l), hard links (h), FIFOs (p), devices (b/c), or anything not regular file (-) / dir (d)
    while IFS= read -r line; do
        [ -z "$line" ] && continue
        local mode="${line%% *}"
        local first_char="${mode:0:1}"
        if [ "$first_char" != "-" ] && [ "$first_char" != "d" ]; then
            echo "ERROR: Archive contains unsafe entry type ($mode): $line" >&2
            return 1
        fi
        if [[ "$line" == *" -> "* ]] || [[ "$line" == *" link to "* ]]; then
            echo "ERROR: Archive contains link target indicator: $line" >&2
            return 1
        fi
    done <<< "$verbose_list"

    local entry_list
    entry_list=$(tar -tzf "$archive")
    while IFS= read -r entry; do
        [ -z "$entry" ] && continue

        # Reject absolute paths, backslashes, or '..' traversal
        if [[ "$entry" == /* ]] || [[ "$entry" == *\\* ]] || [[ "$entry" =~ (^|/)\.\.(/|$) ]]; then
            echo "ERROR: Archive contains unsafe path: $entry" >&2
            return 1
        fi

        local norm="${entry#./}"
        norm="${norm%/}"
        [ -z "$norm" ] && norm="."

        # Explicitly reject databases, backups, secrets, or dev-only directories
        if [[ "$norm" =~ (^|/).*\.sqlite([-.].*)?$ ]] || \
           [[ "$norm" =~ (^|/).*\.db([-.].*)?$ ]] || \
           [[ "$norm" == "db.json" ]] || [[ "$norm" == */db.json ]] || \
           [[ "$norm" == .env* ]] || [[ "$norm" == */.env* ]] || \
           [[ "$norm" == "data" ]] || [[ "$norm" == data/* ]] || \
           [[ "$norm" == "src" ]] || [[ "$norm" == src/* ]] || \
           [[ "$norm" == "tests" ]] || [[ "$norm" == tests/* ]] || \
           [[ "$norm" == "node_modules" ]] || [[ "$norm" == node_modules/* ]]; then
            echo "ERROR: Archive contains forbidden database, secret, or dev path: $entry" >&2
            return 1
        fi

        # Allowlist strictly expected release paths
        case "$norm" in
            .|package.json|package-lock.json|dist|dist/server.mjs|views|views/*|public|public/*|scripts|scripts/*|deploy|deploy/*)
                ;;
            *)
                echo "ERROR: Archive contains unexpected path outside allowlist: $entry" >&2
                return 1
                ;;
        esac
    done <<< "$entry_list"
}

switch_current_release() {
    local target_dir="$1"
    if [ ! -d "$target_dir" ] || [ ! -f "$target_dir/dist/server.mjs" ]; then
        echo "ERROR: Invalid release directory for switch: $target_dir" >&2
        return 1
    fi

    ln -sfn "$target_dir" "$APP_DIR/.current.next"
    if [ -L "$APP_DIR/current" ] || [ ! -e "$APP_DIR/current" ]; then
        mv -Tf "$APP_DIR/.current.next" "$APP_DIR/current"
    else
        # Fallback for environments without native directory symlinks
        rm -rf "$APP_DIR/.current.prev"
        mv "$APP_DIR/current" "$APP_DIR/.current.prev"
        mv "$APP_DIR/.current.next" "$APP_DIR/current"
        rm -rf "$APP_DIR/.current.prev"
    fi
    printf '%s\n' "$target_dir" > "$APP_DIR/.current_release"
}

get_active_release() {
    if [ -L "$APP_DIR/current" ]; then
        readlink -f "$APP_DIR/current"
    elif [ -f "$APP_DIR/.current_release" ]; then
        cat "$APP_DIR/.current_release"
    elif [ -d "$APP_DIR/current" ]; then
        readlink -f "$APP_DIR/current"
    fi
}

restart_and_verify() {
    if command -v nginx >/dev/null 2>&1; then
        nginx -t || return 1
    fi

    systemctl daemon-reload || return 1
    systemctl restart "$SERVICE_NAME" || return 1

    if command -v nginx >/dev/null 2>&1; then
        systemctl reload nginx || return 1
    fi

    local ok=0
    local i
    for i in $(seq 1 "$HEALTH_RETRIES"); do
        local body
        body=$(curl -sS "$HEALTH_URL" || true)
        if echo "$body" | grep -q '"status":"ok"'; then
            echo "[CherryChic] Health check passed: $body"
            ok=1
            break
        fi
        sleep "$HEALTH_DELAY"
    done

    [ "$ok" -eq 1 ]
}

enforce_db_permissions() {
    if [ "$SKIP_CHOWN" != "1" ]; then
        chown -R www-data:www-data "$DB_PARENT_REAL"
        chown www-data:www-data "$APP_DIR/.env"
    fi
    chmod 750 "$DB_PARENT_REAL"
    chmod 640 "${DB_FILE}"* 2>/dev/null || true
    chmod 600 "$APP_DIR/.env"
}

# -------------------------------------------------------------
# 3. PRE-ACTION ONLINE SQLITE HOT BACKUP & READ-ONLY CHECK
# -------------------------------------------------------------
mkdir -p "$BACKUP_DIR" "$APP_DIR/releases"

TS=$(date +%Y%m%d_%H%M%S)
PRE_BACKUP="$BACKUP_DIR/cherrychic_predeploy_${TS}.sqlite"
echo "[CherryChic] Creating pre-action SQLite hot backup..."
sqlite3 "$DB_FILE" ".backup '$PRE_BACKUP'"
INTEGRITY=$(sqlite3 "$PRE_BACKUP" "PRAGMA integrity_check;")
if [ "$INTEGRITY" != "ok" ]; then
    echo "ERROR: Backup integrity check failed ($INTEGRITY). Aborting." >&2
    rm -f "$PRE_BACKUP"
    exit 1
fi
gzip -f "$PRE_BACKUP"
find "$BACKUP_DIR" -type f -name "cherrychic_predeploy_*.sqlite.gz" -mtime +30 -delete

DB_CHECK=$(sqlite3 -readonly "$DB_FILE" "PRAGMA integrity_check;")
if [ "$DB_CHECK" != "ok" ]; then
    echo "ERROR: Production database integrity check failed ($DB_CHECK). Aborting." >&2
    exit 1
fi

# -------------------------------------------------------------
# 4. EXPLICIT ROLLBACK MODE (--rollback)
# -------------------------------------------------------------
if [ "$ARG" = "--rollback" ]; then
    CURRENT_RELEASE=$(get_active_release || true)
    ROLLBACK_TARGET=""
    if [ -f "$APP_DIR/.previous_release" ]; then
        ROLLBACK_TARGET=$(cat "$APP_DIR/.previous_release")
    fi

    if [ -z "$ROLLBACK_TARGET" ] || [ ! -d "$ROLLBACK_TARGET" ] || [ "$ROLLBACK_TARGET" = "$CURRENT_RELEASE" ]; then
        # Fallback: pick newest release dir other than current
        for cand in $(ls -1dt "$APP_DIR/releases"/* 2>/dev/null || true); do
            [ -d "$cand" ] || continue
            if [ "$cand" != "$CURRENT_RELEASE" ] && [ -f "$cand/dist/server.mjs" ]; then
                ROLLBACK_TARGET="$cand"
                break
            fi
        done
    fi

    if [ -z "$ROLLBACK_TARGET" ] || [ ! -d "$ROLLBACK_TARGET" ] || [ ! -f "$ROLLBACK_TARGET/dist/server.mjs" ]; then
        echo "ERROR: No valid previous release found under $APP_DIR/releases/ to roll back to." >&2
        exit 1
    fi

    echo "[CherryChic] Rolling back current -> $ROLLBACK_TARGET (preserving .env and $DB_FILE)..."
    switch_current_release "$ROLLBACK_TARGET"
    if [ -n "$CURRENT_RELEASE" ] && [ -d "$CURRENT_RELEASE" ]; then
        printf '%s\n' "$CURRENT_RELEASE" > "$APP_DIR/.previous_release"
    fi
    enforce_db_permissions

    if ! restart_and_verify; then
        echo "ERROR: Rollback health check failed!" >&2
        journalctl -u "$SERVICE_NAME" -n 30 --no-pager >&2 || true
        exit 1
    fi

    echo "[CherryChic] Rollback completed successfully."
    exit 0
fi

# -------------------------------------------------------------
# 5. VALIDATE, EXTRACT & BUILD PROD DEPS IN STAGING
# -------------------------------------------------------------
echo "[CherryChic] Inspecting archive safety before extraction: $ARG"
validate_archive_safety "$ARG"

STAGE_DIR=$(mktemp -d /tmp/cherrychic-stage-XXXXXX)
trap 'rm -rf "$STAGE_DIR"' EXIT

tar --no-same-owner --no-same-permissions -xzf "$ARG" -C "$STAGE_DIR"

if find "$STAGE_DIR" -type l | grep -q .; then
    echo "ERROR: Symlink found after extraction in $STAGE_DIR. Aborting." >&2
    exit 1
fi

for req in "dist/server.mjs" "package.json" "package-lock.json" "views" "public" "scripts" "deploy"; do
    if [ ! -e "$STAGE_DIR/$req" ]; then
        echo "ERROR: Archive missing required release path: $req" >&2
        exit 1
    fi
done

echo "[CherryChic] Installing production-only npm dependencies in staging (--omit=dev)..."
cd "$STAGE_DIR"
npm ci --omit=dev --no-audit --no-fund

RELEASE_ID="${TS}_$$"
NEW_RELEASE="$APP_DIR/releases/$RELEASE_ID"
mv "$STAGE_DIR" "$NEW_RELEASE"
trap - EXIT

if [ "$SKIP_CHOWN" != "1" ]; then
    chown -R root:www-data "$NEW_RELEASE"
fi
chmod -R u=rwX,g=rX,o= "$NEW_RELEASE"
chmod +x "$NEW_RELEASE/deploy/deploy.sh" "$NEW_RELEASE/deploy/backup-sqlite.sh" "$NEW_RELEASE/deploy/verify-staging.sh"

# -------------------------------------------------------------
# 6. ATOMIC SWITCH & AUTO-ROLLBACK ON FAILURE
# -------------------------------------------------------------
PREV_RELEASE=$(get_active_release || true)
echo "[CherryChic] Switching current -> $NEW_RELEASE..."
switch_current_release "$NEW_RELEASE"
enforce_db_permissions

if ! restart_and_verify; then
    echo "ERROR: Deployment failed validation or /health check!" >&2
    if [ -n "$PREV_RELEASE" ] && [ -d "$PREV_RELEASE" ] && [ "$PREV_RELEASE" != "$NEW_RELEASE" ]; then
        echo "[CherryChic] Auto-rolling back current -> $PREV_RELEASE..." >&2
        switch_current_release "$PREV_RELEASE"
        if restart_and_verify; then
            echo "[CherryChic] Auto-rollback succeeded; previous release restored." >&2
        else
            echo "CRITICAL: Auto-rollback also failed /health check!" >&2
        fi
    fi
    journalctl -u "$SERVICE_NAME" -n 30 --no-pager >&2 || true
    exit 1
fi

if [ -n "$PREV_RELEASE" ] && [ -d "$PREV_RELEASE" ] && [ "$PREV_RELEASE" != "$NEW_RELEASE" ]; then
    printf '%s\n' "$PREV_RELEASE" > "$APP_DIR/.previous_release"
fi

# Retain newest 5 releases (never removing current or previous)
KEEP_COUNT=0
for old_rel in $(ls -1dt "$APP_DIR/releases"/* 2>/dev/null || true); do
    [ -d "$old_rel" ] || continue
    KEEP_COUNT=$((KEEP_COUNT + 1))
    if [ "$KEEP_COUNT" -gt 5 ] && [ "$old_rel" != "$NEW_RELEASE" ] && [ "$old_rel" != "$PREV_RELEASE" ]; then
        rm -rf "$old_rel"
    fi
done

echo "[CherryChic] Deployment completed successfully (active: $NEW_RELEASE)."
