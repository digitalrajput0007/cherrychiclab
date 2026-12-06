import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

export const CI_FIXTURE_COUNTS = {
  products: 12,
  dupes: 6,
  ingredient_rules: 5,
  shade_matches: 2,
  product_requests: 2,
  affiliate_clicks: 2,
  asins: 3,
};

const SCHEMA_SQL = `
CREATE TABLE products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    brand TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('skincare', 'makeup', 'perfume', 'foundation')),
    mrp_inr INTEGER NOT NULL,
    size_label TEXT,
    swatch_hex TEXT,
    undertone TEXT CHECK(undertone IN ('warm', 'cool', 'neutral', 'olive') OR undertone IS NULL),
    key_actives_or_notes TEXT,
    inci_tags TEXT,
    is_luxury INTEGER NOT NULL DEFAULT 0,
    amazon_asin TEXT
);

CREATE TABLE dupes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    original_product_id INTEGER NOT NULL,
    dupe_product_id INTEGER NOT NULL,
    match_score INTEGER NOT NULL,
    savings_inr INTEGER NOT NULL,
    comparison_summary TEXT,
    texture_or_longevity_notes TEXT,
    FOREIGN KEY (original_product_id) REFERENCES products(id) ON DELETE CASCADE,
    FOREIGN KEY (dupe_product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE TABLE ingredient_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category TEXT,
    comedogenic_score INTEGER CHECK(comedogenic_score BETWEEN 0 AND 5),
    is_fungal_acne_trigger INTEGER NOT NULL DEFAULT 0,
    clashes_with_slugs TEXT,
    clash_explanation TEXT,
    benefit_summary TEXT
);

CREATE TABLE affiliate_clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    store TEXT NOT NULL,
    query TEXT NOT NULL,
    clicked_at TEXT NOT NULL
);

CREATE TABLE product_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_name TEXT NOT NULL,
    category TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE shade_matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_product_id INTEGER NOT NULL,
    target_product_id INTEGER NOT NULL,
    shade_family TEXT,
    skin_depth TEXT CHECK(skin_depth IN ('Fair', 'Light-Medium', 'Wheatish', 'Medium-Tan', 'Dusky', 'Deep')),
    match_notes TEXT,
    FOREIGN KEY (source_product_id) REFERENCES products(id) ON DELETE CASCADE,
    FOREIGN KEY (target_product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE INDEX idx_products_slug ON products(slug);
CREATE INDEX idx_products_category ON products(category);
CREATE INDEX idx_products_brand ON products(brand);
CREATE INDEX idx_products_is_luxury ON products(is_luxury);
CREATE INDEX idx_products_asin ON products(amazon_asin);
CREATE INDEX idx_dupes_slug ON dupes(slug);
CREATE INDEX idx_dupes_original ON dupes(original_product_id);
CREATE INDEX idx_dupes_dupe ON dupes(dupe_product_id);
CREATE INDEX idx_dupes_savings ON dupes(savings_inr DESC);
CREATE INDEX idx_dupes_match_score ON dupes(match_score DESC);
CREATE INDEX idx_ingredient_rules_slug ON ingredient_rules(slug);
CREATE INDEX idx_ingredient_rules_fa ON ingredient_rules(is_fungal_acne_trigger);
CREATE INDEX idx_affiliate_clicks_store ON affiliate_clicks(store);
CREATE INDEX idx_affiliate_clicks_date ON affiliate_clicks(clicked_at);
CREATE INDEX idx_product_requests_cat ON product_requests(category);
CREATE INDEX idx_shade_matches_source ON shade_matches(source_product_id);
CREATE INDEX idx_shade_matches_target ON shade_matches(target_product_id);
CREATE INDEX idx_shade_matches_depth ON shade_matches(skin_depth);
`;

