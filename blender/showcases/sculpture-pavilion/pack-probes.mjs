// Convert linear-light Cycles panoramas to one browser asset.
// Run from the repository root with Node 22 and build-time sharp 0.34.5.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { FloatType } from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

const sharp = createRequire(import.meta.url)('sharp');
const forest = process.argv.includes('--forest');
const id = forest ? 'forest-fold-house' : 'sculpture-pavilion';
const names = forest ? ['forest-day', 'forest-night'] : ['pavilion-A', 'pavilion-B', 'pavilion-C'];
const width = 512, height = 256;
const raw = { width, height: height * names.length, channels: 3 };
const packed = Buffer.alloc(raw.width * raw.height * 3);
const output = 'public/assets/showcases/' + id + '/probes-v1.webp';
const loader = new EXRLoader().setDataType(FloatType);
for (const [i, room] of names.entries()) {
  const file = readFileSync('artifacts/forest-v9/' + room + '.exr');
  const src = loader.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  assert.equal(src.width, 2 * width);
  assert.equal(src.height, 2 * height);
  assert.equal(src.data.length, src.width * src.height * 4);
  // EXRLoader reads scanlines bottom first, already aligned with DataTexture.
  // Box filter in scene-linear space before encoding opaque logarithmic RGB.
  let peak = 0, total = 0, decoded = 0, clipped = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    for (let c = 0; c < 3; c++) {
      const p = (2 * y * src.width + 2 * x) * 4 + c, q = p + src.width * 4;
      const value = Math.max(0, (src.data[p] + src.data[p+4] + src.data[q] + src.data[q+4]) / 4);
      assert(Number.isFinite(value));
      const bounded = Math.min(value, 256 - 1 / 256);
      if (bounded < value) clipped++;
      const code = Math.round(Math.log2(1 + 256 * bounded) * 255 / 16);
      packed[((i * height + y) * width + x) * 3 + c] = code;
      peak = Math.max(peak, value);
      total += bounded;
      decoded += (2 ** (code * 16 / 255) - 1) / 256;
    }
  }
  assert(peak > (room === 'forest-night' ? .001 : 1));
  assert(clipped < width * height * 3 * .01, 'Too much radiance clipped');
  assert(Math.abs(decoded / total - 1) < .03, 'Unexpected light loss in HDR quantization');
  console.log({ room, peak, clipped, mean: total / (width * height * 3), decodedRatio: decoded / total });
}
const webp = await sharp(packed, { raw }).webp({ lossless: true, effort: 6 }).toBuffer();
assert((await sharp(webp).raw().toBuffer()).equals(packed));
writeFileSync(output, webp);
console.log(output, webp.length);
