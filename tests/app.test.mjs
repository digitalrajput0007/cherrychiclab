import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import zlib from 'node:zlib';
import { CI_FIXTURE_COUNTS, createCiDatabase } from '../scripts/create-ci-database.mjs';

const ROOT = process.cwd();
const PROD_BUNDLE = path.join(ROOT, 'dist', 'server.mjs');
const TEST_PORT = 3847;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const ADMIN_TOKEN = 'test-admin-secret-token-12345';

let tempDir;
let tempDbPath;
let serverProc;

async function waitForServer(url, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server did not become healthy within ${timeoutMs}ms`);
}

describe('CherryChic Production Server & Database Audit Suite', () => {
  before(async () => {
    assert.ok(fs.existsSync(PROD_BUNDLE), 'dist/server.mjs must exist (run npm run build first)');

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cherrychic-test-'));
    tempDbPath = path.join(tempDir, 'cherrychic.sqlite');
    createCiDatabase(tempDbPath);

    serverProc = spawn(process.execPath, [PROD_BUNDLE], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: String(TEST_PORT),
        DATABASE_PATH: tempDbPath,
        SITE_URL: 'https://cherrychic.in',
        AMAZON_AFFILIATE_TAG: 'cherrychic01-21',
        CUELINKS_PUB_ID: '',
        ADMIN_TOKEN,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    await waitForServer(BASE_URL);
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise((resolve) => {
        serverProc.once('exit', resolve);
        setTimeout(resolve, 3000);
      });
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('SQLite database integrity, foreign keys, ASINs, and savings consistency', () => {
    const db = new DatabaseSync(tempDbPath, { readOnly: true });
    const integrity = db.prepare('PRAGMA integrity_check').all();
    assert.equal(integrity.length, 1);
    assert.equal(integrity[0].integrity_check, 'ok');

    const fk = db.prepare('PRAGMA foreign_key_check').all();
    assert.equal(fk.length, 0);

    assert.equal(Number(db.prepare('SELECT COUNT(*) AS c FROM products').get().c), CI_FIXTURE_COUNTS.products);
    assert.equal(Number(db.prepare('SELECT COUNT(*) AS c FROM dupes').get().c), CI_FIXTURE_COUNTS.dupes);
    assert.equal(Number(db.prepare('SELECT COUNT(*) AS c FROM ingredient_rules').get().c), CI_FIXTURE_COUNTS.ingredient_rules);
    assert.equal(Number(db.prepare('SELECT COUNT(*) AS c FROM shade_matches').get().c), CI_FIXTURE_COUNTS.shade_matches);
    assert.equal(
      Number(db.prepare("SELECT COUNT(*) AS c FROM products WHERE amazon_asin IS NOT NULL AND amazon_asin != ''").get().c),
      CI_FIXTURE_COUNTS.asins
    );

    const badSavings = db
      .prepare(`
        SELECT COUNT(*) AS c FROM dupes d
        JOIN products o ON d.original_product_id = o.id
        JOIN products u ON d.dupe_product_id = u.id
        WHERE d.savings_inr != MAX(0, o.mrp_inr - u.mrp_inr)
      `)
      .get();
    assert.equal(Number(badSavings.c), 0);
    db.close();
  });

  test('GET /health returns 200 with DB status and noindex', async () => {
    const res = await fetch(`${BASE_URL}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
    const json = await res.json();
    assert.equal(json.status, 'ok');
    assert.equal(json.db, 'ok');
    assert.equal(json.dupes, CI_FIXTURE_COUNTS.dupes);
  });

  test('Security headers are present and X-Powered-By is removed', async () => {
    const res = await fetch(`${BASE_URL}/`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  });

  test('All core SSR pages return 200 with canonical, viewport, and valid content', async () => {
    const pages = [
      { path: '/', mustInclude: ['CherryChic', 'viewport', 'https://cherrychic.in/', 'application/ld+json'] },
      { path: '/dupes', mustInclude: ['Skincare &amp; Makeup Dupe Directory', 'https://cherrychic.in/dupes'] },
      { path: '/perfumes', mustInclude: ['Indian Perfume Clone Finder', 'https://cherrychic.in/perfumes'] },
      { path: '/guides', mustInclude: ['Buying Guides', 'CollectionPage', 'https://cherrychic.in/guides'] },
      {
        path: '/guides/best-charlotte-tilbury-mac-lipstick-dupes-india',
        mustInclude: ['FAQPage', 'BreadcrumbList', 'Article'],
      },
      { path: '/routine-checker', mustInclude: ['Skincare Conflict & Fungal Acne Analyzer'] },
      { path: '/shade-finder', mustInclude: ['Cross-Brand Indian Shade Matcher', 'NC35'] },
      { path: '/about', mustInclude: ['How CherryChic Evaluates Beauty Dupes'] },
      { path: '/privacy', mustInclude: ['Amazon Associates Program'] },
      {
        path: '/dupe/charlotte-tilbury-pillow-talk-dupe',
        mustInclude: ['FAQPage', 'Product', 'BreadcrumbList', 'https://cherrychic.in/dupe/charlotte-tilbury-pillow-talk-dupe'],
      },
      {
        path: '/perfume-clone/baccarat-rouge-540-clone-club-de-nuit-untold',
        mustInclude: ['FAQPage', 'Product', 'https://cherrychic.in/perfume-clone/baccarat-rouge-540-clone-club-de-nuit-untold'],
      },
    ];

    for (const p of pages) {
      const res = await fetch(`${BASE_URL}${p.path}`);
      assert.equal(res.status, 200, `Expected 200 on ${p.path}`);
      const html = await res.text();
      for (const token of p.mustInclude) {
        assert.ok(html.includes(token), `Missing "${token}" on ${p.path}`);
      }
    }
  });

  test('Canonical redirects: trailing slashes, wrong dupe/perfume prefix, and smart search routing', async () => {
    const trail = await fetch(`${BASE_URL}/dupes/`, { redirect: 'manual' });
    assert.equal(trail.status, 301);
    assert.equal(trail.headers.get('location'), '/dupes');

    const wrongPrefix = await fetch(`${BASE_URL}/dupe/baccarat-rouge-540-clone-club-de-nuit-untold`, {
      redirect: 'manual',
    });
    assert.equal(wrongPrefix.status, 301);
    assert.equal(wrongPrefix.headers.get('location'), '/perfume-clone/baccarat-rouge-540-clone-club-de-nuit-untold');

    const crossSearch = await fetch(`${BASE_URL}/dupes?q=Baccarat`, { redirect: 'manual' });
    assert.equal(crossSearch.status, 302);
    assert.equal(crossSearch.headers.get('location'), '/perfumes?q=Baccarat');
  });

  test('SEO endpoints: /robots.txt and dynamic /sitemap.xml', async () => {
    const robots = await fetch(`${BASE_URL}/robots.txt`);
    assert.equal(robots.status, 200);
    const robotsTxt = await robots.text();
    assert.ok(robotsTxt.includes('Disallow: /insights'));
    assert.ok(robotsTxt.includes('Sitemap: https://cherrychic.in/sitemap.xml'));

    const sitemap = await fetch(`${BASE_URL}/sitemap.xml`);
    assert.equal(sitemap.status, 200);
    const xml = await sitemap.text();
    assert.ok(xml.includes('https://cherrychic.in/guides'));
    assert.ok(xml.includes('https://cherrychic.in/guides/best-charlotte-tilbury-mac-lipstick-dupes-india'));
    assert.ok(xml.includes('https://cherrychic.in/dupe/charlotte-tilbury-pillow-talk-dupe'));
    assert.ok(xml.includes('https://cherrychic.in/perfume-clone/baccarat-rouge-540-clone-club-de-nuit-untold'));
  });

  test('404 handling emits noindex and does not reflect arbitrary path in canonical', async () => {
    const res = await fetch(`${BASE_URL}/nonexistent-path-12345`);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
    const html = await res.text();
    assert.ok(html.includes('content="noindex, nofollow"'));
    assert.ok(!html.includes('<link rel="canonical"'));
    assert.ok(!html.includes('nonexistent-path-12345'));
  });

  test('Static assets load and internal files are inaccessible', async () => {
    const assets = [
      '/favicon.svg',
      '/logo.svg',
      '/og-card.jpg',
      '/images/editorial/serums.jpg',
      '/images/editorial/lipsticks.jpg',
      '/images/editorial/perfume-oud.jpg',
      '/images/editorial/perfume-summer.jpg',
      '/images/editorial/sunscreen.jpg',
      '/images/editorial/authenticity-lab.jpg',
    ];
    for (const asset of assets) {
      const res = await fetch(`${BASE_URL}${asset}`);
      assert.equal(res.status, 200, `Expected 200 for static asset ${asset}`);
    }

    for (const blocked of ['/.env', '/.env.example', '/data/cherrychic.sqlite', '/server.ts', '/package.json']) {
      const res = await fetch(`${BASE_URL}${blocked}`);
      assert.equal(res.status, 404, `Internal file ${blocked} must not be served`);
    }
  });

  test('Routine checker API detects clashes, fungal triggers, and safe routines', async () => {
    const clashRes = await fetch(`${BASE_URL}/api/check-routine`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ingredient_slugs: ['retinol', 'glycolic-acid'] }),
    });
    assert.equal(clashRes.status, 200);
    const clashJson = await clashRes.json();
    assert.equal(clashJson.is_safe, false);
    assert.ok(clashJson.clashes.length > 0);

    const fungalRes = await fetch(`${BASE_URL}/api/check-routine`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ingredient_slugs: ['coconut-oil'] }),
    });
    assert.equal(fungalRes.status, 200);
    const fungalJson = await fungalRes.json();
    assert.equal(fungalJson.is_safe, false);
    assert.equal(fungalJson.fungal_triggers.length, 1);
    assert.equal(fungalJson.max_comedogenic, 4);

    const safeRes = await fetch(`${BASE_URL}/api/check-routine`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ingredient_slugs: ['hyaluronic-acid', 'niacinamide'] }),
    });
    assert.equal(safeRes.status, 200);
    const safeJson = await safeRes.json();
    assert.equal(safeJson.is_safe, true);
    assert.equal(safeJson.clashes.length, 0);
  });

  test('Malformed JSON returns clean 400 JSON without stack trace', async () => {
    const res = await fetch(`${BASE_URL}/api/request-dupe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.success, false);
  });

  test('Affiliate redirect /buy & /buy.php allowlist stores, validate inputs, prevent open redirects/probes, and persist clean clicks', async () => {
    const validRequests = [
      {
        url: `${BASE_URL}/buy.php?store=amazon&q=Minimalist&asin=B08MVD6T8V`,
        expectedLocation: 'https://www.amazon.in/dp/B08MVD6T8V?tag=cherrychic01-21&linkCode=ogi&th=1&psc=1',
      },
      {
        url: `${BASE_URL}/buy?store=amazon&q=${encodeURIComponent("Paula's Choice 2% BHA Liquid Exfoliant")}`,
        expectedPrefix: 'https://www.amazon.in/s?k=',
      },
      {
        url: `${BASE_URL}/buy?store=nykaa&q=${encodeURIComponent('Maybelline 660 Touch of Spice')}`,
        expectedPrefix: 'https://www.nykaa.com/search/result/?q=',
      },
      {
        url: `${BASE_URL}/buy?store=myntra&q=${encodeURIComponent('Blue Heaven Silk & Stain Gloss Lip Tint - Soft Rose')}`,
        expectedPrefix: 'https://www.myntra.com/',
      },
      {
        url: `${BASE_URL}/buy?store=tira&q=${encodeURIComponent('Dot & Key Barrier Repair Cream')}`,
        expectedPrefix: 'https://www.tirabeauty.com/search?q=',
      },
      {
        url: `${BASE_URL}/buy?store=purplle&q=${encodeURIComponent('Lakme 9 to 5 Primer')}`,
        expectedPrefix: 'https://www.purplle.com/search?q=',
      },
      {
        url: `${BASE_URL}/buy?store=zara&q=${encodeURIComponent('Zara Rose Gourmand EDP')}`,
        expectedPrefix: 'https://www.zara.com/in/en/search?searchTerm=',
      },
    ];

    for (const reqCase of validRequests) {
      const res = await fetch(reqCase.url, { redirect: 'manual' });
      assert.equal(res.status, 302, `Expected 302 for ${reqCase.url}`);
      const location = res.headers.get('location') || '';
      if (reqCase.expectedLocation) {
        assert.equal(location, reqCase.expectedLocation);
      } else {
        assert.ok(location.startsWith(reqCase.expectedPrefix), `Unexpected redirect ${location}`);
      }
      assert.ok(location.startsWith('https://'));
      assert.ok((res.headers.get('cache-control') || '').includes('no-store'));
      assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
    }

    const blockedUrls = [
      `${BASE_URL}/buy?store=https://evil.example&q=test`,
      `${BASE_URL}/buy?store=//evil.com&q=test`,
      `${BASE_URL}/buy?store=invalidretailer&q=test`,
      `${BASE_URL}/buy?store=amazon&q=`,
      `${BASE_URL}/buy?store=amazon&q=Minimalist&asin=BAD_ASIN`,
      `${BASE_URL}/buy?store=amazon&q=first&q=second`,
      `${BASE_URL}/buy?store=amazon&q=${encodeURIComponent('A'.repeat(181))}`,
      `${BASE_URL}/buy?store=nykaa&q=${encodeURIComponent("Blue Heaven Silk & Stain Gloss Lip Tint - Soft Rose' ORDER BY 100--")}`,
      `${BASE_URL}/buy?store=nykaa&q=${encodeURIComponent('Maybelline UNION ALL SELECT NULL,NULL--')}`,
      `${BASE_URL}/buy?store=amazon&q=${encodeURIComponent('0x616263646566')}`,
      `${BASE_URL}/buy?store=amazon&q=${encodeURIComponent("' OR 1=1--")}`,
      `${BASE_URL}/buy?store=amazon&q=${encodeURIComponent('test PG_SLEEP(5)')}`,
      `${BASE_URL}/buy?store=nykaa&q=${encodeURIComponent('<script>alert(1)</script> Lip Tint')}`,
    ];

    for (const badUrl of blockedUrls) {
      const res = await fetch(badUrl, { redirect: 'manual' });
      assert.equal(res.status, 400, `Expected 400 for blocked request ${badUrl}`);
      assert.ok((res.headers.get('cache-control') || '').includes('no-store'));
      assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
      const body = await res.json();
      assert.equal(body.success, false);
      assert.ok(typeof body.message === 'string' && body.message.length > 0);
    }

    const db = new DatabaseSync(tempDbPath, { readOnly: true });
    const count = Number(db.prepare('SELECT COUNT(*) AS c FROM affiliate_clicks').get().c);
    db.close();
    assert.equal(count, CI_FIXTURE_COUNTS.affiliate_clicks + validRequests.length);
  });

  test('Affiliate redirect endpoints enforce rate limits without logging excess requests', async () => {
    const rateTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cherrychic-rate-test-'));
    const rateDbPath = path.join(rateTempDir, 'test.sqlite');
    createCiDatabase(rateDbPath);

    const ratePort = 3848;
    const rateBaseUrl = `http://127.0.0.1:${ratePort}`;
    const child = spawn(process.execPath, [PROD_BUNDLE], {
      cwd: ROOT,
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(ratePort),
        NODE_ENV: 'production',
        DATABASE_PATH: rateDbPath,
        AFFILIATE_RATE_LIMIT_MAX: '3',
        ADMIN_TOKEN,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    try {
      await waitForServer(rateBaseUrl);
      for (let i = 0; i < 3; i += 1) {
        const res = await fetch(`${rateBaseUrl}/buy?store=nykaa&q=Maybelline%20Lipstick`, {
          redirect: 'manual',
        });
        assert.equal(res.status, 302);
      }
      const limited = await fetch(`${rateBaseUrl}/buy.php?store=nykaa&q=Maybelline%20Lipstick`, {
        redirect: 'manual',
      });
      assert.equal(limited.status, 429);
      assert.ok(limited.headers.get('retry-after'));
      const body = await limited.json();
      assert.equal(body.success, false);
      assert.ok(typeof body.message === 'string' && body.message.length > 0);
    } finally {
      child.kill('SIGTERM');
      await new Promise((resolve) => child.once('exit', resolve));
      fs.rmSync(rateTempDir, { recursive: true, force: true });
    }
  });

  test('Insights dashboard filters historical SQLi probes non-destructively, escapes XSS, and handles long queries', async () => {
    const insightsTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cherrychic-insights-test-'));
    const insightsDbPath = path.join(insightsTempDir, 'insights.sqlite');
    createCiDatabase(insightsDbPath);

    const longCleanQuery = 'Rare Beauty Soft Pinch Liquid Blush Longwear Radiant Finish Sample Pack '.repeat(2).trim();
    assert.ok(longCleanQuery.length >= 130 && longCleanQuery.length <= 180);
    const xssPayload = '<script>alert(1)</script> Lip Tint';
    const benignAngleQuery = 'Loreal <Hydra> & Glow Serum';

    const db = new DatabaseSync(insightsDbPath);
    const insertClick = db.prepare(
      'INSERT INTO affiliate_clicks (store, query, clicked_at) VALUES (?, ?, ?)'
    );
    insertClick.run('nykaa', "Blue Heaven Silk & Stain Gloss Lip Tint - Soft Rose' ORDER BY 100--", '2026-04-01 10:00:00');
    insertClick.run('nykaa', 'Test UNION ALL SELECT NULL,NULL--', '2026-04-01 10:01:00');
    insertClick.run('amazon', '0x616263646566', '2026-04-01 10:02:00');
    insertClick.run('badstore', 'legit query bad store', '2026-04-01 10:03:00');
    insertClick.run('nykaa', longCleanQuery, '2026-04-01 10:04:00');
    insertClick.run('amazon', xssPayload, '2026-04-01 10:05:00');
    insertClick.run('tira', benignAngleQuery, '2026-04-01 10:06:00');
    const totalRawRowsBefore = Number(db.prepare('SELECT COUNT(*) AS c FROM affiliate_clicks').get().c);
    db.close();

    const insightsPort = 3849;
    const insightsBaseUrl = `http://127.0.0.1:${insightsPort}`;
    const child = spawn(process.execPath, [PROD_BUNDLE], {
      cwd: ROOT,
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(insightsPort),
        NODE_ENV: 'production',
        DATABASE_PATH: insightsDbPath,
        ADMIN_TOKEN,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    try {
      await waitForServer(insightsBaseUrl);
      const basicCreds = Buffer.from(`admin:${ADMIN_TOKEN}`).toString('base64');
      const res = await fetch(`${insightsBaseUrl}/insights`, {
        headers: { Authorization: `Basic ${basicCreds}` },
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const html = await res.text();

      assert.ok(!html.includes('ORDER BY 100--'), 'ORDER BY SQLi probe should be filtered from dashboard');
      assert.ok(!html.includes('UNION ALL SELECT'), 'UNION SQLi probe should be filtered from dashboard');
      assert.ok(!html.includes('0x616263646566'), 'Hex probe should be filtered from dashboard');
      assert.ok(!html.includes('badstore'), 'Invalid store rows should be filtered from dashboard');
      assert.ok(!html.includes('<script>alert(1)</script>'), 'Raw <script> tag must not appear unescaped');
      assert.ok(!html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'XSS probe should be excluded from analytics');
      assert.ok(!html.includes('<Hydra>'), 'Angle brackets in legitimate query must be HTML-escaped');
      assert.ok(html.includes('&lt;Hydra&gt;'), 'Escaped angle bracket text should display safely');
      assert.ok(html.includes(longCleanQuery), 'Long legitimate query should render cleanly');
      assert.ok(html.includes('filtered') || html.includes('malformed') || html.includes('probe'));
      assert.ok(html.includes('Recent Clean Click Log'));
      assert.ok(html.includes('Recent Reader Dupe Requests'));

      const dbAfter = new DatabaseSync(insightsDbPath, { readOnly: true });
      const totalRawRowsAfter = Number(dbAfter.prepare('SELECT COUNT(*) AS c FROM affiliate_clicks').get().c);
      dbAfter.close();
      assert.equal(totalRawRowsAfter, totalRawRowsBefore, 'Historical DB rows must remain untouched');
    } finally {
      child.kill('SIGTERM');
      await new Promise((resolve) => child.once('exit', resolve));
      fs.rmSync(insightsTempDir, { recursive: true, force: true });
    }
  });

  test('Admin routes (/insights and /api/admin/asin) enforce authentication', async () => {
    const unauthView = await fetch(`${BASE_URL}/insights`);
    assert.equal(unauthView.status, 401);
    assert.equal(unauthView.headers.get('cache-control'), 'no-store');

    const unauthApi = await fetch(`${BASE_URL}/api/admin/asin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_id: 2, asin: 'B08MVD6T8V' }),
    });
    assert.equal(unauthApi.status, 401);

    const basicCreds = Buffer.from(`admin:${ADMIN_TOKEN}`).toString('base64');
    const authView = await fetch(`${BASE_URL}/insights`, {
      headers: { Authorization: `Basic ${basicCreds}` },
    });
    assert.equal(authView.status, 200);
    const html = await authView.text();
    assert.ok(html.includes('Click Insights &amp; Amazon ASIN Manager'));

    const authApi = await fetch(`${BASE_URL}/api/admin/asin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_TOKEN}`,
      },
      body: JSON.stringify({ product_id: 2, asin: 'B08MVD6T8V' }),
    });
    assert.equal(authApi.status, 200);
    const json = await authApi.json();
    assert.equal(json.success, true);
    assert.equal(json.asin, 'B08MVD6T8V');
  });

  test('Product request endpoint validates input, blocks probes, and persists clean requests to SQLite', async () => {
    const bad = await fetch(`${BASE_URL}/api/request-dupe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_name: '', category: 'skincare' }),
    });
    assert.equal(bad.status, 400);

    const probe = await fetch(`${BASE_URL}/api/request-dupe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_name: "Rare Beauty' UNION ALL SELECT NULL--", category: 'makeup' }),
    });
    assert.equal(probe.status, 400);

    const good = await fetch(`${BASE_URL}/api/request-dupe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_name: 'Sol de Janeiro Cheirosa 62', category: 'perfume' }),
    });
    assert.equal(good.status, 200);
    const json = await good.json();
    assert.equal(json.success, true);

    const db = new DatabaseSync(tempDbPath, { readOnly: true });
    const count = Number(db.prepare('SELECT COUNT(*) AS c FROM product_requests').get().c);
    db.close();
    assert.equal(count, CI_FIXTURE_COUNTS.product_requests + 1); // initial fixture requests + 1 added above
  });

  test('compare-and-merge-db normalizes null/empty categories, prevents duplicate merges, and rejects FK errors', () => {
    const awsSnap = path.join(tempDir, 'aws-snap.sqlite');
    const oracleTarget = path.join(tempDir, 'oracle-target.sqlite');
    createCiDatabase(awsSnap);
    createCiDatabase(oracleTarget);

    // Simulate newer AWS activity including NULL, empty string, and whitespace-padded categories
    const awsDb = new DatabaseSync(awsSnap);
    awsDb
      .prepare('INSERT INTO product_requests (product_name, category, created_at) VALUES (?, ?, ?)')
      .run('AWS Prod Null Cat', null, '2026-12-06 12:00:00');
    awsDb
      .prepare('INSERT INTO product_requests (product_name, category, created_at) VALUES (?, ?, ?)')
      .run('AWS Prod Empty Cat', '   ', '2026-12-06 12:01:00');
    awsDb
      .prepare('INSERT INTO product_requests (product_name, category, created_at) VALUES (?, ?, ?)')
      .run('AWS Prod Case Cat', ' Skincare ', '2026-12-06 12:02:00');
    awsDb
      .prepare('INSERT INTO affiliate_clicks (store, query, clicked_at) VALUES (?, ?, ?)')
      .run('AMAZON ', 'AWS Prod Click Item', '2026-12-06 12:05:00');
    awsDb.close();

    const compareOut = execFileSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'compare-and-merge-db.mjs'), '--aws', awsSnap, '--target', oracleTarget, '--compare-only'],
      { encoding: 'utf8' }
    );
    assert.ok(compareOut.includes('=== Database Comparison Report ==='));

    const mergeOut = execFileSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'compare-and-merge-db.mjs'), '--aws', awsSnap, '--target', oracleTarget, '--merge'],
      { encoding: 'utf8' }
    );
    assert.ok(mergeOut.includes('added product_requests: 3'));
    assert.ok(mergeOut.includes('added affiliate_clicks: 1'));

    // Running merge a second time must insert 0 rows even for NULL/empty/whitespace categories
    const mergeAgain = execFileSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'compare-and-merge-db.mjs'), '--aws', awsSnap, '--target', oracleTarget, '--merge'],
      { encoding: 'utf8' }
    );
    assert.ok(mergeAgain.includes('added product_requests: 0'));
    assert.ok(mergeAgain.includes('added affiliate_clicks: 0'));

    // Verify FK error rejection: inject an orphan dupe row into a broken copy and verify merge aborts
    const brokenAws = path.join(tempDir, 'aws-broken-fk.sqlite');
    createCiDatabase(brokenAws);
    const brokenDb = new DatabaseSync(brokenAws);
    brokenDb.exec('PRAGMA foreign_keys = OFF;');
    brokenDb
      .prepare('INSERT INTO dupes (slug, original_product_id, dupe_product_id, match_score, savings_inr) VALUES (?, ?, ?, ?, ?)')
      .run('orphan-fk-test', 999999, 999998, 90, 100);
    brokenDb.close();

    const fkRes = spawnSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'compare-and-merge-db.mjs'), '--aws', brokenAws, '--target', oracleTarget, '--merge'],
      { encoding: 'utf8' }
    );
    assert.notEqual(fkRes.status, 0);
    assert.ok((fkRes.stderr || '').includes('integrity/FK failure'));
  });

  test('deploy.sh rejects invalid DATABASE_PATH, rejects malicious archives, and safely rolls back failed deploys', async () => {
    const bashBin =
      process.platform === 'win32' && fs.existsSync('C:\\Program Files\\Git\\bin\\bash.exe')
        ? 'C:\\Program Files\\Git\\bin\\bash.exe'
        : 'bash';

    const toPosix = (p) =>
      process.platform === 'win32'
        ? p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`)
        : p;

    function buildTarGz(entries, outFile) {
      const blocks = [];
      const writeOctal = (buf, offset, len, val) => {
        const s = val.toString(8).padStart(len - 1, '0') + '\0';
        buf.write(s, offset, len, 'ascii');
      };

      for (const e of entries) {
        const header = Buffer.alloc(512, 0);
        const content = Buffer.isBuffer(e.content) ? e.content : Buffer.from(e.content || '', 'utf8');
        const typeflag = e.typeflag || '0';
        const size = typeflag === '0' ? content.length : 0;

        header.write(e.name, 0, 100, 'utf8');
        writeOctal(header, 100, 8, typeflag === '5' ? 0o755 : 0o644);
        writeOctal(header, 108, 8, 0);
        writeOctal(header, 116, 8, 0);
        writeOctal(header, 124, 12, size);
        writeOctal(header, 136, 12, Math.floor(Date.now() / 1000));
        header.fill(0x20, 148, 156);
        header.write(typeflag, 156, 1, 'ascii');
        if (e.linkname) {
          header.write(e.linkname, 157, 100, 'utf8');
        }
        header.write('ustar\0', 257, 6, 'ascii');
        header.write('00', 263, 2, 'ascii');

        let sum = 0;
        for (let i = 0; i < 512; i++) sum += header[i];
        header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');

        blocks.push(header);
        if (size > 0) {
          const padLen = (512 - (size % 512)) % 512;
          blocks.push(content);
          if (padLen > 0) blocks.push(Buffer.alloc(padLen, 0));
        }
      }
      blocks.push(Buffer.alloc(1024, 0));
      fs.writeFileSync(outFile, zlib.gzipSync(Buffer.concat(blocks)));
    }

    const deployRoot = path.join(tempDir, 'deploy-sim');
    const appDir = path.join(deployRoot, 'www', 'cherrychic');
    const dbDir = path.join(deployRoot, 'lib', 'cherrychic');
    const backupDir = path.join(deployRoot, 'backups', 'cherrychic');
    const mockBin = path.join(deployRoot, 'mock-bin');
    const stateDir = path.join(deployRoot, 'mock-state');
    fs.mkdirSync(appDir, { recursive: true });
    fs.mkdirSync(dbDir, { recursive: true });
    fs.mkdirSync(backupDir, { recursive: true });
    fs.mkdirSync(mockBin, { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });

    const liveDbPath = path.join(dbDir, 'cherrychic.sqlite');
    createCiDatabase(liveDbPath);

    let failHealth = false;
    const healthServer = http.createServer((_req, res) => {
      if (failHealth) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end('{"status":"error"}');
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"status":"ok","db":"ok"}');
      }
    });
    await new Promise((resolve) => healthServer.listen(0, '127.0.0.1', resolve));
    const healthPort = healthServer.address().port;
    const healthUrl = `http://127.0.0.1:${healthPort}/health`;

    // Stub systemctl, nginx, npm, journalctl for deterministic offline bash testing
    const writeStub = (name, body) => {
      const p = path.join(mockBin, name);
      fs.writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
    };
    writeStub('systemctl', 'exit 0');
    writeStub('nginx', 'exit 0');
    writeStub('journalctl', 'exit 0');
    writeStub('npm', 'mkdir -p node_modules/express\nexit 0');
    if (process.platform === 'win32') {
      const realSqlite3 = execFileSync(bashBin, ['-c', 'command -v sqlite3'], { encoding: 'utf8' }).trim();
      writeStub(
        'sqlite3',
        [
          'args=()',
          'for a in "$@"; do',
          '  if [[ "$a" == /* ]] && [ "$a" != "-readonly" ]; then',
          '    args+=("$(cygpath -m "$a")")',
          '  elif [[ "$a" == ".backup "* ]]; then',
          '    p=$(printf "%s" "${a#.backup }" | tr -d "\x27")',
          '    args+=(".backup \x27$(cygpath -m "$p")\x27")',
          '  else',
          '    args+=("$a")',
          '  fi',
          'done',
          `exec "${realSqlite3}" "\${args[@]}"`,
        ].join('\n')
      );
    }

    const deployScriptPosix = toPosix(path.join(ROOT, 'deploy', 'deploy.sh'));
    const runDeploy = (arg, envExtra = {}) =>
      new Promise((resolve, reject) => {
        const mergedPath = `${mockBin}${path.delimiter}${process.env.PATH || ''}`;
        const child = spawn(bashBin, [deployScriptPosix, arg], {
          env: {
            ...process.env,
            PATH: mergedPath,
            DEPLOY_APP_DIR: toPosix(appDir),
            DEPLOY_DB_DIR: toPosix(dbDir),
            DEPLOY_BACKUP_DIR: toPosix(backupDir),
            DEPLOY_HEALTH_URL: healthUrl,
            DEPLOY_SKIP_ROOT_CHECK: '1',
            DEPLOY_SKIP_CHOWN: '1',
            DEPLOY_HEALTH_RETRIES: '2',
            DEPLOY_HEALTH_DELAY: '0',
            ...envExtra,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d) => {
          stdout += d.toString();
        });
        child.stderr.on('data', (d) => {
          stderr += d.toString();
        });
        child.on('error', reject);
        child.on('close', (status) => resolve({ status, stdout, stderr }));
      });

    try {

    const makeValidReleaseEntries = (marker) => [
      { name: 'package.json', content: '{"name":"cherrychic-lab"}' },
      { name: 'package-lock.json', content: '{"lockfileVersion":3}' },
      { name: 'dist/', typeflag: '5' },
      { name: 'dist/server.mjs', content: `// ${marker}\n` },
      { name: 'views/', typeflag: '5' },
      { name: 'views/home.ejs', content: '<h1>ok</h1>' },
      { name: 'public/', typeflag: '5' },
      { name: 'public/favicon.svg', content: '<svg></svg>' },
      { name: 'scripts/', typeflag: '5' },
      { name: 'scripts/migrate-sqlite.mjs', content: '' },
      { name: 'deploy/', typeflag: '5' },
      { name: 'deploy/deploy.sh', content: '#!/usr/bin/env bash\n' },
      { name: 'deploy/backup-sqlite.sh', content: '#!/usr/bin/env bash\n' },
      { name: 'deploy/verify-staging.sh', content: '#!/usr/bin/env bash\n' },
    ];

    const validV1Tar = path.join(deployRoot, 'release-v1.tar.gz');
    buildTarGz(makeValidReleaseEntries('v1'), validV1Tar);

    // A) Invalid DATABASE_PATH rejection cases
    const badDbPaths = [
      toPosix(path.join(appDir, 'data', 'cherrychic.sqlite')), // inside APP_DIR
      `${toPosix(dbDir)}/../www/cherrychic/cherrychic.sqlite`, // .. traversal
      'data/cherrychic.sqlite', // relative path
      toPosix(path.join(dbDir, 'other.sqlite')), // wrong filename
    ];
    for (const badPath of badDbPaths) {
      fs.writeFileSync(
        path.join(appDir, '.env'),
        `SITE_URL=https://cherrychic.in\nAMAZON_AFFILIATE_TAG=cherrychic01-21\nADMIN_TOKEN=real-secret-123\nDATABASE_PATH=${badPath}\n`
      );
      const res = await runDeploy(toPosix(validV1Tar));
      assert.notEqual(res.status, 0, `Expected deploy.sh to reject DATABASE_PATH=${badPath}`);
    }

    // Set valid .env pointing strictly to liveDbPath
    const envContent = `SITE_URL=https://cherrychic.in\nAMAZON_AFFILIATE_TAG=cherrychic01-21\nADMIN_TOKEN=real-secret-123\nDATABASE_PATH=${toPosix(liveDbPath)}\n`;
    fs.writeFileSync(path.join(appDir, '.env'), envContent);

    // B) Malicious archive rejection cases (before extraction)
    const maliciousArchives = [
      { label: 'traversal', extra: [{ name: '../evil.txt', content: 'x' }] },
      { label: 'absolute path', extra: [{ name: '/etc/evil.txt', content: 'x' }] },
      { label: 'symlink', extra: [{ name: 'views/link', typeflag: '2', linkname: '/etc/passwd' }] },
      { label: 'hardlink', extra: [{ name: 'views/hard', typeflag: '1', linkname: 'package.json' }] },
      { label: 'database file', extra: [{ name: 'data/cherrychic.sqlite', content: 'fake' }] },
      { label: 'env file', extra: [{ name: '.env', content: 'ADMIN_TOKEN=hacked' }] },
      { label: 'unexpected top path', extra: [{ name: 'rogue/payload.sh', content: 'echo pwn' }] },
    ];
    for (const m of maliciousArchives) {
      const badTar = path.join(deployRoot, `bad-${m.label.replace(/\s+/g, '-')}.tar.gz`);
      buildTarGz([...makeValidReleaseEntries('bad'), ...m.extra], badTar);
      const res = await runDeploy(toPosix(badTar));
      assert.notEqual(res.status, 0, `Expected deploy.sh to reject malicious archive (${m.label})`);
    }

    // C) Deploy v1 cleanly -> verify active release and preserved .env + DB
    const v1Res = await runDeploy(toPosix(validV1Tar));
    assert.equal(v1Res.status, 0, `Expected v1 deploy to succeed: ${v1Res.stderr}`);
    assert.ok(fs.readFileSync(path.join(appDir, 'current', 'dist', 'server.mjs'), 'utf8').includes('// v1'));
    assert.equal(fs.readFileSync(path.join(appDir, '.env'), 'utf8'), envContent);

    // D) Deploy v2 while health check fails -> must fail AND auto-rollback current back to v1
    // (For auto-rollback test, curl fails on first check for v2 and succeeds when health flips back for v1)
    const validV2Tar = path.join(deployRoot, 'release-v2.tar.gz');
    buildTarGz(makeValidReleaseEntries('v2'), validV2Tar);
    let checksServed = 0;
    healthServer.removeAllListeners('request');
    healthServer.on('request', (_req, res) => {
      checksServed++;
      // DEPLOY_HEALTH_RETRIES=2 -> first 2 calls fail (v2), next calls succeed (auto-rollback v1)
      if (checksServed <= 2) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end('{"status":"error"}');
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"status":"ok","db":"ok"}');
      }
    });
    const v2FailRes = await runDeploy(toPosix(validV2Tar));
    assert.notEqual(v2FailRes.status, 0, 'Expected v2 deploy to fail when /health fails');
    assert.ok((v2FailRes.stderr || '').includes('Auto-rollback succeeded'));
    assert.ok(
      fs.readFileSync(path.join(appDir, 'current', 'dist', 'server.mjs'), 'utf8').includes('// v1'),
      'current must be rolled back to v1 after failed v2 deploy'
    );
    assert.equal(fs.readFileSync(path.join(appDir, '.env'), 'utf8'), envContent);

    // E) Deploy v2 successfully, then test explicit --rollback back to v1 without touching DB
    healthServer.removeAllListeners('request');
    healthServer.on('request', (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"status":"ok","db":"ok"}');
    });
    const dbBeforeRollback = fs.statSync(liveDbPath).size;
    const v2OkRes = await runDeploy(toPosix(validV2Tar));
    assert.equal(v2OkRes.status, 0, `Expected v2 deploy to succeed: ${v2OkRes.stderr}`);
    assert.ok(fs.readFileSync(path.join(appDir, 'current', 'dist', 'server.mjs'), 'utf8').includes('// v2'));

    const rbRes = await runDeploy('--rollback');
    assert.equal(rbRes.status, 0, `Expected --rollback to succeed: ${rbRes.stderr}`);
    assert.ok(fs.readFileSync(path.join(appDir, 'current', 'dist', 'server.mjs'), 'utf8').includes('// v1'));
    assert.equal(fs.readFileSync(path.join(appDir, '.env'), 'utf8'), envContent);
    assert.equal(fs.statSync(liveDbPath).size, dbBeforeRollback);
    } finally {
      healthServer.close();
    }
  });
});