const SYNTHETIC_PRODUCTS = [
  {
    id: 1,
    slug: 'ci-charlotte-tilbury-pillow-talk',
    brand: 'Charlotte Tilbury',
    name: 'Matte Revolution Lipstick - Pillow Talk',
    category: 'makeup',
    mrp_inr: 3450,
    size_label: '3.5g',
    swatch_hex: '#A76A6E',
    undertone: 'warm',
    key_actives_or_notes: JSON.stringify(['Lipstick Tree Extract', 'Orchid Extract', '3D Glowing Pigments']),
    inci_tags: JSON.stringify(['matte', 'rose-nude']),
    is_luxury: 1,
    amazon_asin: null,
  },
  {
    id: 2,
    slug: 'ci-maybelline-touch-of-spice',
    brand: 'Maybelline New York',
    name: 'Color Sensational Creamy Matte - 660 Touch of Spice',
    category: 'makeup',
    mrp_inr: 329,
    size_label: '3.9g',
    swatch_hex: '#9E6166',
    undertone: 'warm',
    key_actives_or_notes: JSON.stringify(['Shea Butter', 'Honey Nectar', 'Warm Rose Pigments']),
    inci_tags: JSON.stringify(['matte', 'rose-nude']),
    is_luxury: 0,
    amazon_asin: 'B000CITEST',
  },
  {
    id: 3,
    slug: 'ci-estee-lauder-anr',
    brand: 'Estée Lauder',
    name: 'Advanced Night Repair Synchronized Multi-Recovery Complex',
    category: 'skincare',
    mrp_inr: 6500,
    size_label: '30ml',
    swatch_hex: '#D4A373',
    undertone: null,
    key_actives_or_notes: JSON.stringify(['Bifida Ferment Lysate', 'Tripeptide-32', 'Hyaluronic Acid']),
    inci_tags: JSON.stringify(['peptide', 'hyaluronic-acid']),
    is_luxury: 1,
    amazon_asin: null,
  },
  {
    id: 4,
    slug: 'ci-minimalist-multi-peptide',
    brand: 'Minimalist',
    name: 'Multi-Peptides 10% Face Serum',
    category: 'skincare',
    mrp_inr: 699,
    size_label: '30ml',
    swatch_hex: '#E6CCB2',
    undertone: null,
    key_actives_or_notes: JSON.stringify(['Bio-Placenta Peptides', 'Bifida Ferment', 'Hyaluronic Acid']),
    inci_tags: JSON.stringify(['peptide', 'hyaluronic-acid']),
    is_luxury: 0,
    amazon_asin: 'B08MVD6T8V',
  },
  {
    id: 5,
    slug: 'ci-clinique-black-honey',
    brand: 'Clinique',
    name: 'Almost Lipstick - Black Honey',
    category: 'makeup',
    mrp_inr: 2300,
    size_label: '1.9g',
    swatch_hex: '#5E2B33',
    undertone: 'neutral',
    key_actives_or_notes: JSON.stringify(['Castor Seed Oil', 'Candelilla Wax', 'Sheer Berry Pigment']),
    inci_tags: JSON.stringify(['lip-balm', 'sheer-berry']),
    is_luxury: 1,
    amazon_asin: null,
  },
  {
    id: 6,
    slug: 'ci-elf-hydrating-core-ecstatic',
    brand: 'e.l.f. Cosmetics',
    name: 'Hydrating Core Lip Shine - Ecstatic',
    category: 'makeup',
    mrp_inr: 790,
    size_label: '2.8g',
    swatch_hex: '#632F37',
    undertone: 'neutral',
    key_actives_or_notes: JSON.stringify(['Vitamin E', 'Sheer Berry Pigment', 'Candelilla Wax']),
    inci_tags: JSON.stringify(['lip-balm', 'sheer-berry']),
    is_luxury: 0,
    amazon_asin: null,
  },
  {
    id: 7,
    slug: 'ci-mac-studio-fix-nc35',
    brand: 'M.A.C Cosmetics',
    name: 'Studio Fix Fluid SPF 15 - NC35',
    category: 'foundation',
    mrp_inr: 3300,
    size_label: '30ml',
    swatch_hex: '#C89B73',
    undertone: 'warm',
    key_actives_or_notes: JSON.stringify(['Silica Oil-Control', 'SPF 15', 'Golden Wheatish Base']),
    inci_tags: JSON.stringify(['foundation', 'nc35']),
    is_luxury: 1,
    amazon_asin: null,
  },
  {
    id: 8,
    slug: 'ci-maybelline-fit-me-228',
    brand: 'Maybelline New York',
    name: 'Fit Me Matte + Poreless Foundation - 228 Soft Tan',
    category: 'foundation',
    mrp_inr: 649,
    size_label: '30ml',
    swatch_hex: '#C5986F',
    undertone: 'warm',
    key_actives_or_notes: JSON.stringify(['Micro-Powders', 'Golden Wheatish Base', 'Oil-Free Matte']),
    inci_tags: JSON.stringify(['foundation', 'nc35']),
    is_luxury: 0,
    amazon_asin: null,
  },
  {
    id: 9,
    slug: 'ci-mfk-baccarat-rouge-540',
    brand: 'Maison Francis Kurkdjian',
    name: 'Baccarat Rouge 540 Eau de Parfum',
    category: 'perfume',
    mrp_inr: 28500,
    size_label: '70ml',
    swatch_hex: '#B91C1C',
    undertone: null,
    key_actives_or_notes: JSON.stringify(['Top: Saffron, Jasmine', 'Heart: Amberwood, Ambergris', 'Base: Fir Resin, Cedar']),
    inci_tags: JSON.stringify(['amber', 'saffron']),
    is_luxury: 1,
    amazon_asin: null,
  },
  {
    id: 10,
    slug: 'ci-armaf-club-de-nuit-untold',
    brand: 'Armaf',
    name: 'Club de Nuit Untold Eau de Parfum',
    category: 'perfume',
    mrp_inr: 3499,
    size_label: '105ml',
    swatch_hex: '#991B1B',
    undertone: null,
    key_actives_or_notes: JSON.stringify(['Top: Saffron, Jasmine', 'Heart: Amberwood, Ambergris', 'Base: Fir Resin, Cedar']),
    inci_tags: JSON.stringify(['amber', 'saffron']),
    is_luxury: 0,
    amazon_asin: 'B0BYCITEST',
  },
  {
    id: 11,
    slug: 'ci-dior-sauvage-edp',
    brand: 'Dior',
    name: 'Sauvage Eau de Parfum',
    category: 'perfume',
    mrp_inr: 11200,
    size_label: '100ml',
    swatch_hex: '#1E293B',
    undertone: null,
    key_actives_or_notes: JSON.stringify(['Top: Bergamot', 'Heart: Sichuan Pepper, Lavender', 'Base: Ambroxan, Vanilla']),
    inci_tags: JSON.stringify(['fresh', 'ambroxan']),
    is_luxury: 1,
    amazon_asin: null,
  },
  {
    id: 12,
    slug: 'ci-ajmal-kuro-edp',
    brand: 'Ajmal',
    name: 'Kuro Eau de Parfum',
    category: 'perfume',
    mrp_inr: 2200,
    size_label: '90ml',
    swatch_hex: '#334155',
    undertone: null,
    key_actives_or_notes: JSON.stringify(['Top: Bergamot, Pepper', 'Heart: Lavender, Geranium', 'Base: Ambroxan, Vetiver']),
    inci_tags: JSON.stringify(['fresh', 'ambroxan']),
    is_luxury: 0,
    amazon_asin: null,
  },
];

