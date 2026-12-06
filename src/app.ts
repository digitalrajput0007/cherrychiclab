import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { dataStore } from './dataStore.ts';
import { EDITORIAL_GUIDES, getGuideBySlug } from './guidesData.ts';
import {
  affiliateBuyUrl,
  buildHonestTradeoffs,
  cleanMerchantQuery,
  compareActives,
  formatInr,
  getCategoryVisual,
  getIntentTag,
  getRetailerStrategy,
  isValidHex,
  jsonArrayDecode,
  parseFragrancePyramid,
  parseLongevityInfo,
  renderSwatchPill,
  safeJsonLd,
  ucfirst,
} from './helpers.ts';
import { isSafeRedirectUrl, isSuspiciousPayload, validateAffiliateRequest } from './security.ts';

const ALLOWED_REQUEST_CATEGORIES = new Set(['skincare', 'makeup', 'perfume', 'foundation']);

function timingSafeMatch(candidate: string, secret: string): boolean {
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

function extractAdminSecretFromRequest(req: Request): string | null {
  const auth = String(req.headers.authorization ?? '');
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  if (auth.startsWith('Basic ')) {
    try {
      const decoded = Buffer.from(auth.slice(6).trim(), 'base64').toString('utf-8');
      const idx = decoded.indexOf(':');
      if (idx !== -1) {
        return decoded.slice(idx + 1);
      }
      return decoded;
    } catch {
      return null;
    }
  }
  const headerToken = req.headers['x-admin-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  return null;
}

function createRateLimiter(windowMs: number, maxRequests: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const MAX_TRACKED_IPS = 5000;

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (hits.size > MAX_TRACKED_IPS) {
      for (const [key, entry] of hits.entries()) {
        if (entry.resetAt <= now) hits.delete(key);
      }
      if (hits.size > MAX_TRACKED_IPS) hits.clear();
    }

    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const current = hits.get(ip);
    if (!current || current.resetAt <= now) {
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (current.count >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil((current.resetAt - now) / 1000)));
      return res.status(429).json({
        success: false,
        message: 'Too many requests. Please wait a moment before trying again.',
      });
    }

    current.count += 1;
    return next();
  };
}

