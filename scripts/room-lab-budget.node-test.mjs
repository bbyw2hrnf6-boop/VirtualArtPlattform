import assert from 'node:assert/strict';
import test from 'node:test';
import { performanceBudgetOverages } from './lib/performance-budgets.mjs';
import { ROOM_LAB_CEILINGS, roomLabBudget } from './lib/room-lab-budget.mjs';

const manifest = {
  'index.html': { isEntry: true, file: 'index.js', dynamicImports: ['studio'] },
  studio: { file: 'studio.js', imports: ['shared'], css: ['shared.css'] },
  shared: { file: 'shared.js' },
  'room-lab/index.html': {
    isEntry: true, file: 'lab.js', css: ['lab.css', 'shared.css'], imports: ['shared'], dynamicImports: ['scan'],
  },
  scan: { file: 'scan.js', css: ['lab.css'], assets: ['sample.jpg'], imports: ['room-lab/index.html'] },
};
const assets = new Map([
  ['index.js', { gzip: 100 }], ['studio.js', { gzip: 200 }], ['unrelated.js', { gzip: 300 }],
  ['shared.js', { gzip: 500 }], ['shared.css', { gzip: 600 }],
  ['lab.js', { gzip: 20_000 }], ['scan.js', { gzip: 4_000 }], ['lab.css', { gzip: 6_000 }],
]);

test('Room Lab counts exclusive lazy assets once and leaves shared Studio JS and CSS in the main budget', () => {
  const lab = roomLabBudget(manifest, assets);
  assert.deepEqual(lab, { paths: new Set(['lab.js', 'scan.js', 'lab.css']), jsGzip: 24_000, cssGzip: 6_000, captureGzip: 20_000 });
  assert.deepEqual(performanceBudgetOverages(lab, ROOM_LAB_CEILINGS), []);
  const eager = new Map(assets).set('lab.js', { gzip: 21_001 });
  assert.deepEqual(performanceBudgetOverages(roomLabBudget(manifest,eager),ROOM_LAB_CEILINGS), [
    { key: 'captureGzip', actual: 21_001, limit: 21_000 },
  ]);
  const over = new Map(assets).set('scan.js', { gzip: 21_001 }).set('lab.css', { gzip: 6_001 });
  assert.deepEqual(performanceBudgetOverages(roomLabBudget(manifest, over), ROOM_LAB_CEILINGS), [
    { key: 'jsGzip', actual: 41_001, limit: 41_000 },
    { key: 'cssGzip', actual: 6_001, limit: 6_000 },
  ]);
});

test('Room Lab never preloads account services or the 3D runtime when taking photos', () => {
  for (const name of ['firebase','three','roomPlans','PrivateRoomPlans'])
    assert.throws(() => roomLabBudget({ ...manifest, shared: { name, file: 'shared.js' } }, assets), /must defer/);
});

test('incomplete manifest graphs and unmeasured Room Lab files fail closed', () => {
  assert.throws(() => roomLabBudget({}, assets), /Missing Vite entry/);
  assert.throws(() => roomLabBudget({ ...manifest, studio: null }, assets), /Missing manifest dependency/);
  assert.throws(() => roomLabBudget(manifest, new Map()), /Missing or invalid Room Lab asset/);
});
