#!/usr/bin/env bash
# CherryChic Lab - Staging & Production Endpoint Verification Script
# Usage:
#   bash deploy/verify-staging.sh http://<ORACLE_PUBLIC_IP>
#   bash deploy/verify-staging.sh http://127.0.0.1:3000 --test-writes
set -euo pipefail

BASE_URL="${1:-http://127.0.0.1:3000}"
BASE_URL="${BASE_URL%/}"
TEST_WRITES="${2:-}"

ADMIN_TOKEN_VAL="${ADMIN_TOKEN:-}"
if [ -z "$ADMIN_TOKEN_VAL" ] && [ -f "/var/www/cherrychic/.env" ]; then
    ADMIN_TOKEN_VAL=$(grep -E '^ADMIN_TOKEN=' /var/www/cherrychic/.env | head -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" || true)
fi

pass() { echo "  [PASS] $1"; }
fail() { echo "  [FAIL] $1" >&2; exit 1; }

check_status() {
    local path="$1"
    local expected="$2"
    local code
    code=$(curl -sS -o /dev/null -w "%{http_code}" "${BASE_URL}${path}")
    if [ "$code" = "$expected" ]; then
        pass "GET ${path} -> HTTP ${code}"
    else
        fail "GET ${path} -> expected HTTP ${expected}, got ${code}"
    fi
}

echo "[CherryChic] Verifying deployment at ${BASE_URL}..."

echo "1) Health check"
HEALTH_BODY=$(curl -sS -w "\n%{http_code}" "${BASE_URL}/health")
HEALTH_CODE=$(echo "$HEALTH_BODY" | tail -n1)
HEALTH_JSON=$(echo "$HEALTH_BODY" | sed '$d')
if [ "$HEALTH_CODE" = "200" ] && echo "$HEALTH_JSON" | grep -q '"status":"ok"'; then
    pass "/health -> 200 (${HEALTH_JSON})"
else
    fail "/health -> HTTP ${HEALTH_CODE}: ${HEALTH_JSON}"
fi

echo "2) SSR pages"
for route in \
    "/" \
    "/dupes" \
    "/perfumes" \
    "/guides" \
    "/guides/best-charlotte-tilbury-mac-lipstick-dupes-india" \
    "/routine-checker" \
    "/shade-finder" \
    "/about" \
    "/privacy" \
    "/dupe/charlotte-tilbury-pillow-talk-dupe" \
    "/perfume-clone/baccarat-rouge-540-clone-club-de-nuit-untold" \
    "/robots.txt" \
    "/sitemap.xml"
do
    check_status "$route" "200"
done

echo "3) Static assets"
for asset in "/images/editorial/serums.jpg" "/favicon.svg" "/og-card.jpg"; do
    check_status "$asset" "200"
done

echo "4) Blocked internal files (must return 403 or 404)"
for blocked in "/.env" "/data/cherrychic.sqlite" "/dist/server.mjs" "/package.json"; do
    code=$(curl -sS -o /dev/null -w "%{http_code}" "${BASE_URL}${blocked}")
    if [ "$code" = "403" ] || [ "$code" = "404" ]; then
        pass "GET ${blocked} -> blocked (${code})"
    else
        fail "GET ${blocked} -> expected 403/404, got ${code}"
    fi
done

echo "5) Routine checker API (read-only evaluation)"
ROUTINE_RESP=$(curl -sS -X POST "${BASE_URL}/api/check-routine" \
    -H "Content-Type: application/json" \
    -d '{"ingredient_slugs":["retinol","glycolic-acid"]}')
if echo "$ROUTINE_RESP" | grep -q '"is_safe":false'; then
    pass "POST /api/check-routine detected Retinol + AHA clash"
else
    fail "POST /api/check-routine unexpected response: ${ROUTINE_RESP}"
fi

echo "6) Admin authentication enforcement"
UNAUTH_INSIGHTS=$(curl -sS -o /dev/null -w "%{http_code}" "${BASE_URL}/insights")
if [ "$UNAUTH_INSIGHTS" = "401" ] || [ "$UNAUTH_INSIGHTS" = "503" ]; then
    pass "GET /insights without auth blocked (${UNAUTH_INSIGHTS})"
else
    fail "GET /insights without auth returned ${UNAUTH_INSIGHTS}"
fi

UNAUTH_API=$(curl -sS -o /dev/null -w "%{http_code}" -X POST "${BASE_URL}/api/admin/asin" \
    -H "Content-Type: application/json" -d '{"product_id":2,"asin":"B08MVD6T8V"}')
if [ "$UNAUTH_API" = "401" ] || [ "$UNAUTH_API" = "403" ]; then
    pass "POST /api/admin/asin without auth blocked (${UNAUTH_API})"
else
    fail "POST /api/admin/asin without auth returned ${UNAUTH_API}"
fi

if [ -n "$ADMIN_TOKEN_VAL" ]; then
    AUTH_INSIGHTS=$(curl -sS -o /dev/null -w "%{http_code}" -u "admin:${ADMIN_TOKEN_VAL}" "${BASE_URL}/insights")
    if [ "$AUTH_INSIGHTS" = "200" ]; then
        pass "GET /insights with ADMIN_TOKEN -> 200"
    else
        fail "GET /insights with ADMIN_TOKEN -> expected 200, got ${AUTH_INSIGHTS}"
    fi
else
    echo "  [SKIP] ADMIN_TOKEN not provided; skipped authenticated /insights check"
fi

if [ "$TEST_WRITES" = "--test-writes" ]; then
    echo "7) Database write & affiliate redirect tests (--test-writes)"
    REQ_RESP=$(curl -sS -X POST "${BASE_URL}/api/request-dupe" \
        -H "Content-Type: application/json" \
        -d '{"product_name":"Staging Verification Probe","category":"skincare"}')
    if echo "$REQ_RESP" | grep -q '"success":true'; then
        pass "POST /api/request-dupe persisted test request"
    else
        fail "POST /api/request-dupe failed: ${REQ_RESP}"
    fi

    BUY_LOC=$(curl -sS -o /dev/null -D - "${BASE_URL}/buy?store=amazon&q=Minimalist&asin=B08MVD6T8V" | grep -i '^location:' | tr -d '\r')
    if echo "$BUY_LOC" | grep -q 'amazon.in/dp/B08MVD6T8V'; then
        pass "GET /buy (Amazon ASIN) -> ${BUY_LOC}"
    else
        fail "GET /buy (Amazon ASIN) unexpected redirect: ${BUY_LOC}"
    fi

    NYKAA_LOC=$(curl -sS -o /dev/null -D - "${BASE_URL}/buy.php?store=nykaa&q=Maybelline" | grep -i '^location:' | tr -d '\r')
    if echo "$NYKAA_LOC" | grep -q 'nykaa.com/search/result/'; then
        pass "GET /buy.php (Nykaa fallback) -> ${NYKAA_LOC}"
    else
        fail "GET /buy.php unexpected redirect: ${NYKAA_LOC}"
    fi
else
    echo "7) Skipped write tests (pass --test-writes to verify /api/request-dupe and /buy click logging)"
fi

echo "[CherryChic] All staging checks passed!"
