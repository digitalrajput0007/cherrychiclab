import fs from 'fs';
import path from 'path';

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

export interface DupeRecord {
  id: number;
  slug: string;
  original_product_id: number;
  dupe_product_id: number;
  match_score: number;
  savings_inr: number;
  comparison_summary: string;
  texture_or_longevity_notes: string;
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

export interface ShadeMatchRecord {
  id: number;
  source_product_id: number;
  target_product_id: number;
  shade_family: string;
  skin_depth: string;
  match_notes: string;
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

interface RawDatabase {
  products: Product[];
  dupes: DupeRecord[];
  ingredient_rules: IngredientRule[];
  shade_matches: ShadeMatchRecord[];
  product_requests: ProductRequest[];
  affiliate_clicks: AffiliateClick[];
}

const dbPath = path.resolve(process.cwd(), 'data/db.json');
const rawDb: RawDatabase = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));

const productById = new Map<number, Product>();
for (const p of rawDb.products) {
  productById.set(p.id, p);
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

const enrichedDupes: EnrichedDupe[] = rawDb.dupes
  .map((d): EnrichedDupe | null => {
    const orig = productById.get(d.original_product_id);
    const dupe = productById.get(d.dupe_product_id);
    if (!orig || !dupe) return null;
    const computedSavings = Math.max(0, Number(orig.mrp_inr) - Number(dupe.mrp_inr));
    const row: EnrichedDupe = {
      id: d.id,
      slug: d.slug,
      match_score: d.match_score,
      savings_inr: computedSavings,
      comparison_summary: d.comparison_summary,
      texture_or_longevity_notes: d.texture_or_longevity_notes,
      orig_id: orig.id,
      orig_name: orig.name,
      orig_brand: orig.brand,
      orig_mrp: orig.mrp_inr,
      orig_size: orig.size_label,
      orig_swatch: orig.swatch_hex,
      orig_cat: orig.category,
      orig_actives: orig.key_actives_or_notes,
      orig_asin: orig.amazon_asin ?? null,
      dupe_id: dupe.id,
      dupe_name: dupe.name,
      dupe_brand: dupe.brand,
      dupe_mrp: dupe.mrp_inr,
      dupe_size: dupe.size_label,
      dupe_swatch: dupe.swatch_hex,
      dupe_cat: dupe.category,
      dupe_actives: dupe.key_actives_or_notes,
      dupe_asin: dupe.amazon_asin ?? null,
    };
    row.sub_category = categorizeDupe(row);
    return row;
  })
  .filter((d): d is EnrichedDupe => d !== null);

const enrichedShadeMatches: EnrichedShadeMatch[] = rawDb.shade_matches
  .map((sm): EnrichedShadeMatch | null => {
    const src = productById.get(sm.source_product_id);
    const tgt = productById.get(sm.target_product_id);
    if (!src || !tgt) return null;
    return {
      id: sm.id,
      shade_family: sm.shade_family,
      skin_depth: sm.skin_depth,
      match_notes: sm.match_notes,
      src_id: src.id,
      src_name: src.name,
      src_brand: src.brand,
      src_mrp: src.mrp_inr,
      src_swatch: src.swatch_hex,
      src_undertone: src.undertone,
      src_size: src.size_label,
      tgt_id: tgt.id,
      tgt_name: tgt.name,
      tgt_brand: tgt.brand,
      tgt_mrp: tgt.mrp_inr,
      tgt_swatch: tgt.swatch_hex,
      tgt_undertone: tgt.undertone,
      tgt_size: tgt.size_label,
    };
  })
  .filter((s): s is EnrichedShadeMatch => s !== null)
  .sort((a, b) => a.skin_depth.localeCompare(b.skin_depth));

const sortedIngredientRules: IngredientRule[] = [...rawDb.ingredient_rules].sort((a, b) =>
  a.name.localeCompare(b.name)
);

const productRequests: ProductRequest[] = [...rawDb.product_requests];
const affiliateClicks: AffiliateClick[] = [...rawDb.affiliate_clicks];

function matchesQuery(d: EnrichedDupe, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const corpus = `${d.orig_brand} ${d.orig_name} ${d.dupe_brand} ${d.dupe_name} ${d.comparison_summary} ${d.orig_actives ?? ''} ${d.dupe_actives ?? ''}`.toLowerCase();
  return corpus.includes(needle);
}

function persistDbSafely(): void {
  try {
    rawDb.product_requests = productRequests;
    rawDb.affiliate_clicks = affiliateClicks;
    fs.writeFileSync(dbPath, JSON.stringify(rawDb, null, 2), 'utf-8');
  } catch {
    // Ignore disk write issues in read-only environments
  }
}

export interface TopClickedItem {
  query: string;
  clicks: number;
  stores: Record<string, number>;
  matchedDupeSlug: string | null;
  matchedDupeId: number | null;
  matchedDupeName: string | null;
  matchedDupeBrand: string | null;
  matchedAsin: string | null;
  matchedCat: string | null;
}

export interface ClickInsightsSummary {
  totalClicks: number;
  storeBreakdown: { store: string; count: number; pct: number }[];
  directAsinDupesCount: number;
  totalDupesCount: number;
  asinCoveragePct: number;
  topClicked: TopClickedItem[];
  verifiedAsinDupes: EnrichedDupe[];
  priorityMissingAsinDupes: EnrichedDupe[];
  recentRequests: ProductRequest[];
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
    const nextId = productRequests.length > 0 ? productRequests[productRequests.length - 1].id + 1 : 1;
    const entry: ProductRequest = {
      id: nextId,
      product_name: productName.slice(0, 255),
      category: category.slice(0, 50),
      created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
    };
    productRequests.push(entry);
    persistDbSafely();
    return entry;
  },

  logAffiliateClick(store: string, query: string): AffiliateClick {
    const nextId = affiliateClicks.length > 0 ? affiliateClicks[affiliateClicks.length - 1].id + 1 : 1;
    const entry: AffiliateClick = {
      id: nextId,
      store,
      query: query.slice(0, 255),
      clicked_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
    };
    affiliateClicks.push(entry);
    persistDbSafely();
    return entry;
  },

  updateProductAsin(productId: number, asin: string): { ok: boolean; product?: Product } {
    const clean = asin.trim().toUpperCase();
    if (clean !== '' && !/^[A-Z0-9]{10}$/.test(clean)) {
      return { ok: false };
    }
    const prod = productById.get(productId);
    if (!prod) return { ok: false };
    prod.amazon_asin = clean || null;

    for (const d of enrichedDupes) {
      if (d.dupe_id === productId) d.dupe_asin = prod.amazon_asin ?? null;
      if (d.orig_id === productId) d.orig_asin = prod.amazon_asin ?? null;
    }
    persistDbSafely();
    return { ok: true, product: prod };
  },

  getClickInsights(): ClickInsightsSummary {
    const totalClicks = affiliateClicks.length;
    const storeMap = new Map<string, number>();
    const queryMap = new Map<string, { clicks: number; stores: Record<string, number> }>();

    for (const c of affiliateClicks) {
      const st = (c.store || 'amazon').toLowerCase();
      storeMap.set(st, (storeMap.get(st) || 0) + 1);

      const q = (c.query || '').trim();
      if (!q) continue;
      const existing = queryMap.get(q) || { clicks: 0, stores: {} };
      existing.clicks += 1;
      existing.stores[st] = (existing.stores[st] || 0) + 1;
      queryMap.set(q, existing);
    }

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

    return {
      totalClicks,
      storeBreakdown,
      directAsinDupesCount: verifiedAsinDupes.length,
      totalDupesCount: enrichedDupes.length,
      asinCoveragePct: enrichedDupes.length > 0 ? Math.round((verifiedAsinDupes.length / enrichedDupes.length) * 100) : 0,
      topClicked,
      verifiedAsinDupes,
      priorityMissingAsinDupes,
      recentRequests: [...productRequests].reverse().slice(0, 12),
    };
  },
};

