import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { isSuspiciousPayload, isValidRetailerStore, MAX_AFFILIATE_QUERY_LENGTH } from './security.ts';

export interface Product {
  id: number;
  slug: string;
  brand: string;
  name: string;
  category: 'skincare' | 'makeup' | 'perfume' | 'foundation';
  mrp_inr: number;
  size_label: string | null;
  swatch_hex: string | null;
  undertone: 'warm' | 'cool' | 'neutral' | 'olive' | null;
  key_actives_or_notes: string | null;
  inci_tags: string | null;
  is_luxury: number;
  amazon_asin?: string | null;
}

export interface EnrichedDupe {
  id: number;
  slug: string;
  match_score: number;
  savings_inr: number;
  comparison_summary: string;
  texture_or_longevity_notes: string;
  orig_id: number;
  orig_name: string;
  orig_brand: string;
  orig_mrp: number;
  orig_size: string | null;
  orig_swatch: string | null;
  orig_cat: string;
  orig_actives: string | null;
  orig_asin: string | null;
  dupe_id: number;
  dupe_name: string;
  dupe_brand: string;
  dupe_mrp: number;
  dupe_size: string | null;
  dupe_swatch: string | null;
  dupe_cat: string;
  dupe_actives: string | null;
  dupe_asin: string | null;
  sub_category?: string;
}

export interface IngredientRule {
  id: number;
  slug: string;
  name: string;
  category: string;
  comedogenic_score: number;
  is_fungal_acne_trigger: number;
  clashes_with_slugs: string | null;
  clash_explanation: string | null;
  benefit_summary: string | null;
}

export interface EnrichedShadeMatch {
  id: number;
  shade_family: string;
  skin_depth: string;
  match_notes: string;
  src_id: number;
  src_name: string;
  src_brand: string;
  src_mrp: number;
  src_swatch: string | null;
  src_undertone: string | null;
  src_size: string | null;
  tgt_id: number;
  tgt_name: string;
  tgt_brand: string;
  tgt_mrp: number;
  tgt_swatch: string | null;
  tgt_undertone: string | null;
  tgt_size: string | null;
}

export interface ProductRequest {
  id: number;
  product_name: string;
  category: string;
  created_at: string;
}

export interface AffiliateClick {
  id: number;
  store: string;
  query: string;
  clicked_at: string;
}

export interface TopClickedItem {
  query: string;
  clicks: number;
  stores: Record<string, number>;
  lastClickedAt: string;
  matchedDupeSlug: string | null;
  matchedDupeId: number | null;
  matchedDupeName: string | null;
  matchedDupeBrand: string | null;
  matchedAsin: string | null;
  matchedCat: string | null;
}

export interface ClickInsightsSummary {
  totalClicks: number;
  rawTotalClicks: number;
  filteredSuspiciousClicksCount: number;
  storeBreakdown: { store: string; count: number; pct: number }[];
  directAsinDupesCount: number;
  totalDupesCount: number;
  asinCoveragePct: number;
  topClicked: TopClickedItem[];
  recentClicks: AffiliateClick[];
  verifiedAsinDupes: EnrichedDupe[];
  priorityMissingAsinDupes: EnrichedDupe[];
  recentRequests: ProductRequest[];
  totalRequestsCount: number;
  filteredSuspiciousRequestsCount: number;
}

export function resolveDatabasePath(): string {
  const configured = (process.env.DATABASE_PATH || process.env.CHERRYCHIC_DB_PATH || '').trim();
  return configured ? path.resolve(configured) : path.resolve(process.cwd(), 'data/cherrychic.sqlite');
}

/**
 * Determine high-level filter category for skincare & makeup dupes.
 * Returns: 'makeup' | 'serum-active' | 'sunscreen-moisturizer'
 */
export function categorizeDupe(item: Pick<EnrichedDupe, 'orig_name' | 'orig_cat' | 'dupe_name'>): string {
  const text = `${item.orig_name ?? ''} ${item.orig_cat ?? ''} ${item.dupe_name ?? ''}`.toLowerCase();

  if (
    item.orig_cat === 'makeup' ||
    item.orig_cat === 'foundation' ||
    text.includes('lipstick') ||
    text.includes('lip') ||
    text.includes('blush') ||
    text.includes('tint') ||
    text.includes('mascara') ||
    text.includes('filter') ||
    text.includes('powder') ||
    text.includes('primer') ||
    text.includes('bronzer') ||
    text.includes('concealer') ||
    text.includes('foundation') ||
    text.includes('cushion') ||
    text.includes('palette') ||
    text.includes('liner') ||
    text.includes('eyeliner') ||
    text.includes('brow')
  ) {
    return 'makeup';
  }

  if (
    text.includes('sunscreen') ||
    text.includes('spf') ||
    text.includes('cream') ||
    text.includes('hydrator') ||
    text.includes('gel') ||
    text.includes('moisturi') ||
    text.includes('butter') ||
    text.includes('lotion')
  ) {
    return 'sunscreen-moisturizer';
  }

  return 'serum-active';
}