export function createApp() {
  const app = express();

  const AMAZON_AFFILIATE_TAG = (process.env.AMAZON_AFFILIATE_TAG || 'cherrychic01-21').trim();
  const CUELINKS_PUB_ID = (process.env.CUELINKS_PUB_ID || '').trim();
  const SITE_URL = (process.env.SITE_URL || process.env.APP_URL || 'https://cherrychic.in').replace(/\/$/, '');

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.set('view engine', 'ejs');
  app.set('views', path.resolve(process.cwd(), 'views'));

  // Defense-in-depth HTTP security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    next();
  });

  // Canonical trailing-slash normalization (301 redirect except '/')
  app.use((req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && req.path.length > 1 && req.path.endsWith('/')) {
      const cleanPath = req.path.replace(/\/+$/, '') || '/';
      const queryIndex = req.originalUrl.indexOf('?');
      const query = queryIndex !== -1 ? req.originalUrl.slice(queryIndex) : '';
      return res.redirect(301, cleanPath + query);
    }
    return next();
  });

  app.use(express.json({ limit: '32kb' }));
  app.use(
    express.static(path.resolve(process.cwd(), 'public'), {
      dotfiles: 'ignore',
      maxAge: '7d',
      etag: true,
    })
  );

  // Shared template locals
  app.use((_req, res, next) => {
    res.locals.formatInr = formatInr;
    res.locals.jsonArrayDecode = jsonArrayDecode;
    res.locals.renderSwatchPill = renderSwatchPill;
    res.locals.affiliateBuyUrl = affiliateBuyUrl;
    res.locals.getRetailerStrategy = getRetailerStrategy;
    res.locals.getCategoryVisual = getCategoryVisual;
    res.locals.getIntentTag = getIntentTag;
    res.locals.cleanMerchantQuery = cleanMerchantQuery;
    res.locals.parseFragrancePyramid = parseFragrancePyramid;
    res.locals.parseLongevityInfo = parseLongevityInfo;
    res.locals.compareActives = compareActives;
    res.locals.buildHonestTradeoffs = buildHonestTradeoffs;
    res.locals.ucfirst = ucfirst;
    res.locals.safeJsonLd = safeJsonLd;
    res.locals.isValidHex = isValidHex;
    res.locals.currentYear = new Date().getFullYear();
    res.locals.siteUrl = SITE_URL;
    res.locals.noIndex = false;
    res.locals.hideMobileNav = false;
    next();
  });

  const publicApiLimiter = createRateLimiter(60_000, 60);
  const adminApiLimiter = createRateLimiter(60_000, 20);
  const affiliateLimitMax = Math.max(1, Number(process.env.AFFILIATE_RATE_LIMIT_MAX) || 40);
  const affiliateRedirectLimiter = createRateLimiter(60_000, affiliateLimitMax);

  function requireAdminAuth(isHtmlView: boolean) {
    return (req: Request, res: Response, next: NextFunction) => {
      const adminToken = (process.env.ADMIN_TOKEN || '').trim();
      if (!adminToken) {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        if (isHtmlView) {
          return res.status(503).render('404', {
            currentRoute: '',
            pageTitle: 'Insights Console Disabled | CherryChic Lab',
            pageDescription: 'Admin insights authentication is not configured.',
            noIndex: true,
            isDupeNotFound: false,
            customHeading: 'Admin Console Locked',
            customMessage:
              'Set ADMIN_TOKEN in your server .env file to enable /insights and ASIN management.',
          });
        }
        return res.status(403).json({
          success: false,
          message: 'Admin API is disabled until ADMIN_TOKEN is configured.',
        });
      }

      const provided = extractAdminSecretFromRequest(req);
      if (!provided || !timingSafeMatch(provided, adminToken)) {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        if (isHtmlView) {
          res.setHeader('WWW-Authenticate', 'Basic realm="CherryChic Insights Admin"');
          return res.status(401).send('Authentication required.');
        }
        return res.status(401).json({ success: false, message: 'Unauthorized.' });
      }

      return next();
    };
  }

  // -------------------------------------------------------------
  // 0. HEALTH CHECK ENDPOINT
  // -------------------------------------------------------------
  app.get('/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    try {
      const ok = dataStore.ping();
      if (!ok) {
        return res.status(503).json({ status: 'error', db: 'unhealthy' });
      }
      return res.json({
        status: 'ok',
        db: 'ok',
        dupes: dataStore.getTotalDupesCount(),
        uptimeSeconds: Math.round(process.uptime()),
      });
    } catch {
      return res.status(503).json({ status: 'error', db: 'unavailable' });
    }
  });

  // -------------------------------------------------------------
  // 1. ROBOTS.TXT & SITEMAP.XML (Technical SEO)
  // -------------------------------------------------------------
  app.get('/robots.txt', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /buy.php',
        'Disallow: /buy',
        'Disallow: /api/',
        'Disallow: /insights',
        'Disallow: /health',
        '',
        `Sitemap: ${SITE_URL}/sitemap.xml`,
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (_req: Request, res: Response) => {
    const now = new Date().toISOString().slice(0, 10);
    const staticRoutes = [
      { loc: '/', changefreq: 'daily', priority: '1.0' },
      { loc: '/dupes', changefreq: 'daily', priority: '0.9' },
      { loc: '/perfumes', changefreq: 'daily', priority: '0.9' },
      { loc: '/guides', changefreq: 'weekly', priority: '0.9' },
      { loc: '/routine-checker', changefreq: 'weekly', priority: '0.8' },
      { loc: '/shade-finder', changefreq: 'weekly', priority: '0.8' },
      { loc: '/about', changefreq: 'monthly', priority: '0.6' },
      { loc: '/privacy', changefreq: 'monthly', priority: '0.5' },
    ];

    const lines: string[] = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ];

    for (const r of staticRoutes) {
      lines.push('  <url>');
      lines.push(`    <loc>${SITE_URL}${r.loc}</loc>`);
      lines.push(`    <lastmod>${now}</lastmod>`);
      lines.push(`    <changefreq>${r.changefreq}</changefreq>`);
      lines.push(`    <priority>${r.priority}</priority>`);
      lines.push('  </url>');
    }

    for (const guide of EDITORIAL_GUIDES) {
      lines.push('  <url>');
      lines.push(`    <loc>${SITE_URL}/guides/${encodeURIComponent(guide.slug)}</loc>`);
      lines.push(`    <lastmod>${guide.updatedDate}</lastmod>`);
      lines.push('    <changefreq>weekly</changefreq>');
      lines.push('    <priority>0.85</priority>');
      lines.push('  </url>');
    }

    for (const dupe of dataStore.getAllDupes()) {
      const isPerfume = dupe.orig_cat === 'perfume' || dupe.dupe_cat === 'perfume';
      const prefix = isPerfume ? '/perfume-clone/' : '/dupe/';
      const url = `${SITE_URL}${prefix}${encodeURIComponent(dupe.slug)}`;
      lines.push('  <url>');
      lines.push(`    <loc>${url}</loc>`);
      lines.push(`    <lastmod>${now}</lastmod>`);
      lines.push('    <changefreq>weekly</changefreq>');
      lines.push('    <priority>0.8</priority>');
      lines.push('  </url>');
    }

    lines.push('</urlset>');

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(lines.join('\n'));
  });

  // -------------------------------------------------------------
  // 2. OUTBOUND AFFILIATE REDIRECT ENGINE (/buy.php & /buy)
  // -------------------------------------------------------------
  function handleAffiliateRedirect(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');

    const validation = validateAffiliateRequest(req.query as Record<string, unknown>);
    if (!validation.ok) {
      console.warn(`[CherryChic Security] Rejected affiliate request (${validation.reason}) on ${req.path}`);
      return res.status(validation.status).json({
        success: false,
        message: validation.message,
      });
    }

    const { store, rawQuery, asin } = validation;
    const cleanQ = cleanMerchantQuery(rawQuery);
    if (!cleanQ && !(store === 'amazon' && asin)) {
      console.warn(`[CherryChic Security] Rejected empty sanitized affiliate query on ${req.path}`);
      return res.status(400).json({
        success: false,
        message: 'Product query or ASIN is required.',
      });
    }

    const encodedQuery = encodeURIComponent(cleanQ);
    let finalUrl: string;

    if (store === 'amazon') {
      if (asin) {
        finalUrl = `https://www.amazon.in/dp/${asin}?tag=${encodeURIComponent(AMAZON_AFFILIATE_TAG)}&linkCode=ogi&th=1&psc=1`;
      } else {
        finalUrl = `https://www.amazon.in/s?k=${encodedQuery}&i=beauty&tag=${encodeURIComponent(AMAZON_AFFILIATE_TAG)}`;
      }
    } else if (store === 'zara') {
      finalUrl = `https://www.zara.com/in/en/search?searchTerm=${encodedQuery}`;
    } else {
      let targetUrl: string;
      switch (store) {
        case 'nykaa':
          targetUrl = `https://www.nykaa.com/search/result/?q=${encodedQuery}`;
          break;
        case 'myntra': {
          const myntraSlug = cleanQ
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');
          targetUrl = `https://www.myntra.com/${encodeURIComponent(myntraSlug || 'beauty')}?rawQuery=${encodedQuery}`;
          break;
        }
        case 'tira':
          targetUrl = `https://www.tirabeauty.com/search?q=${encodedQuery}`;
          break;
        case 'purplle':
          targetUrl = `https://www.purplle.com/search?q=${encodedQuery}`;
          break;
        default:
          return res.status(400).json({ success: false, message: 'Unsupported retailer store.' });
      }

      if (CUELINKS_PUB_ID) {
        finalUrl = `https://linksredirect.com/?pub_id=${encodeURIComponent(CUELINKS_PUB_ID)}&source=linkkit&url=${encodeURIComponent(targetUrl)}`;
      } else {
        finalUrl = targetUrl;
      }
    }

    if (!isSafeRedirectUrl(finalUrl)) {
      console.warn(`[CherryChic Security] Blocked unsafe redirect target on ${req.path}`);
      return res.status(400).json({ success: false, message: 'Invalid redirect destination.' });
    }

    try {
      dataStore.logAffiliateClick(store, cleanQ || asin);
    } catch (err) {
      console.error('[CherryChic] Failed to log affiliate click:', err);
    }

    return res.redirect(302, finalUrl);
  }

  app.get('/buy.php', affiliateRedirectLimiter, handleAffiliateRedirect);
  app.get('/buy', affiliateRedirectLimiter, handleAffiliateRedirect);

  // -------------------------------------------------------------
  // 3. API ENDPOINTS (For Alpine.js & Client Interactivity)
  // -------------------------------------------------------------
  app.post('/api/request-dupe', publicApiLimiter, (req: Request, res: Response) => {
    const productName = String(req.body?.product_name ?? '').trim().slice(0, 200);
    const rawCat = String(req.body?.category ?? 'skincare').trim().toLowerCase();
    const category = ALLOWED_REQUEST_CATEGORIES.has(rawCat) ? rawCat : 'skincare';

    if (!productName || productName.length < 2 || isSuspiciousPayload(productName)) {
      return res.status(400).json({ success: false, message: 'Valid product name is required.' });
    }

    dataStore.addProductRequest(productName, category);
    return res.json({ success: true, message: 'Product dupe request submitted successfully.' });
  });

  app.post('/api/check-routine', publicApiLimiter, (req: Request, res: Response) => {
    const rawSlugs = req.body?.ingredient_slugs;
    const selectedSlugs: string[] = Array.isArray(rawSlugs)
      ? rawSlugs
          .slice(0, 50)
          .map((s) => String(s).trim().toLowerCase())
          .filter((s) => /^[a-z0-9-]+$/.test(s))
      : [];

    if (selectedSlugs.length === 0) {
      return res.json({ clashes: [], fungal_triggers: [], max_comedogenic: 0, is_safe: true });
    }

    const rules = dataStore.getIngredientRulesBySlugs(selectedSlugs);
    const clashes: Array<{ itemA: string; itemB: string; explanation: string }> = [];
    const fungalTriggers: Array<{ name: string; explanation: string | null }> = [];
    let maxComedogenic = 0;
    const checkedPairs = new Set<string>();

    for (const rA of rules) {
      maxComedogenic = Math.max(maxComedogenic, Number(rA.comedogenic_score) || 0);
      if (Number(rA.is_fungal_acne_trigger) === 1) {
        fungalTriggers.push({
          name: rA.name,
          explanation: rA.clash_explanation,
        });
      }

      const clashSlugs = jsonArrayDecode(rA.clashes_with_slugs);
      for (const rB of rules) {
        if (rA.slug === rB.slug) continue;
        const pairKey = [rA.slug, rB.slug].sort().join(':');
        if (!checkedPairs.has(pairKey) && clashSlugs.includes(rB.slug)) {
          checkedPairs.add(pairKey);
          clashes.push({
            itemA: rA.name,
            itemB: rB.name,
            explanation: rA.clash_explanation || rB.clash_explanation || 'Incompatible mechanism of action.',
          });
        }
      }
    }

    return res.json({
      clashes,
      fungal_triggers: fungalTriggers,
      max_comedogenic: maxComedogenic,
      is_safe: clashes.length === 0 && fungalTriggers.length === 0,
    });
  });

  app.post('/api/admin/asin', adminApiLimiter, requireAdminAuth(false), (req: Request, res: Response) => {
    const productId = Number(req.body?.product_id);
    const asin = String(req.body?.asin ?? '').trim().toUpperCase();

    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ success: false, message: 'Valid product_id is required.' });
    }
    if (asin !== '' && !/^[A-Z0-9]{10}$/.test(asin)) {
      return res
        .status(400)
        .json({ success: false, message: 'ASIN must be exactly 10 alphanumeric characters (e.g. B08MVD6T8V).' });
    }

    const result = dataStore.updateProductAsin(productId, asin);
    if (!result.ok) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }

    return res.json({
      success: true,
      asin: result.product?.amazon_asin ?? null,
      message: asin ? `Saved verified ASIN ${asin}.` : 'Cleared ASIN.',
    });
  });

  // -------------------------------------------------------------
  // 4. FRONT-CONTROLLER VIEW ROUTING
  // -------------------------------------------------------------
  app.get('/', (_req: Request, res: Response) => {
    res.render('home', {
      currentRoute: '/',
      pageTitle: 'CherryChic Lab – Verified Indian Beauty Dupes & Perfume Clones',
      pageDescription:
        'Compare 200+ luxury skincare, viral makeup, and niche perfume dupes available in India with INCI overlap, honest trade-offs, and verified INR savings.',
      trendingDupes: dataStore.getSkincareMakeupDupes(12),
      perfumeClones: dataStore.getPerfumeClones(8),
      featuredGuides: EDITORIAL_GUIDES.slice(0, 3),
      totalSavings: dataStore.getTotalSavings(),
      totalDupesCount: dataStore.getTotalDupesCount(),
      totalPerfumesCount: dataStore.getTotalPerfumesCount(),
      directAsinCount: dataStore.getDirectAsinCount(),
    });
  });

  app.get('/dupes', (req: Request, res: Response) => {
    const searchQuery = String(req.query.q ?? '').trim().slice(0, 120);
    const selectedCategory = String(req.query.cat ?? 'all').trim();

    if (
      searchQuery &&
      dataStore.countSkincareMakeupMatches(searchQuery) === 0 &&
      dataStore.countPerfumeMatches(searchQuery) > 0
    ) {
      return res.redirect(302, `/perfumes?q=${encodeURIComponent(searchQuery)}`);
    }

    res.render('dupes', {
      currentRoute: '/dupes',
      pageTitle: 'Indian Skincare & Makeup Dupe Directory | CherryChic Lab',
      pageDescription:
        "Search 130+ verified Indian dupes for Charlotte Tilbury Pillow Talk, Clinique Black Honey, COSRX Snail Mucin, and Paula's Choice BHA with INR price comparisons.",
      selectedCategory,
      searchQuery,
      dupesList: dataStore.getSkincareMakeupDupes(),
    });
  });

  app.get('/perfumes', (req: Request, res: Response) => {
    const searchQuery = String(req.query.q ?? '').trim().slice(0, 120);

    if (
      searchQuery &&
      dataStore.countPerfumeMatches(searchQuery) === 0 &&
      dataStore.countSkincareMakeupMatches(searchQuery) > 0
    ) {
      return res.redirect(302, `/dupes?q=${encodeURIComponent(searchQuery)}`);
    }

    res.render('perfumes', {
      currentRoute: '/perfumes',
      pageTitle: 'Indian Perfume Clone Finder – Armaf & Lattafa Dupes | CherryChic',
      pageDescription:
        'Compare 65+ Middle Eastern and Indian perfume clones for Creed Aventus, Baccarat Rouge 540, and Tom Ford with olfactory note pyramids and wear ratings.',
      searchQuery,
      perfumesList: dataStore.getPerfumeClones(),
    });
  });

  app.get('/routine-checker', (_req: Request, res: Response) => {
    res.render('routine-checker', {
      currentRoute: '/routine-checker',
      pageTitle: 'Skincare Active Clash & Fungal Acne Checker | CherryChic Lab',
      pageDescription:
        'Check your skincare routine for active ingredient conflicts (Retinol, AHA, BHA, Vitamin C) and Malassezia fungal acne triggers in seconds.',
      ingredientRules: dataStore.getIngredientRules(),
    });
  });

  app.get('/shade-finder', (_req: Request, res: Response) => {
    res.render('shade-finder', {
      currentRoute: '/shade-finder',
      pageTitle: 'Indian Foundation Shade Matcher – MAC NC25 to NC45 Dupes',
      pageDescription:
        'Convert your MAC foundation shade (NC25, NC30, NC35, NC40, NC42, NC44) to Maybelline Fit Me, Kay Beauty, Nykaa, and PAC without grey ashy cast.',
      shadeMatches: dataStore.getShadeMatches(),
    });
  });

  app.get('/guides', (_req: Request, res: Response) => {
    res.render('guides', {
      currentRoute: '/guides',
      pageTitle: 'Indian Beauty & Fragrance Buying Guides | CherryChic Lab',
      pageDescription:
        'Editorial buying guides for Indian skincare dupes, Charlotte Tilbury & MAC lipstick alternatives, no-white-cast sunscreens, Middle Eastern perfume clones, and Amazon authenticity checks.',
      guides: EDITORIAL_GUIDES,
    });
  });

  app.get('/guides/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug ?? '').trim();
    const guide = getGuideBySlug(slug);
    if (!guide) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      return res.status(404).render('404', {
        currentRoute: '',
        pageTitle: 'Guide Not Found | CherryChic Lab',
        pageDescription: 'The requested buying guide was not found on CherryChic Lab.',
        noIndex: true,
        isDupeNotFound: false,
      });
    }

    const guideDupes = dataStore.getDupesBySlugs(guide.dupeSlugs);
    const relatedGuides = EDITORIAL_GUIDES.filter((g) => g.slug !== guide.slug).slice(0, 3);

    return res.render('guide-article', {
      currentRoute: `/guides/${encodeURIComponent(guide.slug)}`,
      pageTitle: guide.metaTitle,
      pageDescription: guide.metaDescription,
      ogImage: `${SITE_URL}${guide.heroImage}`,
      ogType: 'article',
      guide,
      guideDupes,
      relatedGuides,
    });
  });

  app.get('/insights', adminApiLimiter, requireAdminAuth(true), (_req: Request, res: Response) => {
    const insights = dataStore.getClickInsights();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.render('insights', {
      currentRoute: '/insights',
      pageTitle: 'Click & Amazon ASIN Insights | CherryChic Lab',
      pageDescription: 'Internal click analytics and Amazon India ASIN mapping console for CherryChic Lab.',
      noIndex: true,
      insights,
    });
  });

  app.get('/about', (_req: Request, res: Response) => {
    res.render('about', {
      currentRoute: '/about',
      pageTitle: 'About & Testing Methodology | CherryChic Beauty Lab',
      pageDescription:
        'Learn how CherryChic evaluates luxury beauty dupes, verifies INCI overlap and undertones for Indian skin, and stays 100% unsponsored.',
      totalDupesCount: dataStore.getTotalDupesCount(),
      totalPerfumesCount: dataStore.getTotalPerfumesCount(),
    });
  });

  app.get('/privacy', (_req: Request, res: Response) => {
    res.render('privacy', {
      currentRoute: '/privacy',
      pageTitle: 'Privacy Policy & Affiliate Disclosure | CherryChic Lab',
      pageDescription:
        'Read CherryChic Beauty & Fragrance Lab privacy practices, Amazon Associates disclosure, and independent editorial guidelines.',
    });
  });

  app.get(/^\/(dupe|perfume-clone)\/([a-zA-Z0-9_-]+)$/, (req: Request, res: Response) => {
    const routeKind = req.params[0];
    const slug = req.params[1];
    const dupe = dataStore.getDupeBySlug(slug);

    if (!dupe) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      return res.status(404).render('404', {
        currentRoute: '',
        pageTitle: 'Dupe Not Found | CherryChic Lab',
        pageDescription: 'The requested dupe comparison was not found in the CherryChic Lab index.',
        noIndex: true,
        isDupeNotFound: true,
      });
    }

    const isPerfume = dupe.orig_cat === 'perfume' || dupe.dupe_cat === 'perfume';
    const expectedKind = isPerfume ? 'perfume-clone' : 'dupe';
    const canonicalRoute = `/${expectedKind}/${encodeURIComponent(dupe.slug)}`;

    if (routeKind !== expectedKind) {
      return res.redirect(301, canonicalRoute);
    }

    const dupeMrpFormatted = formatInr(dupe.dupe_mrp);
    const savingsFormatted = formatInr(dupe.savings_inr);
    const relatedDupes = dataStore.getRelatedDupes(dupe.id, dupe.orig_cat, 3);

    const pageTitle =
      dupe.savings_inr > 0
        ? `${dupe.orig_brand} ${dupe.orig_name} Dupe: ${dupe.dupe_brand} (Save ${savingsFormatted}) | CherryChic`
        : `${dupe.orig_brand} ${dupe.orig_name} vs ${dupe.dupe_brand} ${dupe.dupe_name} | CherryChic`;

    const pageDescription =
      dupe.savings_inr > 0
        ? `Compare ${dupe.orig_brand} ${dupe.orig_name} vs ${dupe.dupe_brand} ${dupe.dupe_name} (${dupeMrpFormatted}) in India. ${dupe.match_score}% similarity, key actives, honest trade-offs & authenticity tips.`
        : `Compare ${dupe.orig_brand} ${dupe.orig_name} vs ${dupe.dupe_brand} ${dupe.dupe_name} (${dupeMrpFormatted}) in India. ${dupe.match_score}% accord similarity, longevity breakdown & buying guide.`;

    return res.render('single-dupe', {
      currentRoute: canonicalRoute,
      pageTitle,
      pageDescription,
      hideMobileNav: true,
      dupe,
      relatedDupes,
    });
  });

  // -------------------------------------------------------------
  // 5. 404 & GLOBAL ERROR HANDLERS
  // -------------------------------------------------------------
  app.use((req: Request, res: Response) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ success: false, message: 'Endpoint not found.' });
    }
    return res.status(404).render('404', {
      currentRoute: '',
      pageTitle: 'Page Not Found (404) | CherryChic Lab',
      pageDescription: 'The page you are looking for could not be found on CherryChic Lab.',
      noIndex: true,
      isDupeNotFound: false,
    });
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const isJsonSyntaxError =
      err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400;
    if (isJsonSyntaxError) {
      return res.status(400).json({ success: false, message: 'Invalid JSON request body.' });
    }

    console.error(`[CherryChic Error] ${req.method} ${req.path}:`, err);

    if (req.path.startsWith('/api/')) {
      return res.status(500).json({ success: false, message: 'Internal server error.' });
    }

    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res.status(500).sendFile(path.resolve(process.cwd(), 'public/50x.html'));
  });

  return app;
}
