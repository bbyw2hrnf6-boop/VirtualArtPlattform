import { gzipSync } from 'node:zlib';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PERFORMANCE_RELEASE_CEILINGS,
  PERFORMANCE_TARGETS,
  assertAdminLazyBoundary,
  assertDeferredStoryLazyBoundary,
  assertPublicEntryLazyBoundary,
  initialAssetReferences,
  performanceBudgetOverages,
} from './lib/performance-budgets.mjs';
import { ROOM_LAB_CEILINGS, roomLabBudget } from './lib/room-lab-budget.mjs';

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../dist/', import.meta.url));
const files = [];
function walk(directory) {
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) walk(path);
    else files.push(path);
  }
}
walk(root);

const assets = files
  .filter((file) => /\.(js|css)$/.test(file))
  .map((file) => {
    const bytes = readFileSync(file);
    return { file: relative(root, file), raw: bytes.length, gzip: gzipSync(bytes).length };
  });
const assetByPath = new Map(assets.map((asset) => [asset.file, asset]));
const initial = initialAssetReferences(readFileSync(join(root, 'index.html'), 'utf8'));
const initialAssets = (paths, kind) => paths.map((path) => {
  const asset = assetByPath.get(path);
  if (!asset) throw new Error(`Built index references missing ${kind} asset: ${path}`);
  return asset;
});
const initialJs = initialAssets(initial.js, 'JavaScript');
const initialCss = initialAssets(initial.css, 'CSS');
const initialJsPaths = new Set(initial.js);
const manifest = JSON.parse(readFileSync(join(root, '.vite/manifest.json'), 'utf8'));
assertPublicEntryLazyBoundary(manifest);
assertDeferredStoryLazyBoundary(manifest);
const adminAssets = assertAdminLazyBoundary(manifest);
const adminJsGzip = assetByPath.get(adminAssets.js)?.gzip;
const adminCssGzip = adminAssets.css.reduce((sum, path) => sum + (assetByPath.get(path)?.gzip ?? Number.NaN), 0);
if (!Number.isFinite(adminJsGzip) || !Number.isFinite(adminCssGzip) || adminJsGzip > 12_000 || adminCssGzip > 5_000)
  throw new Error('Lazy admin console exceeds its explicit 12KB JS / 5KB CSS gzip budget.');
const lab = roomLabBudget(manifest, assetByPath);
const main = assets.filter((asset) => !lab.paths.has(asset.file));
const js = main.filter((asset) => asset.file.endsWith('.js'));
const css = main.filter((asset) => asset.file.endsWith('.css'));
const totals = {
  jsGzip: js.reduce((sum, asset) => sum + asset.gzip, 0),
  cssGzip: css.reduce((sum, asset) => sum + asset.gzip, 0),
  largestLazyGzip: Math.max(0, ...js.filter((asset) => !initialJsPaths.has(asset.file)).map((asset) => asset.gzip)),
  entryGzip: initialJs.reduce((sum, asset) => sum + asset.gzip, 0),
  entryCssGzip: initialCss.reduce((sum, asset) => sum + asset.gzip, 0),
};
const releaseFailures = [
  ...performanceBudgetOverages(totals, PERFORMANCE_RELEASE_CEILINGS),
  ...performanceBudgetOverages(lab, ROOM_LAB_CEILINGS).map((failure) => ({ ...failure, key: `roomLab.${failure.key}` })),
];
const targetMisses = performanceBudgetOverages(totals, PERFORMANCE_TARGETS);

console.log('LIEUVA performance budget (Firebase/account services lazy; bounded lazy admin addition)');
console.table({
  'main JS gzip': { bytes: totals.jsGzip, ceiling: PERFORMANCE_RELEASE_CEILINGS.jsGzip, target: PERFORMANCE_TARGETS.jsGzip },
  'main CSS gzip': { bytes: totals.cssGzip, ceiling: PERFORMANCE_RELEASE_CEILINGS.cssGzip, target: PERFORMANCE_TARGETS.cssGzip },
  'Room Lab capture JS': { bytes: lab.captureGzip, ceiling: ROOM_LAB_CEILINGS.captureGzip, target: '-' },
  'Room Lab JS gzip': { bytes: lab.jsGzip, ceiling: ROOM_LAB_CEILINGS.jsGzip, target: '-' },
  'Room Lab CSS gzip': { bytes: lab.cssGzip, ceiling: ROOM_LAB_CEILINGS.cssGzip, target: '-' },
  'largest lazy JS gzip': { bytes: totals.largestLazyGzip, ceiling: PERFORMANCE_RELEASE_CEILINGS.largestLazyGzip, target: PERFORMANCE_TARGETS.largestLazyGzip },
  'entry JS gzip': { bytes: totals.entryGzip, ceiling: PERFORMANCE_RELEASE_CEILINGS.entryGzip, target: PERFORMANCE_TARGETS.entryGzip },
  'entry CSS gzip': { bytes: totals.entryCssGzip, ceiling: PERFORMANCE_RELEASE_CEILINGS.entryCssGzip, target: PERFORMANCE_TARGETS.entryCssGzip },
});
for (const { key, actual, limit } of targetMisses)
  console.warn(`PERFORMANCE TARGET OPEN: ${key} is ${actual} bytes; target is ${limit}.`);
for (const { key, actual, limit } of releaseFailures)
  console.error(`PERFORMANCE REGRESSION: ${key} is ${actual} bytes; enforced ceiling is ${limit}.`);

if (releaseFailures.length || (targetMisses.length && process.env.LIEUVA_STRICT_PERFORMANCE_BUDGET === '1'))
  process.exitCode = 1;
