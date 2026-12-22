/**
 * node blender/threshold/pack.mjs [mesh.json] [output-directory]
 *
 * Pack the same baked hall into both original deliveries. Keep the two
 * annexes, original artwork bytes, node numbering, navigation, scene extras,
 * lights and animation channels from the corresponding source. All geometry
 * in mesh.json is already in Three / glTF world metres, with Y pointing up.
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { Color } from 'three';

const root = fileURLToPath(new URL('../../', import.meta.url));
const input = resolve(process.argv[2] ?? root + 'artifacts/threshold26/mesh.json');
const originals = root + 'public/assets/demo';
const destination = resolve(process.argv[3] ?? originals);
const baked = JSON.parse(readFileSync(input, 'utf8'));
const compression = 'EXT_meshopt_compression';
const unlit = 'KHR_materials_unlit';
const retired = /^ARCH_(?:Leaf_[AB]|Stem|Plaque)$|^Botanical_.*_Leaf_/;
const align = (size) => Math.ceil(size / 4) * 4;
const linear = Array.from({ length: 256 }, (_, byte) => {
  const x = byte / 255;
  return Math.round(65535 * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
});

function serialize(document, bin) {
  const json = Buffer.from(JSON.stringify(document));
  const result = Buffer.alloc(28 + align(json.length) + bin.length);
  result.write('glTF', 0);
  result.writeUInt32LE(2, 4);
  result.writeUInt32LE(result.length, 8);
  result.writeUInt32LE(align(json.length), 12);
  result.write('JSON', 16);
  json.copy(result, 20);
  result.fill(32, 20 + json.length, 20 + align(json.length));
  result.writeUInt32LE(bin.length, 20 + align(json.length));
  result.write('BIN\0', 24 + align(json.length));
  bin.copy(result, 28 + align(json.length));
  return result;
}

function pack(source) {
  const file = readFileSync(source);
  const end = 20 + file.readUInt32LE(12);
  const doc = JSON.parse(file.subarray(20, end));
  const bin = file.subarray(end + 8);
  const { materials, meshes, accessors, bufferViews } = doc;
  Object.assign(doc, { materials: [], meshes: [], accessors: [], bufferViews: [] });
  doc.extensionsUsed.push(unlit);
  const chunks = [];
  let size = 0,
    fallback = 0;
  function append(bytes) {
    const byteOffset = size,
      byteLength = bytes.length;
    chunks.push(bytes, Buffer.alloc(align(byteLength) - byteLength));
    size += align(byteLength);
    return { buffer: 0, byteOffset, byteLength };
  }
  function view(record) {
    if (record.buffer === 1) {
      record.byteOffset = fallback;
      fallback += align(record.byteLength);
    }
    return doc.bufferViews.push(record) - 1;
  }
  function compressed(raw, count, byteStride, mode) {
    const payload = MeshoptEncoder.encodeGltfBuffer(raw, count, byteStride, mode);
    const attributes = mode === 'ATTRIBUTES';
    return view({
      buffer: 1,
      byteLength: raw.length,
      target: attributes ? 34962 : 34963,
      ...(attributes && { byteStride }),
      extensions: { [compression]: { ...append(payload), mode, count, byteStride } },
    });
  }

  // Images are also used independently by the non-WebGL artwork directory.
  // Keep the original names, order and exact encoded WebP data.
  for (const image of doc.images) {
    const v = bufferViews[image.bufferView];
    assert.equal(v.buffer, 0);
    image.bufferView = view(append(bin.subarray(v.byteOffset, v.byteOffset + v.byteLength)));
  }
  const atlasTextures = new Map();
  function texture(atlas) {
    if (!atlasTextures.has(atlas)) {
      const file =
        atlas.replace(/\.webp$/, '') + (source.endsWith('-mobile.glb') ? '-compact.webp' : '.webp');
      const bytes = readFileSync(resolve(dirname(input), file));
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', file);
      const imageIndex =
        doc.images.push({
          name: basename(file, '.webp'),
          mimeType: 'image/webp',
          bufferView: view(append(bytes)),
        }) - 1;
      const sampler =
        doc.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }) - 1;
      atlasTextures.set(
        atlas,
        doc.textures.push({ sampler, extensions: { EXT_texture_webp: { source: imageIndex } } }) - 1,
      );
    }
    return atlasTextures.get(atlas);
  }

  // Package the annex's physical finishes once. No material-name parsing,
  // extra texture fetch or artwork shader conversion is needed on entry.
  const stone = readFileSync(resolve(originals, '../materials/aura-nero-marquina-v2.webp'));
  const stoneImage =
    doc.images.push({
      name: 'Threshold_Annex_Marquina',
      mimeType: 'image/webp',
      bufferView: view(append(stone)),
    }) - 1;
  const sampler = doc.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }) - 1;
  const stoneTexture =
    doc.textures.push({ sampler, extensions: { EXT_texture_webp: { source: stoneImage } } }) - 1;
  function prepareFinish(material) {
    const { name, pbrMetallicRoughness: pbr } = material;
    delete material.emissiveFactor;
    if (/^(SURFACE_DETAIL_|WARTROBE_GENUINE_)/.test(name)) {
      material.extensions = { [unlit]: {} };
      return material;
    }
    const slab = /Marble_[AB]$/.test(name);
    const floor = /Black_Grout|Marble_Stone/.test(name);
    const bronze = /Bronze/.test(name);
    let tint = '#1b1c19';
    if (slab) {
      tint = '#ffffff';
      pbr.baseColorTexture = { index: stoneTexture };
      pbr.metallicFactor = 0.02;
      material.extensions.KHR_materials_clearcoat = {
        clearcoatFactor: 0.06,
        clearcoatRoughnessFactor: 0.12,
      };
    } else if (floor) tint = pbr.baseColorTexture ? '#0f100f' : '#171817';
    else if (bronze) {
      tint = '#896a42';
      pbr.metallicFactor = 0.62;
    } else if (/Wall/.test(name)) tint = '#aaa096';
    else if (/Walnut|Leather/.test(name)) tint = '#dfcbb5';
    else if (/Ceiling/.test(name)) tint = '#22231f';
    else if (/Botanical/.test(name)) tint = '#2b482d';
    pbr.baseColorFactor = [...new Color(tint).toArray(), pbr.baseColorFactor?.[3] ?? 1];
    pbr.roughnessFactor = slab ? 0.4 : floor ? 0.58 : bronze ? 0.34 : 0.72;
    material.extras = {
      ...material.extras,
      envMapIntensity: slab ? 0.16 : bronze ? 1.1 : floor ? 0.48 : 0.28,
    };
    return material;
  }

  // Retain original compressed attribute/animation streams without transcoding.
  // The original indices share one view with the retired foliage. Repack just
  // the retained slices so that the mobile decoder never expands dead geometry.
  const oldViews = new Map(),
    oldAccessors = new Map(),
    indexStreams = new Map();
  function retain(i) {
    if (oldAccessors.has(i)) return oldAccessors.get(i);
    const a = { ...accessors[i] },
      key = a.bufferView,
      v = bufferViews[key];
    const ext = v.extensions[compression];
    const bytes = bin.subarray(ext.byteOffset ?? 0, (ext.byteOffset ?? 0) + ext.byteLength);
    if (ext.mode === 'TRIANGLES') {
      if (!indexStreams.has(key)) {
        const raw = Buffer.alloc(v.byteLength);
        MeshoptDecoder.decodeGltfBuffer(raw, ext.count, ext.byteStride, bytes, ext.mode);
        indexStreams.set(key, raw);
      }
      const offset = a.byteOffset ?? 0;
      const slice = indexStreams.get(key).subarray(offset, offset + a.count * ext.byteStride);
      a.bufferView = compressed(slice, a.count, ext.byteStride, 'TRIANGLES');
      a.byteOffset = 0;
    } else {
      if (!oldViews.has(key)) {
        oldViews.set(key, view({ ...v, extensions: { [compression]: { ...ext, ...append(bytes) } } }));
      }
      a.bufferView = oldViews.get(key);
    }
    oldAccessors.set(i, doc.accessors.push(a) - 1);
    return oldAccessors.get(i);
  }
  for (const animation of doc.animations) {
    for (const sampler of animation.samplers) {
      sampler.input = retain(sampler.input);
      sampler.output = retain(sampler.output);
    }
  }

  const originalMaterials = new Map(),
    originalMeshes = new Map(),
    pending = new Map();
  function removeGeometry(node) {
    // Animated Botanical_* parents own anonymous mesh children in both GLBs.
    delete node.mesh;
    for (const id of node.children ?? []) removeGeometry(doc.nodes[id]);
  }
  for (const node of doc.nodes) if (retired.test(node.name)) removeGeometry(node);
  for (const node of doc.nodes) {
    if (node.mesh === undefined) continue;
    if (node.name?.startsWith('ARCH_') || /^DEMO_(Shadow|Emissive)$/.test(node.name)) {
      pending.set(node.name, node);
      continue;
    }
    if (!originalMeshes.has(node.mesh)) {
      const mesh = meshes[node.mesh];
      for (const p of mesh.primitives) {
        for (const key of Object.keys(p.attributes)) p.attributes[key] = retain(p.attributes[key]);
        p.indices = retain(p.indices);
        if (!originalMaterials.has(p.material))
          originalMaterials.set(p.material, doc.materials.push(prepareFinish(materials[p.material])) - 1);
        p.material = originalMaterials.get(p.material);
      }
      originalMeshes.set(node.mesh, doc.meshes.push(mesh) - 1);
    }
    node.mesh = originalMeshes.get(node.mesh);
  }

  function attribute(bytes, count, componentType, type, extra = {}) {
    const mode = type === 'SCALAR' ? 'TRIANGLES' : 'ATTRIBUTES';
    const bufferView = compressed(bytes, count, bytes.length / count, mode);
    return doc.accessors.push({ bufferView, componentType, type, count, ...extra }) - 1;
  }
  const taken = new Set(doc.nodes.map((n) => n.name));
  const scene = doc.scenes[doc.scene];
  for (const { name, material, vertices, indices, colors, atlas } of baked) {
    assert(name && !retired.test(name), 'Unexpected retired or unnamed mesh: ' + name);
    let node = pending.get(name);
    let sourceMaterial;
    if (node) {
      assert(scene.nodes.includes(doc.nodes.indexOf(node)), name + ' must be a scene root');
      sourceMaterial = materials[meshes[node.mesh].primitives[0].material];
      pending.delete(name);
      for (const key of ['matrix', 'translation', 'rotation', 'scale']) delete node[key];
    } else {
      assert(!taken.has(name), 'Cannot replace original artwork, annex or duplicate node: ' + name);
      taken.add(name);
      node = { name };
      scene.nodes.push(doc.nodes.push(node) - 1);
    }

    const count = vertices.length / 8;
    assert(Number.isInteger(count) && count > 0 && vertices.every(Number.isFinite), name + ' vertices');
    assert(
      indices.length &&
        indices.length % 3 === 0 &&
        indices.every((i) => Number.isInteger(i) && i >= 0 && i < count),
      name + ' indices',
    );
    if (!atlas)
      assert(
        colors?.length === count * 3 && colors.every((c) => Number.isInteger(c) && c >= 0 && c <= 255),
        name + ' sRGB',
      );
    const min = [Infinity, Infinity, Infinity],
      max = min.map((v) => -v);
    const positions = Buffer.alloc(12 * count),
      normals = Buffer.alloc(8 * count);
    const uvOrColor = Buffer.alloc(8 * count);
    for (let i = 0; i < count; i++) {
      const j = i * 8;
      const norm = Math.hypot(vertices[j + 3], vertices[j + 4], vertices[j + 5]);
      assert(norm > 0, name + ' normal');
      for (let k = 0; k < 3; k++) {
        const p = Math.fround(vertices[j + k]);
        min[k] = Math.min(min[k], p);
        max[k] = Math.max(max[k], p);
        positions.writeFloatLE(p, 12 * i + 4 * k);
        normals.writeInt16LE(Math.round((32767 * vertices[j + 3 + k]) / norm), j + 2 * k);
        if (!atlas) uvOrColor.writeUInt16LE(linear[colors[3 * i + k]], j + 2 * k);
      }
      if (atlas) {
        uvOrColor.writeFloatLE(vertices[j + 6], j);
        uvOrColor.writeFloatLE(vertices[j + 7], j + 4);
      }
    }
    const wide = count >= 65536;
    const elements = Buffer.alloc(indices.length * (wide ? 4 : 2));
    indices.forEach((v, i) =>
      wide ? elements.writeUInt32LE(v, 4 * i) : elements.writeUInt16LE(v, 2 * i),
    );
    const attributes = {
      POSITION: attribute(positions, count, 5126, 'VEC3', { min, max }),
      NORMAL: attribute(normals, count, 5122, 'VEC3', { normalized: true }),
    };
    if (atlas) attributes.TEXCOORD_0 = attribute(uvOrColor, count, 5126, 'VEC2');
    else attributes.COLOR_0 = attribute(uvOrColor, count, 5123, 'VEC3', { normalized: true });

    const finish =
      doc.materials.push({
        name: sourceMaterial?.name ?? name,
        extras: { thresholdBaked: true },
        doubleSided: sourceMaterial?.doubleSided || material === 31 || material === 34,
        extensions: { [unlit]: {} },
        pbrMetallicRoughness: {
          metallicFactor: 0,
          ...(atlas && { baseColorTexture: { index: texture(atlas) } }),
        },
      }) - 1;
    const index = attribute(elements, indices.length, wide ? 5125 : 5123, 'SCALAR');
    node.mesh =
      doc.meshes.push({ name, primitives: [{ attributes, material: finish, indices: index, mode: 4 }] }) -
      1;
  }
  assert.equal(pending.size, 0, 'Missing baked meshes: ' + [...pending.keys()].join(', '));
  doc.buffers[0].byteLength = size;
  doc.buffers[1].byteLength = fallback;
  return serialize(doc, Buffer.concat(chunks));
}

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const outputs = ['danny-gallery', 'danny-gallery-mobile'].map((name) => [
  name + '-v3.glb',
  pack(resolve(originals, name + '.glb')),
]);
mkdirSync(destination, { recursive: true });
for (const [name, bytes] of outputs) {
  writeFileSync(resolve(destination, name), bytes);
  console.log(name, bytes.length, 'bytes');
}