const SYNTHETIC_DUPES = [
  {
    id: 1,
    slug: 'charlotte-tilbury-pillow-talk-dupe',
    original_product_id: 1,
    dupe_product_id: 2,
    match_score: 92,
    savings_inr: 3450 - 329,
    comparison_summary: 'CI synthetic lipstick benchmark comparing warm rose-nude matte finishes.',
    texture_or_longevity_notes: 'Creamy matte comfort lasting 5 hours in humid weather.',
  },
  {
    id: 2,
    slug: 'estee-lauder-advanced-night-repair-dupe',
    original_product_id: 3,
    dupe_product_id: 4,
    match_score: 89,
    savings_inr: 6500 - 699,
    comparison_summary: 'CI synthetic peptide barrier serum comparison targeting hydration and elasticity.',
    texture_or_longevity_notes: 'Lightweight non-sticky serum texture suitable for humid climates.',
  },
  {
    id: 3,
    slug: 'clinique-black-honey-dupe-elf-ecstatic',
    original_product_id: 5,
    dupe_product_id: 6,
    match_score: 94,
    savings_inr: 2300 - 790,
    comparison_summary: 'CI synthetic sheer berry lip balm shade and shine benchmark.',
    texture_or_longevity_notes: 'Balmy sheer tint with buildable berry wash.',
  },
  {
    id: 4,
    slug: 'mac-studio-fix-nc35-foundation-dupe',
    original_product_id: 7,
    dupe_product_id: 8,
    match_score: 90,
    savings_inr: 3300 - 649,
    comparison_summary: 'CI synthetic wheatish warm golden foundation shade and matte finish benchmark.',
    texture_or_longevity_notes: 'Medium-to-full oil-controlling matte wear for 7 hours.',
  },
  {
    id: 5,
    slug: 'baccarat-rouge-540-clone-club-de-nuit-untold',
    original_product_id: 9,
    dupe_product_id: 10,
    match_score: 93,
    savings_inr: 28500 - 3499,
    comparison_summary: 'CI synthetic saffron-amberwood fragrance DNA comparison.',
    texture_or_longevity_notes: 'Strong 10-12+ Hrs beast-mode projection on skin and fabric.',
  },
  {
    id: 6,
    slug: 'dior-sauvage-clone-ajmal-kuro',
    original_product_id: 11,
    dupe_product_id: 12,
    match_score: 88,
    savings_inr: 11200 - 2200,
    comparison_summary: 'CI synthetic bergamot-ambroxan fresh aromatic clone comparison.',
    texture_or_longevity_notes: 'Office-safe 7-9 Hrs fresh projection in summer heat.',
  },
];

