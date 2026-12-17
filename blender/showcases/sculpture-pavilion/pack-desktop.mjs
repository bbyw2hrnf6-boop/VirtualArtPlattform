// Derive both browser GLBs from retained meshopt exports and original Cycles PNGs.
// Run at repository root with Node 22 and build-time sharp 0.34.5.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { applyIvory, traceIvory } from './ivory.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const base = 'public/assets/showcases/sculpture-pavilion/sculpture-pavilion-';
const align = (n, multiple = 8) => Math.ceil(n / multiple) * multiple;
const slice = (bytes, view) => bytes.subarray(view.byteOffset, view.byteOffset + view.byteLength);
const compressed = view => view.extensions.EXT_meshopt_compression;
const roomMap = /^(?:[ABC]_architecture|[AC]_floor)_transport$/;
const toMiB = pixels => (pixels * 4 * (4 / 3) / 1048576).toFixed(1);

function parse(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const end = 20 + bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20, end));
  const bin = bytes.subarray(end + 8);
  assert.equal(bin.length, doc.buffers[0].byteLength);
  return { doc, bin };
}

const original = parse(readFileSync(base + 'desktop.glb'));
const mobile = parse(readFileSync(base + 'mobile.glb'));
const doc = structuredClone(original.doc);
// The authoring export places all embedded JPEGs before the compressed geometry.
// The virtual meshopt fallback buffer is never written to the binary chunk.
const images = doc.images.length;
assert.equal(images, 19);
assert(doc.bufferViews.slice(0, images).every(v => v.buffer === 0));
const meshViews = doc.bufferViews.slice(images);
assert(meshViews.every(v => v.buffer === 1 && compressed(v).buffer === 0));
const start = Math.min(...meshViews.map(v => compressed(v).byteOffset));
const chunks = [];
let length = 0, before = 0, after = 0, changed = 0;
for (const [i, image] of doc.images.entries()) {
  assert.equal(image.bufferView, i);
  assert.equal(image.mimeType, 'image/jpeg');
  const view = doc.bufferViews[i];
  let payload = slice(original.bin, view);
  const { width, height } = await sharp(payload).metadata();
  before += width * height;
  if (roomMap.test(image.name)) {
    const file = 'blender/showcases/sculpture-pavilion/lightmaps/' + image.name + '.png';
    const master = await sharp(file).metadata();
    assert(width === 4096 && height === 4096 && master.width === width && master.height === height);
    // Filter in linear light and preserve full chroma resolution at UV seams.
    const raw = { width: 2048, height: 2048, channels: 3 };
    const pixels = await sharp(file).removeAlpha().pipelineColourspace('scrgb')
      .resize(raw.width, raw.height, { kernel: 'lanczos3' }).toColourspace('srgb').raw().toBuffer();
    payload = await sharp(pixels, { raw }).jpeg({ quality: 94, chromaSubsampling: '4:4:4' }).toBuffer();
    after += raw.width * raw.height;
    changed++;
  } else after += width * height;
  view.byteOffset = align(length);
  view.byteLength = payload.length;
  chunks.push(Buffer.alloc(view.byteOffset - length), payload);
  length = view.byteOffset + view.byteLength;
}
assert.equal(changed, 5);
const offset = align(length) - start;
chunks.push(Buffer.alloc(align(length) - length), original.bin.subarray(start));
for (const view of meshViews) compressed(view).byteOffset += offset;
const textured = Buffer.concat(chunks);
doc.buffers[0].byteLength = textured.length;
// The original GLBs differ in texture payload only. The same visibility
// stream is valid on both tiers only if geometry, transforms and UVs match.
for (const key of ['meshes', 'nodes', 'accessors', 'animations']) assert.deepEqual(original.doc[key], mobile.doc[key]);
const geometry = doc => doc.bufferViews.slice(images).map(view => compressed(view));
const mobileStart = Math.min(...geometry(mobile.doc).map(v => v.byteOffset));
assert(original.bin.subarray(start).equals(mobile.bin.subarray(mobileStart)));
assert.deepEqual(geometry(original.doc).map(v => ({ ...v, byteOffset: v.byteOffset - start })),
  geometry(mobile.doc).map(v => ({ ...v, byteOffset: v.byteOffset - mobileStart })));

const bake = await traceIvory(doc, textured, process.argv[2] ?? 'artifacts/pavilion-probes/ivory');
const body = applyIvory(doc, textured, bake);
const mobileBody = applyIvory(mobile.doc, mobile.bin, bake);

// GLB chunk headers and JSON are four-byte aligned. The binary buffer views
// retain the eight-byte alignment used in the original glTF-Transform export.
function serialize(doc, body) {
  const json = Buffer.from(JSON.stringify(doc));
  const padding = Buffer.alloc(align(json.length, 4) - json.length, 32);
  const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + padding.length + body.length, 8);
  header.writeUInt32LE(json.length + padding.length, 12);
  header.write('JSON', 16);
  binHeader.writeUInt32LE(body.length, 0);
  binHeader.write('BIN\0', 4);
  return Buffer.concat([header, json, padding, binHeader, body]);
}

const result = serialize(doc, body);
const mobileResult = serialize(mobile.doc, mobileBody);
assert(parse(mobileResult).bin.subarray(0, mobile.bin.length).equals(mobile.bin));
const check = parse(result);
assert(check.bin.subarray(start + offset, textured.length).equals(original.bin.subarray(start)));
assert.equal(check.doc.bufferViews.length, original.doc.bufferViews.length + 1);
assert.equal(check.doc.accessors.length, original.doc.accessors.length + 1);
for (const [i, prior] of original.doc.bufferViews.entries()) {
  const view = check.doc.bufferViews[i];
  if (i >= images) {
    assert.equal(compressed(view).byteOffset % 4, 0);
    assert(slice(check.bin, compressed(view)).equals(slice(original.bin, compressed(prior))));
  } else if (!roomMap.test(doc.images[i].name)) {
    assert(slice(check.bin, view).equals(slice(original.bin, prior)));
  }
}
writeFileSync(base + 'desktop-v3.glb', result);
writeFileSync(base + 'mobile-v3.glb', mobileResult);
console.log({ changed, desktop: result.length, mobile: mobileResult.length, ivoryVertices: bake.count,
  ivoryBytes: bake.encoded.length, beforeMiB: toMiB(before), afterMiB: toMiB(after) });
