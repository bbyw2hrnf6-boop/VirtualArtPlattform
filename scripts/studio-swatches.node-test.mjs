import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

test('Studio palette fits a 96 KiB texture preview budget and its 7×7 layout', () => {
  const bytes = readFileSync(new URL('../public/assets/materials/studio-finishes-v1.webp', import.meta.url));
  assert.ok(bytes.byteLength < 96 * 1024);
  assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8 ');
  assert.equal(bytes.readUInt16LE(26), 7 * 224);
  assert.equal(bytes.readUInt16LE(28), 7 * 128);
});