const SYNTHETIC_INGREDIENT_RULES = [
  {
    id: 1,
    slug: 'retinol',
    name: 'Retinol',
    category: 'Retinoid',
    comedogenic_score: 0,
    is_fungal_acne_trigger: 0,
    clashes_with_slugs: JSON.stringify(['glycolic-acid']),
    clash_explanation: 'Layering Retinol directly with Glycolic Acid increases barrier irritation and peeling.',
    benefit_summary: 'Promotes cell turnover and smooth texture.',
  },
  {
    id: 2,
    slug: 'glycolic-acid',
    name: 'Glycolic Acid (AHA)',
    category: 'Exfoliant',
    comedogenic_score: 0,
    is_fungal_acne_trigger: 0,
    clashes_with_slugs: JSON.stringify(['retinol']),
    clash_explanation: 'Strong low-pH AHA conflicts with same-routine Retinol on sensitive barriers.',
    benefit_summary: 'Resurfaces dull skin and uneven tone.',
  },
  {
    id: 3,
    slug: 'hyaluronic-acid',
    name: 'Hyaluronic Acid',
    category: 'Humectant',
    comedogenic_score: 0,
    is_fungal_acne_trigger: 0,
    clashes_with_slugs: JSON.stringify([]),
    clash_explanation: null,
    benefit_summary: 'Binds water without clogging pores.',
  },
  {
    id: 4,
    slug: 'niacinamide',
    name: 'Niacinamide (Vitamin B3)',
    category: 'Barrier Support',
    comedogenic_score: 0,
    is_fungal_acne_trigger: 0,
    clashes_with_slugs: JSON.stringify([]),
    clash_explanation: null,
    benefit_summary: 'Balances sebum and supports ceramide synthesis.',
  },
  {
    id: 5,
    slug: 'coconut-oil',
    name: 'Coconut Oil (Cocos Nucifera)',
    category: 'Emollient Lipid',
    comedogenic_score: 4,
    is_fungal_acne_trigger: 1,
    clashes_with_slugs: JSON.stringify([]),
    clash_explanation: 'Long-chain fatty acids feed Malassezia yeast and score 4/5 comedogenic.',
    benefit_summary: 'Heavy occlusive suitable only for very dry body skin.',
  },
];

const SYNTHETIC_SHADE_MATCHES = [
  {
    id: 1,
    source_product_id: 7,
    target_product_id: 8,
    shade_family: 'NC35 Golden Wheatish',
    skin_depth: 'Wheatish',
    match_notes: 'Matches warm golden NC35 undertone without oxidizing grey.',
  },
  {
    id: 2,
    source_product_id: 1,
    target_product_id: 2,
    shade_family: 'NC25 Warm Rose Nude',
    skin_depth: 'Light-Medium',
    match_notes: 'CI fixture secondary shade depth entry.',
  },
];

const SYNTHETIC_REQUESTS = [
  { id: 1, product_name: 'CI Fixture Sample Request A', category: 'skincare', created_at: '2026-12-01 10:00:00' },
  { id: 2, product_name: 'CI Fixture Sample Request B', category: 'perfume', created_at: '2026-12-02 11:00:00' },
];

