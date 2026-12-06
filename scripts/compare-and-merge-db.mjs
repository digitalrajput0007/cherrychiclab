import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function parseArgs(argv) {
  const args = { aws: '', target: '', mode: 'compare' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--aws' && argv[i + 1]) args.aws = argv[++i];
    else if (a === '--target' && argv[i + 1]) args.target = argv[++i];
    else if (a === '--merge') args.mode = 'merge';
    else if (a === '--compare-only') args.mode = 'compare';
  }
  return args;
}

const TABLES = [
  'products',
  'dupes',
  'ingredient_rules',
  'shade_matches',
  'product_requests',
  'affiliate_clicks',
];

function inspectDb(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const integrity = db.prepare('PRAGMA integrity_check').all();
  const fk = db.prepare('PRAGMA foreign_key_check').all();
  const counts = {};
  for (const t of TABLES) {
    counts[t] = Number(db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c);
  }
  const prodCols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
  const hasAsin = prodCols.includes('amazon_asin');
  const asinCount = hasAsin
    ? Number(db.prepare("SELECT COUNT(*) AS c FROM products WHERE amazon_asin IS NOT NULL AND amazon_asin != ''").get().c)
    : 0;
  const prodSlugs = new Set(db.prepare('SELECT slug FROM products').all().map((r) => r.slug));
  const dupeSlugs = new Set(db.prepare('SELECT slug FROM dupes').all().map((r) => r.slug));
  const ingSlugs = new Set(db.prepare('SELECT slug FROM ingredient_rules').all().map((r) => r.slug));
  const lastRequest = db.prepare('SELECT id, product_name, created_at FROM product_requests ORDER BY id DESC LIMIT 1').get();
  const lastClick = db.prepare('SELECT id, store, query, clicked_at FROM affiliate_clicks ORDER BY id DESC LIMIT 1').get();
  db.close();

  return {
    integrity: integrity[0]?.integrity_check ?? 'unknown',
    fkErrors: fk.length,
    counts,
    hasAsin,
    asinCount,
    prodSlugs,
    dupeSlugs,
    ingSlugs,
    lastRequest: lastRequest ? { ...lastRequest } : null,
    lastClick: lastClick ? { ...lastClick } : null,
  };
}

function setDiff(a, b) {
  return [...a].filter((x) => !b.has(x));
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.aws || !opts.target) {
  console.error('Usage: node scripts/compare-and-merge-db.mjs --aws <aws-copy.sqlite> --target <oracle.sqlite> [--compare-only | --merge]');
  process.exit(1);
}

const awsPath = path.resolve(opts.aws);
const targetPath = path.resolve(opts.target);

if (!fs.existsSync(awsPath)) {
  console.error(`AWS snapshot not found: ${awsPath}`);
  process.exit(1);
}
if (!fs.existsSync(targetPath)) {
  console.error(`Target DB not found: ${targetPath}`);
  process.exit(1);
}

const awsInfo = inspectDb(awsPath);
const targetInfo = inspectDb(targetPath);

const onlyInAwsProducts = setDiff(awsInfo.prodSlugs, targetInfo.prodSlugs);
const onlyInTargetProducts = setDiff(targetInfo.prodSlugs, awsInfo.prodSlugs);
const onlyInAwsDupes = setDiff(awsInfo.dupeSlugs, targetInfo.dupeSlugs);
const onlyInTargetDupes = setDiff(targetInfo.dupeSlugs, awsInfo.dupeSlugs);
const onlyInAwsIngredients = setDiff(awsInfo.ingSlugs, targetInfo.ingSlugs);

console.log('=== Database Comparison Report ===');
console.log('AWS Snapshot (read-only):', awsPath);
console.log('  integrity:', awsInfo.integrity, '| fkErrors:', awsInfo.fkErrors);
console.log('  counts:', JSON.stringify(awsInfo.counts));
console.log('  hasAsin:', awsInfo.hasAsin, '| asinCount:', awsInfo.asinCount);
console.log('  lastRequest:', JSON.stringify(awsInfo.lastRequest));
console.log('  lastClick:', JSON.stringify(awsInfo.lastClick));
console.log('');
console.log('Oracle Target DB:', targetPath);
console.log('  integrity:', targetInfo.integrity, '| fkErrors:', targetInfo.fkErrors);
console.log('  counts:', JSON.stringify(targetInfo.counts));
console.log('  hasAsin:', targetInfo.hasAsin, '| asinCount:', targetInfo.asinCount);
console.log('  lastRequest:', JSON.stringify(targetInfo.lastRequest));
console.log('  lastClick:', JSON.stringify(targetInfo.lastClick));
console.log('');
console.log('Catalog Slug Diffs:');
console.log('  products only in AWS:', onlyInAwsProducts.length, onlyInAwsProducts.slice(0, 10));
console.log('  products only in Target:', onlyInTargetProducts.length, onlyInTargetProducts.slice(0, 10));
console.log('  dupes only in AWS:', onlyInAwsDupes.length, onlyInAwsDupes.slice(0, 10));
console.log('  dupes only in Target:', onlyInTargetDupes.length, onlyInTargetDupes.slice(0, 10));
console.log('  ingredient_rules only in AWS:', onlyInAwsIngredients.length, onlyInAwsIngredients.slice(0, 10));

if (opts.mode === 'compare') {
  process.exit(0);
}

