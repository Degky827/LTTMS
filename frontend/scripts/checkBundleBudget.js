/**
 * Automated per-page First Load JS bundle budget check (200 KB gzipped max).
 * Reads .next/build-manifest.json produced by `next build`.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BUDGET_BYTES = Number(process.env.BUNDLE_BUDGET_BYTES || 200 * 1024);
const nextDir = path.resolve(__dirname, '../.next');
const manifestPath = path.join(nextDir, 'build-manifest.json');

if (!fs.existsSync(manifestPath)) {
  console.error('Missing .next/build-manifest.json — run `npm run build` first.');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const pages = manifest.pages || {};
const gzipCache = new Map();

function getGzipSize(relFile) {
  if (gzipCache.has(relFile)) return gzipCache.get(relFile);
  const fullPath = path.join(nextDir, relFile);
  if (!fs.existsSync(fullPath) || !relFile.endsWith('.js')) {
    gzipCache.set(relFile, 0);
    return 0;
  }
  const gz = zlib.gzipSync(fs.readFileSync(fullPath)).length;
  gzipCache.set(relFile, gz);
  return gz;
}

const appFiles = new Set(pages['/_app'] || []);
let failed = false;
const results = [];

for (const [route, files] of Object.entries(pages)) {
  if (route === '/_app' || route === '/_document' || route === '/_error') continue;
  const uniqueFiles = new Set([...appFiles, ...(files || [])]);
  let totalGzip = 0;
  for (const f of uniqueFiles) {
    totalGzip += getGzipSize(f);
  }
  results.push({ route, totalGzip });
  if (totalGzip > BUDGET_BYTES) {
    failed = true;
    console.error(`OVER BUDGET: ${route} = ${(totalGzip / 1024).toFixed(1)} KB gzipped (limit ${(BUDGET_BYTES / 1024).toFixed(0)} KB)`);
  }
}

results.sort((a, b) => b.totalGzip - a.totalGzip);
const top = results[0];
console.log(`Checked ${results.length} routes; largest First Load JS gzipped: ${top ? `${top.route} (${(top.totalGzip / 1024).toFixed(1)} KB)` : 'none'} / limit ${(BUDGET_BYTES / 1024).toFixed(0)} KB.`);

if (failed) process.exit(1);