const dbPath = resolveDatabasePath();
if (!fs.existsSync(dbPath)) {
  throw new Error(`SQLite database file not found at ${dbPath}. Set DATABASE_PATH or run database migration first.`);
}

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA busy_timeout = 10000;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA temp_store = MEMORY;');
db.exec('PRAGMA wal_autocheckpoint = 1000;');

// Ensure amazon_asin column exists for backward compatibility with older SQLite schemas
const productColumns = db.prepare('PRAGMA table_info(products)').all() as Array<{ name: string }>;
if (!productColumns.some((c) => c.name === 'amazon_asin')) {
  db.exec('ALTER TABLE products ADD COLUMN amazon_asin TEXT;');
  db.exec('CREATE INDEX IF NOT EXISTS idx_products_asin ON products(amazon_asin);');
}

function loadEnrichedDupes(): EnrichedDupe[] {
  const rows = db
    .prepare(`
      SELECT
        d.id, d.slug, d.match_score, d.savings_inr, d.comparison_summary, d.texture_or_longevity_notes,
        orig.id AS orig_id, orig.name AS orig_name, orig.brand AS orig_brand, orig.mrp_inr AS orig_mrp,
        orig.size_label AS orig_size, orig.swatch_hex AS orig_swatch, orig.category AS orig_cat,
        orig.key_actives_or_notes AS orig_actives, orig.amazon_asin AS orig_asin,
        dupe.id AS dupe_id, dupe.name AS dupe_name, dupe.brand AS dupe_brand, dupe.mrp_inr AS dupe_mrp,
        dupe.size_label AS dupe_size, dupe.swatch_hex AS dupe_swatch, dupe.category AS dupe_cat,
        dupe.key_actives_or_notes AS dupe_actives, dupe.amazon_asin AS dupe_asin
      FROM dupes d
      JOIN products orig ON d.original_product_id = orig.id
      JOIN products dupe ON d.dupe_product_id = dupe.id
      ORDER BY d.id ASC
    `)
    .all() as unknown as EnrichedDupe[];

  return rows.map((raw) => {
    const computedSavings = Math.max(0, Number(raw.orig_mrp) - Number(raw.dupe_mrp));
    const row: EnrichedDupe = {
      id: Number(raw.id),
      slug: String(raw.slug),
      match_score: Number(raw.match_score),
      savings_inr: computedSavings,
      comparison_summary: String(raw.comparison_summary ?? ''),
      texture_or_longevity_notes: String(raw.texture_or_longevity_notes ?? ''),
      orig_id: Number(raw.orig_id),
      orig_name: String(raw.orig_name),
      orig_brand: String(raw.orig_brand),
      orig_mrp: Number(raw.orig_mrp),
      orig_size: raw.orig_size ?? null,
      orig_swatch: raw.orig_swatch ?? null,
      orig_cat: String(raw.orig_cat),
      orig_actives: raw.orig_actives ?? null,
      orig_asin: raw.orig_asin ?? null,
      dupe_id: Number(raw.dupe_id),
      dupe_name: String(raw.dupe_name),
      dupe_brand: String(raw.dupe_brand),
      dupe_mrp: Number(raw.dupe_mrp),
      dupe_size: raw.dupe_size ?? null,
      dupe_swatch: raw.dupe_swatch ?? null,
      dupe_cat: String(raw.dupe_cat),
      dupe_actives: raw.dupe_actives ?? null,
      dupe_asin: raw.dupe_asin ?? null,
    };
    row.sub_category = categorizeDupe(row);
    return row;
  });
}