if (awsInfo.integrity !== 'ok' || targetInfo.integrity !== 'ok' || awsInfo.fkErrors > 0 || targetInfo.fkErrors > 0) {
  console.error(
    `ERROR: Refusing to merge due to DB integrity/FK failure (aws: ${awsInfo.integrity}/fk=${awsInfo.fkErrors}, target: ${targetInfo.integrity}/fk=${targetInfo.fkErrors}).`
  );
  process.exit(1);
}

// Create verified pre-merge backup of target DB
const backupDir = path.join(path.dirname(targetPath), 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const ts = new Date().toISOString().replace(/[:.]/g, '-');
const backupPath = path.join(backupDir, `cherrychic_pre_aws_merge_${ts}.sqlite`);

const preDb = new DatabaseSync(targetPath);
preDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
preDb.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
preDb.close();

const verifyBackup = new DatabaseSync(backupPath, { readOnly: true });
const bCheck = verifyBackup.prepare('PRAGMA integrity_check').all();
verifyBackup.close();
if (bCheck[0]?.integrity_check !== 'ok') {
  console.error('ERROR: Pre-merge backup failed integrity check.');
  process.exit(1);
}
console.log('\nPre-merge backup created and verified:', backupPath);

// Open AWS read-only and Target read-write
const awsDb = new DatabaseSync(awsPath, { readOnly: true });
const targetDb = new DatabaseSync(targetPath);
targetDb.exec('PRAGMA busy_timeout = 10000;');
targetDb.exec('PRAGMA journal_mode = WAL;');
targetDb.exec('PRAGMA foreign_keys = ON;');

let addedRequests = 0;
let addedClicks = 0;

function normalizeCategory(cat) {
  const cleaned = String(cat ?? '').trim().toLowerCase();
  return cleaned || 'skincare';
}

function normalizeRequestKey(productName, category, createdAt) {
  return `${String(productName ?? '').trim()}\u0000${normalizeCategory(category)}\u0000${String(createdAt ?? '').trim()}`;
}

function normalizeClickKey(store, query, clickedAt) {
  return `${String(store ?? 'amazon').trim().toLowerCase()}\u0000${String(query ?? '').trim()}\u0000${String(clickedAt ?? '').trim()}`;
}

targetDb.exec('BEGIN IMMEDIATE;');
try {
  // 1. Merge product_requests (consistently normalizing null/empty/whitespace categories)
  const existingReqs = new Set(
    targetDb
      .prepare('SELECT product_name, category, created_at FROM product_requests')
      .all()
      .map((r) => normalizeRequestKey(r.product_name, r.category, r.created_at))
  );
  const insertReq = targetDb.prepare(
    'INSERT INTO product_requests (product_name, category, created_at) VALUES (?, ?, ?)'
  );
  for (const r of awsDb.prepare('SELECT product_name, category, created_at FROM product_requests ORDER BY id ASC').all()) {
    const prodName = String(r.product_name ?? '').trim();
    const cat = normalizeCategory(r.category);
    const createdAt = String(r.created_at ?? '').trim();
    const key = normalizeRequestKey(prodName, cat, createdAt);
    if (!existingReqs.has(key)) {
      insertReq.run(prodName, cat, createdAt);
      existingReqs.add(key);
      addedRequests++;
    }
  }

  // 2. Merge affiliate_clicks (consistently normalized store/query/timestamp)
  const existingClicks = new Set(
    targetDb
      .prepare('SELECT store, query, clicked_at FROM affiliate_clicks')
      .all()
      .map((c) => normalizeClickKey(c.store, c.query, c.clicked_at))
  );
  const insertClick = targetDb.prepare(
    'INSERT INTO affiliate_clicks (store, query, clicked_at) VALUES (?, ?, ?)'
  );
  for (const c of awsDb.prepare('SELECT store, query, clicked_at FROM affiliate_clicks ORDER BY id ASC').all()) {
    const store = String(c.store ?? 'amazon').trim().toLowerCase() || 'amazon';
    const query = String(c.query ?? '').trim();
    const clickedAt = String(c.clicked_at ?? '').trim();
    const key = normalizeClickKey(store, query, clickedAt);
    if (!existingClicks.has(key)) {
      insertClick.run(store, query, clickedAt);
      existingClicks.add(key);
      addedClicks++;
    }
  }

  targetDb.exec('COMMIT;');
} catch (err) {
  try {
    targetDb.exec('ROLLBACK;');
  } catch {
    // ignore
  }
  awsDb.close();
  targetDb.close();
  console.error('Merge failed and rolled back:', err);
  process.exit(1);
}

awsDb.close();
targetDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
targetDb.close();

const postInfo = inspectDb(targetPath);
if (postInfo.integrity !== 'ok' || postInfo.fkErrors !== 0) {
  console.error(
    `ERROR: Post-merge integrity/FK check failed (integrity=${postInfo.integrity}, fkErrors=${postInfo.fkErrors}). Restore from ${backupPath}`
  );
  process.exit(1);
}
console.log('\nMerge complete:');
console.log('  added product_requests:', addedRequests);
console.log('  added affiliate_clicks:', addedClicks);
console.log('  post-merge counts:', JSON.stringify(postInfo.counts));
console.log('  post-merge integrity:', postInfo.integrity, '| fkErrors:', postInfo.fkErrors);

if (onlyInAwsProducts.length > 0 || onlyInAwsDupes.length > 0 || onlyInAwsIngredients.length > 0) {
  console.warn(
    '\nWARNING: AWS snapshot contains catalog items not in target DB. Review the "only in AWS" slugs above before cutting over DNS.'
  );
}