const SYNTHETIC_CLICKS = [
  { id: 1, store: 'amazon', query: 'Minimalist Multi Peptides 10 Face Serum', clicked_at: '2026-12-01 10:05:00' },
  { id: 2, store: 'nykaa', query: 'Maybelline New York Touch of Spice', clicked_at: '2026-12-02 11:05:00' },
];

export function createCiDatabase(targetPath) {
  const resolvedOut = path.resolve(targetPath);
  const forbiddenProdPath = path.resolve(process.cwd(), 'data', 'cherrychic.sqlite');
  if (resolvedOut === forbiddenProdPath) {
    throw new Error(`Refusing to write synthetic CI database over production path: ${forbiddenProdPath}`);
  }

  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${resolvedOut}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }

  const db = new DatabaseSync(resolvedOut);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA_SQL);

  db.exec('BEGIN IMMEDIATE;');
  try {
    const insertProduct = db.prepare(`
      INSERT INTO products (
        id, slug, brand, name, category, mrp_inr, size_label, swatch_hex,
        undertone, key_actives_or_notes, inci_tags, is_luxury, amazon_asin
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const p of SYNTHETIC_PRODUCTS) {
      insertProduct.run(
        p.id, p.slug, p.brand, p.name, p.category, p.mrp_inr, p.size_label, p.swatch_hex,
        p.undertone, p.key_actives_or_notes, p.inci_tags, p.is_luxury, p.amazon_asin
      );
    }

    const insertDupe = db.prepare(`
      INSERT INTO dupes (
        id, slug, original_product_id, dupe_product_id, match_score,
        savings_inr, comparison_summary, texture_or_longevity_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const d of SYNTHETIC_DUPES) {
      insertDupe.run(
        d.id, d.slug, d.original_product_id, d.dupe_product_id, d.match_score,
        d.savings_inr, d.comparison_summary, d.texture_or_longevity_notes
      );
    }

    const insertRule = db.prepare(`
      INSERT INTO ingredient_rules (
        id, slug, name, category, comedogenic_score, is_fungal_acne_trigger,
        clashes_with_slugs, clash_explanation, benefit_summary
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of SYNTHETIC_INGREDIENT_RULES) {
      insertRule.run(
        r.id, r.slug, r.name, r.category, r.comedogenic_score, r.is_fungal_acne_trigger,
        r.clashes_with_slugs, r.clash_explanation, r.benefit_summary
      );
    }

    const insertShade = db.prepare(`
      INSERT INTO shade_matches (
        id, source_product_id, target_product_id, shade_family, skin_depth, match_notes
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const s of SYNTHETIC_SHADE_MATCHES) {
      insertShade.run(
        s.id, s.source_product_id, s.target_product_id, s.shade_family, s.skin_depth, s.match_notes
      );
    }

    const insertReq = db.prepare(
      'INSERT INTO product_requests (id, product_name, category, created_at) VALUES (?, ?, ?, ?)'
    );
    for (const req of SYNTHETIC_REQUESTS) {
      insertReq.run(req.id, req.product_name, req.category, req.created_at);
    }

    const insertClick = db.prepare(
      'INSERT INTO affiliate_clicks (id, store, query, clicked_at) VALUES (?, ?, ?, ?)'
    );
    for (const click of SYNTHETIC_CLICKS) {
      insertClick.run(click.id, click.store, click.query, click.clicked_at);
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    db.close();
    throw err;
  }

  const integrity = db.prepare('PRAGMA integrity_check').all();
  if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
    db.close();
    throw new Error(`Synthetic CI DB integrity check failed: ${JSON.stringify(integrity)}`);
  }
  const fk = db.prepare('PRAGMA foreign_key_check').all();
  if (fk.length > 0) {
    db.close();
    throw new Error(`Synthetic CI DB foreign key check failed: ${JSON.stringify(fk)}`);
  }

  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  db.close();
  return resolvedOut;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  let outArg = '';
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--out' && process.argv[i + 1]) {
      outArg = process.argv[++i];
    }
  }
  const target = outArg || process.env.DATABASE_PATH || process.env.CHERRYCHIC_DB_PATH;
  if (!target) {
    console.error('Usage: node scripts/create-ci-database.mjs --out <temp-sqlite-path>');
    process.exit(1);
  }
  const createdPath = createCiDatabase(target);
  console.log(`Created synthetic CI SQLite database at ${createdPath}`);
}