function loadShadeMatches(): EnrichedShadeMatch[] {
  const rows = db
    .prepare(`
      SELECT
        sm.id, sm.shade_family, sm.skin_depth, sm.match_notes,
        src.id AS src_id, src.name AS src_name, src.brand AS src_brand, src.mrp_inr AS src_mrp,
        src.swatch_hex AS src_swatch, src.undertone AS src_undertone, src.size_label AS src_size,
        tgt.id AS tgt_id, tgt.name AS tgt_name, tgt.brand AS tgt_brand, tgt.mrp_inr AS tgt_mrp,
        tgt.swatch_hex AS tgt_swatch, tgt.undertone AS tgt_undertone, tgt.size_label AS tgt_size
      FROM shade_matches sm
      JOIN products src ON sm.source_product_id = src.id
      JOIN products tgt ON sm.target_product_id = tgt.id
      ORDER BY sm.skin_depth ASC, sm.id ASC
    `)
    .all() as unknown as EnrichedShadeMatch[];

  return rows.map((r) => ({
    id: Number(r.id),
    shade_family: String(r.shade_family ?? ''),
    skin_depth: String(r.skin_depth ?? ''),
    match_notes: String(r.match_notes ?? ''),
    src_id: Number(r.src_id),
    src_name: String(r.src_name),
    src_brand: String(r.src_brand),
    src_mrp: Number(r.src_mrp),
    src_swatch: r.src_swatch ?? null,
    src_undertone: r.src_undertone ?? null,
    src_size: r.src_size ?? null,
    tgt_id: Number(r.tgt_id),
    tgt_name: String(r.tgt_name),
    tgt_brand: String(r.tgt_brand),
    tgt_mrp: Number(r.tgt_mrp),
    tgt_swatch: r.tgt_swatch ?? null,
    tgt_undertone: r.tgt_undertone ?? null,
    tgt_size: r.tgt_size ?? null,
  }));
}

function loadIngredientRules(): IngredientRule[] {
  const rows = db
    .prepare('SELECT * FROM ingredient_rules ORDER BY name ASC')
    .all() as unknown as IngredientRule[];

  return rows.map((r) => ({
    id: Number(r.id),
    slug: String(r.slug),
    name: String(r.name),
    category: String(r.category ?? ''),
    comedogenic_score: Number(r.comedogenic_score ?? 0),
    is_fungal_acne_trigger: Number(r.is_fungal_acne_trigger ?? 0),
    clashes_with_slugs: r.clashes_with_slugs ?? null,
    clash_explanation: r.clash_explanation ?? null,
    benefit_summary: r.benefit_summary ?? null,
  }));
}

let enrichedDupes: EnrichedDupe[] = loadEnrichedDupes();
const sortedIngredientRules: IngredientRule[] = loadIngredientRules();
const enrichedShadeMatches: EnrichedShadeMatch[] = loadShadeMatches();

const insertProductRequestStmt = db.prepare(
  'INSERT INTO product_requests (product_name, category, created_at) VALUES (?, ?, ?)'
);
const insertAffiliateClickStmt = db.prepare(
  'INSERT INTO affiliate_clicks (store, query, clicked_at) VALUES (?, ?, ?)'
);
const selectProductByIdStmt = db.prepare('SELECT * FROM products WHERE id = ? LIMIT 1');
const updateProductAsinStmt = db.prepare('UPDATE products SET amazon_asin = ? WHERE id = ?');
const selectAllClicksStmt = db.prepare(
  'SELECT id, LOWER(COALESCE(store, \'\')) AS store, COALESCE(query, \'\') AS query, COALESCE(clicked_at, \'\') AS clicked_at FROM affiliate_clicks ORDER BY id DESC'
);
const selectAllRequestsStmt = db.prepare(
  'SELECT id, COALESCE(product_name, \'\') AS product_name, COALESCE(category, \'skincare\') AS category, COALESCE(created_at, \'\') AS created_at FROM product_requests ORDER BY id DESC'
);
const pingStmt = db.prepare('SELECT 1 AS ok');

function matchesQuery(d: EnrichedDupe, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const corpus = `${d.orig_brand} ${d.orig_name} ${d.dupe_brand} ${d.dupe_name} ${d.comparison_summary} ${d.orig_actives ?? ''} ${d.dupe_actives ?? ''}`.toLowerCase();
  return corpus.includes(needle);
}

function findMatchingDupeForQuery(query: string): EnrichedDupe | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  const words = q
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  if (words.length === 0) return undefined;

  let best: EnrichedDupe | undefined;
  let bestScore = 0;
  for (const d of enrichedDupes) {
    const target = `${d.dupe_brand} ${d.dupe_name}`.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (target.includes(w)) score++;
    }
    const ratio = score / words.length;
    if (score >= 2 && ratio > bestScore) {
      bestScore = ratio;
      best = d;
    } else if (words.length === 1 && target.includes(words[0]) && bestScore === 0) {
      bestScore = 0.5;
      best = d;
    }
  }
  return best;
}

