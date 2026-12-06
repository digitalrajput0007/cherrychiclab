import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const serverBundle = path.join(distDir, 'server.mjs');
const outTarball = path.join(distDir, 'cherrychic-release.tar.gz');

const FORBIDDEN_PATTERNS = [
  /\.sqlite($|-)/i,
  /\.db($|-)/i,
  /^data\//i,
  /db\.json$/i,
  /\.env/i,
  /backups?\//i,
  /create-ci-database/i,
  /\.test\./i,
  /\.ts$/i,
  /^src\//i,
  /^tests\//i,
  /^node_modules\//i,
];

if (!fs.existsSync(serverBundle)) {
  console.log('Building production bundle dist/server.mjs...');
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
    cwd: rootDir,
    stdio: 'inherit',
  });
}

if (!fs.existsSync(serverBundle)) {
  console.error('ERROR: dist/server.mjs missing after build.');
  process.exit(1);
}

const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cherrychic-release-'));

function collectRelativeFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectRelativeFiles(full, base));
    } else {
      out.push(path.relative(base, full).replace(/\\/g, '/'));
    }
  }
  return out;
}

try {
  // Include ONLY compiled/runtime files (strictly excludes data/, *.sqlite, db.json, .env*, src/, tests/)
  const filesToCopy = [
    'package.json',
    'package-lock.json',
    'dist/server.mjs',
    'scripts/migrate-sqlite.mjs',
    'scripts/compare-and-merge-db.mjs',
  ];

  const dirsToCopy = [
    'views',
    'public',
    'deploy',
  ];

  for (const rel of filesToCopy) {
    const src = path.join(rootDir, rel);
    if (!fs.existsSync(src)) {
      throw new Error(`Required release file missing: ${rel}`);
    }
    const dest = path.join(stageDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }

  for (const rel of dirsToCopy) {
    const src = path.join(rootDir, rel);
    if (!fs.existsSync(src)) {
      throw new Error(`Required release directory missing: ${rel}`);
    }
    fs.cpSync(src, path.join(stageDir, rel), { recursive: true });
  }

  // Safety guard: verify no database, secret, backup, or dev-only file entered the staging directory
  const stagedFiles = collectRelativeFiles(stageDir);
  for (const rel of stagedFiles) {
    for (const pattern of FORBIDDEN_PATTERNS) {
      if (pattern.test(rel)) {
        throw new Error(`Forbidden file detected in release staging directory: ${rel} (matched ${pattern})`);
      }
    }
  }

  if (fs.existsSync(outTarball)) {
    fs.unlinkSync(outTarball);
  }

  execFileSync('tar', ['-czf', outTarball, '-C', stageDir, '.'], { stdio: 'inherit' });
  const sizeKb = (fs.statSync(outTarball).size / 1024).toFixed(1);
  console.log(`Created production release artifact: ${outTarball} (${sizeKb} KB, ${stagedFiles.length} files, zero DB/env files)`);
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
