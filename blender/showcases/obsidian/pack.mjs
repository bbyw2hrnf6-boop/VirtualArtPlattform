// Final lossless delivery pass for the two GLBs emitted by polish_lightmaps.py.
// Keep every artist-authored bit. Even cyclic index rotations are disallowed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const EXT = 'EXT_meshopt_compression';
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);

function unpack(file) {
  assert.equal(file.toString('ascii', 0, 4), 'glTF');
  assert.equal(file.readUInt32LE(8), file.byteLength);
  const end = 20 + file.readUInt32LE(12);
  return { doc: JSON.parse(file.subarray(20, end)), binary: file.subarray(end + 8) };
}

function bytes({doc, binary}, index) {
  const view = doc.bufferViews[index];
  const packed = view.extensions?.[EXT];
  const {byteOffset = 0, byteLength} = packed ?? view;
  const source = binary.subarray(byteOffset, byteOffset + byteLength);
  if (!packed) return source;
  const raw = Buffer.alloc(view.byteLength);
  MeshoptDecoder.decodeGltfBuffer(raw, packed.count, packed.byteStride, source, packed.mode);
  return raw;
}

function pack(source) {
  const input = unpack(source);
  const doc = structuredClone(input.doc);
  assert.equal(doc.buffers.length, 1, 'Expected a fresh Blender export');
  const chunks = [], seen = new Map(), views = [];
  let length = 0, virtual = 0;
  function append(data) {
    const start = length;
    const padding = Buffer.alloc((-data.length) & 3);
    chunks.push(data, padding);
    length += data.length + padding.length;
    return start;
  }

  // Identical per-room UVs, normals and repeated fixtures share a single
  // bufferView. The accessor bounds and each mesh/node identity stay intact.
  for (const accessor of doc.accessors) {
    const original = doc.bufferViews[accessor.bufferView];
    const raw = bytes(input, accessor.bufferView);
    const stride = raw.length / accessor.count;
    assert.ok(!original.byteStride && !accessor.byteOffset && Number.isInteger(stride));
    const hash = createHash('sha256').update(raw).digest('hex');
    const key = [original.target, accessor.type, accessor.componentType, hash].join('/');
    if (!seen.has(key)) {
      seen.set(key, views.length);
      const view = {...original};
      // Float attributes compress better on the CDN in their original form.
      // Lossless index coding also benefits clients without HTTP compression.
      if (original.target === 34963 && raw.length >= 1024) {
        assert.equal(accessor.componentType, 5123);
        const mode = 'INDICES';
        const packed = MeshoptEncoder.encodeGltfBuffer(raw, accessor.count, stride, mode);
        view.extensions = {[EXT]: {buffer: 0, byteOffset: append(packed), byteLength: packed.length,
          byteStride: stride, count: accessor.count, mode}};
        view.buffer = 1;
        view.byteOffset = virtual;
        virtual += Math.ceil(raw.length / 4) * 4;
      } else view.byteOffset = append(raw);
      views.push(view);
    } else if (original.target === 34962) {
      // glTF requires explicit stride on a view shared by vertex accessors.
      views[seen.get(key)].byteStride = stride;
    }
    accessor.bufferView = seen.get(key);
  }
  for (const image of doc.images) {
    const view = doc.bufferViews[image.bufferView];
    image.bufferView = views.push({...view, byteOffset: append(bytes(input, image.bufferView))}) - 1;
  }
  doc.bufferViews = views;
  doc.buffers = [{byteLength: length}, {byteLength: virtual, extensions: {[EXT]: {fallback: true}}}];
  doc.extensionsUsed = [...doc.extensionsUsed, EXT];
  doc.extensionsRequired = [...(doc.extensionsRequired ?? []), EXT];
  const json = Buffer.from(JSON.stringify(doc));
  const size = Math.ceil(json.length / 4) * 4;
  const header = Buffer.alloc(20 + size + 8, 32);
  source.copy(header, 0, 0, 20);
  header.writeUInt32LE(header.length + length, 8);
  header.writeUInt32LE(size, 12);
  json.copy(header, 20);
  header.writeUInt32LE(length, 20 + size);
  header.write('BIN\0', 24 + size);
  const output = Buffer.concat([header, ...chunks]);
  // Check all streams after serialization with the actual viewer decoder.
  const result = unpack(output);
  for (const group of ['accessors','images']) {
    input.doc[group].forEach((item, index) => {
      const current = result.doc[group][index];
      assert.deepEqual({...current, bufferView: item.bufferView}, item);
      assert.ok(bytes(input, item.bufferView).equals(bytes(result, current.bufferView)), group + index);
    });
  }
  assert.ok(output.length < source.length && gzipSync(output).length < gzipSync(source).length);
  return output;
}

const root = new URL('../../../public/assets/showcases/obsidian/', import.meta.url);
const dryRun = process.argv.includes('--dry-run');
for (const tier of ['desktop','mobile']) {
  const path = new URL('obsidian-' + tier + '.glb', root);
  const source = readFileSync(path);
  if (unpack(source).doc.extensionsUsed.includes(EXT)) continue;
  const output = pack(source);
  console.log(tier, source.length, '->', output.length, 'gzip', gzipSync(source).length, '->', gzipSync(output).length);
  if (!dryRun) writeFileSync(path, output);
}

// Keep the full-size artwork in its dialog. A long edge of 720 px covers the
// collection's 4-column desktop and 2-column phone layouts at high density.
const originals = new URL('./source/', import.meta.url);
const cards = new URL('cards-v1/', root);
if (!dryRun) mkdirSync(cards, {recursive: true});
const { artworks } = JSON.parse(readFileSync(new URL('asset-index.json', originals)));
for (const item of artworks) {
  const png = new URL(item.path, originals);
  assert.equal(createHash('sha256').update(readFileSync(png)).digest('hex'), item.sha256);
  const size = item.pixel_width > item.pixel_height ? ['720', '0'] : ['0', '720'];
  if (!dryRun) execFileSync('cwebp', ['-quiet', '-q', '86', '-m', '6', '-resize', ...size,
    fileURLToPath(png), '-o', fileURLToPath(new URL(item.id + '.webp', cards))]);
}