export const dataStore = {
  getDatabasePath(): string {
    return dbPath;
  },

  ping(): boolean {
    const row = pingStmt.get() as { ok?: number } | undefined;
    return row?.ok === 1;
  },

  close(): void {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore checkpoint errors during shutdown
    }
    db.close();
  },

  getAllDupes(): EnrichedDupe[] {
    return enrichedDupes;
  },

  getDupesBySlugs(slugs: string[]): EnrichedDupe[] {
    const bySlug = new Map(enrichedDupes.map((d) => [d.slug, d]));
    return slugs.map((s) => bySlug.get(s)).filter((d): d is EnrichedDupe => Boolean(d));
  },

  getSkincareMakeupDupes(limit?: number): EnrichedDupe[] {
    const list = enrichedDupes
      .filter((d) => d.orig_cat === 'skincare' || d.orig_cat === 'makeup' || d.orig_cat === 'foundation')
      .sort((a, b) => b.savings_inr - a.savings_inr);
    return typeof limit === 'number' ? list.slice(0, limit) : list;
  },

  getPerfumeClones(limit?: number): EnrichedDupe[] {
    const list = enrichedDupes
      .filter((d) => d.orig_cat === 'perfume')
      .sort((a, b) => b.savings_inr - a.savings_inr);
    return typeof limit === 'number' ? list.slice(0, limit) : list;
  },

  countSkincareMakeupMatches(q: string): number {
    return this.getSkincareMakeupDupes().filter((d) => matchesQuery(d, q)).length;
  },

  countPerfumeMatches(q: string): number {
    return this.getPerfumeClones().filter((d) => matchesQuery(d, q)).length;
  },

  getDupeBySlug(slug: string): EnrichedDupe | undefined {
    return enrichedDupes.find((d) => d.slug === slug);
  },

  getRelatedDupes(excludeId: number, origCat: string, limit = 3): EnrichedDupe[] {
    return enrichedDupes
      .filter((d) => d.id !== excludeId && (d.orig_cat === origCat || (origCat === 'foundation' && d.orig_cat === 'makeup')))
      .sort((a, b) => b.match_score - a.match_score)
      .slice(0, limit);
  },

  getTotalSavings(): number {
    return enrichedDupes.reduce((sum, d) => sum + Number(d.savings_inr || 0), 0);
  },

  getTotalDupesCount(): number {
    return enrichedDupes.length;
  },

  getTotalPerfumesCount(): number {
    return enrichedDupes.filter((d) => d.orig_cat === 'perfume').length;
  },

  getDirectAsinCount(): number {
    return enrichedDupes.filter((d) => Boolean(d.dupe_asin)).length;
  },

  getIngredientRules(): IngredientRule[] {
    return sortedIngredientRules;
  },

  getIngredientRulesBySlugs(slugs: string[]): IngredientRule[] {
    const slugSet = new Set(slugs);
    return sortedIngredientRules.filter((r) => slugSet.has(r.slug));
  },

  getShadeMatches(): EnrichedShadeMatch[] {
    return enrichedShadeMatches;
  },

  addProductRequest(productName: string, category: string): ProductRequest {
    const cleanName = productName.slice(0, 255);
    const cleanCategory = category.slice(0, 50);
    const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const info = insertProductRequestStmt.run(cleanName, cleanCategory, createdAt);
    return {
      id: Number(info.lastInsertRowid),
      product_name: cleanName,
      category: cleanCategory,
      created_at: createdAt,
    };
  },

  logAffiliateClick(store: string, query: string): AffiliateClick {
    const cleanStore = store.slice(0, 50);
    const cleanQuery = query.slice(0, 255);
    const clickedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const info = insertAffiliateClickStmt.run(cleanStore, cleanQuery, clickedAt);
    return {
      id: Number(info.lastInsertRowid),
      store: cleanStore,
      query: cleanQuery,
      clicked_at: clickedAt,
    };
  },

  updateProductAsin(productId: number, asin: string): { ok: boolean; product?: Product } {
    const clean = asin.trim().toUpperCase();
    if (clean !== '' && !/^[A-Z0-9]{10}$/.test(clean)) {
      return { ok: false };
    }

    const existing = selectProductByIdStmt.get(productId) as unknown as Product | undefined;
    if (!existing) return { ok: false };

    const nextAsin = clean || null;
    updateProductAsinStmt.run(nextAsin, productId);

    for (const d of enrichedDupes) {
      if (d.dupe_id === productId) d.dupe_asin = nextAsin;
      if (d.orig_id === productId) d.orig_asin = nextAsin;
    }

    return {
      ok: true,
      product: {
        ...existing,
        amazon_asin: nextAsin,
      },
    };
  },

  getClickInsights(): ClickInsightsSummary {
    const rawClicks = selectAllClicksStmt.all() as Array<{
      id: number;
      store: string;
      query: string;
      clicked_at: string;
    }>;

    const rawTotalClicks = rawClicks.length;
    let filteredSuspiciousClicksCount = 0;
    const storeMap = new Map<string, number>();
    const queryMap = new Map<string, { clicks: number; stores: Record<string, number>; lastClickedAt: string }>();
    const recentClicks: AffiliateClick[] = [];

    for (const row of rawClicks) {
      const st = String(row.store || '').trim().toLowerCase();
      const q = String(row.query || '').trim();
      const clickedAt = String(row.clicked_at || '').trim() || 'Unknown date';

      const isMalformedOrSuspicious =
        !isValidRetailerStore(st) ||
        !q ||
        q.length > MAX_AFFILIATE_QUERY_LENGTH ||
        isSuspiciousPayload(q);

      if (isMalformedOrSuspicious) {
        filteredSuspiciousClicksCount += 1;
        continue;
      }

      storeMap.set(st, (storeMap.get(st) || 0) + 1);

      const existing = queryMap.get(q) || { clicks: 0, stores: {}, lastClickedAt: clickedAt };
      existing.clicks += 1;
      existing.stores[st] = (existing.stores[st] || 0) + 1;
      if (clickedAt > existing.lastClickedAt && existing.lastClickedAt !== 'Unknown date') {
        existing.lastClickedAt = clickedAt;
      }
      queryMap.set(q, existing);

      if (recentClicks.length < 25) {
        recentClicks.push({
          id: Number(row.id),
          store: st,
          query: q,
          clicked_at: clickedAt,
        });
      }
    }

    const totalClicks = rawTotalClicks - filteredSuspiciousClicksCount;

    const storeBreakdown = [...storeMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([store, count]) => ({
        store,
        count,
        pct: totalClicks > 0 ? Math.round((count / totalClicks) * 100) : 0,
      }));

    const topClicked: TopClickedItem[] = [...queryMap.entries()]
      .sort((a, b) => b[1].clicks - a[1].clicks)
      .slice(0, 20)
      .map(([query, info]) => {
        const match = findMatchingDupeForQuery(query);
        return {
          query,
          clicks: info.clicks,
          stores: info.stores,
          lastClickedAt: info.lastClickedAt,
          matchedDupeSlug: match?.slug ?? null,
          matchedDupeId: match?.dupe_id ?? null,
          matchedDupeName: match?.dupe_name ?? null,
          matchedDupeBrand: match?.dupe_brand ?? null,
          matchedAsin: match?.dupe_asin ?? null,
          matchedCat: match?.orig_cat ?? null,
        };
      });

    const verifiedAsinDupes = enrichedDupes
      .filter((d) => Boolean(d.dupe_asin))
      .sort((a, b) => b.savings_inr - a.savings_inr);

    const priorityMissingAsinDupes = enrichedDupes
      .filter((d) => {
        if (d.dupe_asin) return false;
        const b = d.dupe_brand.toLowerCase();
        if (b.includes('zara') || b.includes('nykaa') || b.includes('kay beauty') || b.includes('e.l.f.') || b.includes('the ordinary')) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.match_score - a.match_score || b.savings_inr - a.savings_inr)
      .slice(0, 20);

    const rawRequests = selectAllRequestsStmt.all() as Array<{
      id: number;
      product_name: string;
      category: string;
      created_at: string;
    }>;

    let filteredSuspiciousRequestsCount = 0;
    const cleanRequests: ProductRequest[] = [];
    for (const r of rawRequests) {
      const prodName = String(r.product_name || '').trim();
      const cat = String(r.category || 'skincare').trim().toLowerCase() || 'skincare';
      const createdAt = String(r.created_at || '').trim() || 'Unknown date';
      if (!prodName || prodName.length > 200 || isSuspiciousPayload(prodName)) {
        filteredSuspiciousRequestsCount += 1;
        continue;
      }
      cleanRequests.push({
        id: Number(r.id),
        product_name: prodName,
        category: cat,
        created_at: createdAt,
      });
    }

    return {
      totalClicks,
      rawTotalClicks,
      filteredSuspiciousClicksCount,
      storeBreakdown,
      directAsinDupesCount: verifiedAsinDupes.length,
      totalDupesCount: enrichedDupes.length,
      asinCoveragePct: enrichedDupes.length > 0 ? Math.round((verifiedAsinDupes.length / enrichedDupes.length) * 100) : 0,
      topClicked,
      recentClicks,
      verifiedAsinDupes,
      priorityMissingAsinDupes,
      recentRequests: cleanRequests.slice(0, 12),
      totalRequestsCount: cleanRequests.length,
      filteredSuspiciousRequestsCount,
    };
  },
};
