import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const rootDir = process.cwd();
const dbPath = path.resolve(process.env.DATABASE_PATH || process.env.CHERRYCHIC_DB_PATH || path.join(rootDir, 'data/cherrychic.sqlite'));
const jsonPath = path.resolve(rootDir, 'data/db.json');
const backupDir = path.join(path.dirname(dbPath), 'backups');

const TABLES = [
  'products',
  'dupes',
  'ingredient_rules',
  'shade_matches',
  'product_requests',
  'affiliate_clicks',
];

function getCounts(db) {
  const counts = {};
  for (const t of TABLES) {
    counts[t] = Number(db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c);
  }
  return counts;
}

function assertIntegrity(db, label) {
  const integrity = db.prepare('PRAGMA integrity_check').all();
  if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
    throw new Error(`${label} failed integrity_check: ${JSON.stringify(integrity)}`);
  }
  const fk = db.prepare('PRAGMA foreign_key_check').all();
  if (fk.length > 0) {
    throw new Error(`${label} failed foreign_key_check: ${JSON.stringify(fk)}`);
  }
}

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}`);
  process.exit(1);
}

const verifyOnly = process.argv.includes('--verify-only');

if (verifyOnly) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  assertIntegrity(db, 'Database');
  const counts = getCounts(db);
  const cols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
  const hasAsin = cols.includes('amazon_asin');
  const asinCount = hasAsin
    ? Number(db.prepare("SELECT COUNT(*) AS c FROM products WHERE amazon_asin IS NOT NULL AND amazon_asin != ''").get().c)
    : 0;
  db.close();
  console.log(JSON.stringify({ status: 'ok', dbPath, counts, hasAsin, asinCount }, null, 2));
  process.exit(0);
}

// 1. Open source DB, inspect before-state, checkpoint WAL, and create verified backup
const srcDb = new DatabaseSync(dbPath);
assertIntegrity(srcDb, 'Pre-migration SQLite DB');
const beforeCounts = getCounts(srcDb);
srcDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');

fs.mkdirSync(backupDir, { recursive: true });
const ts = new Date().toISOString().replace(/[:.]/g, '-');
const backupPath = path.join(backupDir, `cherrychic_pre_migration_${ts}.sqlite`);
srcDb.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
srcDb.close();

// 2. Verify backup integrity and counts
const backupDb = new DatabaseSync(backupPath, { readOnly: true });
assertIntegrity(backupDb, 'Backup SQLite DB');
const backupCounts = getCounts(backupDb);
backupDb.close();

for (const t of TABLES) {
  if (backupCounts[t] !== beforeCounts[t]) {
    throw new Error(`Backup count mismatch on ${t}: ${backupCounts[t]} vs ${beforeCounts[t]}`);
  }
}

console.log('Backup created and verified:', backupPath);
console.log('Before counts:', JSON.stringify(beforeCounts));

// 3. Perform safe transactional migration
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA busy_timeout = 10000;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');

const rawJson = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) : null;

db.exec('BEGIN IMMEDIATE;');
try {
  const cols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
  let addedAsinColumn = false;
  if (!cols.includes('amazon_asin')) {
    db.exec('ALTER TABLE products ADD COLUMN amazon_asin TEXT;');
    addedAsinColumn = true;
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_products_asin ON products(amazon_asin);');

  let asinsUpdated = 0;
  if (rawJson && Array.isArray(rawJson.products)) {
    const updateAsinStmt = db.prepare(
      "UPDATE products SET amazon_asin = ? WHERE id = ? AND (amazon_asin IS NULL OR amazon_asin = '')"
    );
    for (const p of rawJson.products) {
      if (p.amazon_asin && /^[A-Z0-9]{10}$/i.test(String(p.amazon_asin).trim())) {
        const res = updateAsinStmt.run(String(p.amazon_asin).trim().toUpperCase(), p.id);
        asinsUpdated += Number(res.changes || 0);
      }
    }
  }

  // Recompute savings_inr from product MRPs where inconsistent
  const savingsResult = db
    .prepare(`
      UPDATE dupes
      SET savings_inr = MAX(
        0,
        (SELECT mrp_inr FROM products WHERE id = dupes.original_product_id) -
        (SELECT mrp_inr FROM products WHERE id = dupes.dupe_product_id)
      )
      WHERE savings_inr != MAX(
        0,
        (SELECT mrp_inr FROM products WHERE id = dupes.original_product_id) -
        (SELECT mrp_inr FROM products WHERE id = dupes.dupe_product_id)
      )
    `)
    .run();

  db.exec('COMMIT;');

  // 4. Post-migration integrity & count verification
  assertIntegrity(db, 'Post-migration SQLite DB');
  const afterCounts = getCounts(db);
  for (const t of TABLES) {
    if (afterCounts[t] !== beforeCounts[t]) {
      throw new Error(`Post-migration count mismatch on ${t}: ${afterCounts[t]} vs ${beforeCounts[t]}`);
    }
  }

  const totalAsins = Number(
    db.prepare("SELECT COUNT(*) AS c FROM products WHERE amazon_asin IS NOT NULL AND amazon_asin != ''").get().c
  );

  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  db.close();

  console.log('Migration completed successfully:');
  console.log('  addedAsinColumn:', addedAsinColumn);
  console.log('  asinsUpdated:', asinsUpdated);
  console.log('  totalAsinsInDb:', totalAsins);
  console.log('  savingsRowsCorrected:', Number(savingsResult.changes || 0));
  console.log('  afterCounts:', JSON.stringify(afterCounts));
} catch (err) {
  try {
    db.exec('ROLLBACK;');
  } catch {
    // ignore rollback error
  }
  db.close();
  console.error('Migration failed and rolled back:', err);
  process.exit(1);
}
