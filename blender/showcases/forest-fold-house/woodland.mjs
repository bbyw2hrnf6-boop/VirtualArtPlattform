/**
 * Factor the octagonal fans from build.py back into cupped blade instances.
 * Rebuild the scanned understory and compact the result into the staging
 * directory. This step never changes public assets or creates runtime LODs.
 * Run from the repository root after forest-distance.mjs.
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { clusterSprigs } from './understory.mjs';
import { simplifyCover } from './ground-cover.mjs';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const dir = 'public/assets/showcases/forest-fold-house/desktop-v6/';
const out = 'artifacts/forest-v9/candidate/';
const manifest = tier => JSON.parse(readFileSync(dir + 'forest-' + tier + '-v8.gltf'));
const doc = manifest('desktop');
const codec = 'EXT_meshopt_compression', instancing = 'EXT_mesh_gpu_instancing';
const source = new Map(), decoded = new Map(), generated = new Map();

function compressed(view) {
  if (generated.has(view)) return generated.get(view);
  const ext = view.extensions[codec];
  if (!source.has(ext.buffer)) source.set(ext.buffer, readFileSync(dir + doc.buffers[ext.buffer].uri));
  return source.get(ext.buffer).subarray(ext.byteOffset ?? 0, (ext.byteOffset ?? 0) + ext.byteLength);
}
function decode(view, filter = view.extensions[codec].filter) {
  const { count, byteStride, mode } = view.extensions[codec];
  const bytes = Buffer.alloc(view.byteLength);
  MeshoptDecoder.decodeGltfBuffer(bytes, count, byteStride, compressed(view), mode, filter);
  return bytes;
}
function read(index) {
  const a = doc.accessors[index], view = doc.bufferViews[a.bufferView];
  if (!decoded.has(view)) decoded.set(view, decode(view));
  const offset = a.byteOffset ?? 0;
  return decoded.get(view).subarray(offset, offset + a.count * view.extensions[codec].byteStride);
}
function encode(view, data) {
  const ext = view.extensions[codec];
  view.byteLength = data.byteLength;
  ext.count = view.byteLength / ext.byteStride;
  const bytes = MeshoptEncoder.encodeGltfBuffer(data, ext.count, ext.byteStride, ext.mode);
  ext.byteLength = bytes.length;
  generated.set(view, bytes);
}
function append(data, byteStride, properties, filter, target) {
  const mode = target === 34963 ? 'TRIANGLES' : 'ATTRIBUTES';
  const view = {buffer: 1, target, extensions: { [codec]: {buffer: 0, mode, byteStride, filter} }};
  if (target === 34962) view.byteStride = byteStride;
  encode(view, data);
  return doc.accessors.push({...properties, byteOffset: 0, count: view.extensions[codec].count,
    bufferView: doc.bufferViews.push(view) - 1}) - 1;
}
const bytes = array => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
function bounds(points) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  points.forEach((v, i) => { min[i%3] = Math.min(min[i%3], v); max[i%3] = Math.max(max[i%3], v); });
  return {min, max};
}

// The original rounded fan has a 9 mm rise along the long axis and a
// 3 mm rise across it. Smooth the normals over the cup instead of splitting
// 24 vertices into hard facets. Only distant crowns use the six-sided rim.
const templates = new Map();
function blade(sides) {
  if (templates.has(sides)) return templates.get(sides);
  const pos = [], normals = [], ids = [];
  for (let i = 0; i < sides; i++) {
    const t = i * 2 * Math.PI / sides, x = Math.cos(t), y = Math.sin(t);
    pos.push(x, y, .009*x*x + .003*y*y);
    normals.push(...new Vector3(-.018*x, -.006*y, 1).normalize().toArray());
    if (sides === 8) ids.push(sides, i, (i+1)%sides);
  }
  if (sides === 8) {
    pos.push(0, 0, 0); normals.push(0, 0, 1);
  } else {
    ids.push(0,1,5, 1,2,5, 2,4,5, 2,3,4);
  }
  const xyz = new Float32Array(pos);
  const result = {
    attributes: {
      POSITION: append(bytes(xyz), 12, {type: 'VEC3', componentType: 5126, ...bounds(xyz)}, undefined, 34962),
      NORMAL: append(bytes(new Float32Array(normals)), 12, {type: 'VEC3', componentType: 5126}, undefined, 34962),
    },
    indices: append(bytes(new Uint16Array(ids)), 2, {type: 'SCALAR', componentType: 5123}, undefined, 34963),
  };
  templates.set(sides, result);
  return result;
}

// The same quantized position occurs once per incident flat-shaded triangle.
// A blade is a closed, consistently wound fan with eight independent rim
// positions, each used exactly twice. Leave mixed-in sedges and stems alone.
function extractFans(positions, indices) {
  const points = new Map(), first = new Int32Array(positions.length / 8).fill(-1);
  const next = new Int32Array(indices.length), degree = new Uint16Array(first.length);
  const corners = new Uint32Array(indices.length);
  for (let k = 0; k < indices.length; k++) {
    const key = positions.readUIntLE(indices[k]*8, 6);
    if (!points.has(key)) points.set(key, indices[k]);
    const v = corners[k] = points.get(key);
    degree[v]++; next[k] = first[v]; first[v] = k;
  }
  const fans = [], keep = [], taken = new Uint8Array(indices.length/3);
  const successor = new Map();
  for (const center of points.values()) {
    if (degree[center] !== 8) continue;
    successor.clear();
    for (let k = first[center]; k !== -1; k = next[k]) {
      const t = k - k%3, a = corners[t+(k+1)%3], b = corners[t+(k+2)%3];
      if (degree[a] !== 2 || degree[b] !== 2) break;
      successor.set(a, b);
    }
    if (successor.size !== 8) continue;
    const ring = [successor.keys().next().value];
    for (let i = 0; i < 7; i++) ring.push(successor.get(ring[i]));
    assert.equal(successor.get(ring[7]), ring[0]);
    assert.equal(new Set(ring).size, 8);
    fans.push({center, ring});
    for (let k = first[center]; k !== -1; k = next[k]) taken[Math.floor(k/3)] = 1;
  }
  for (let k = 0; k < indices.length; k += 3) {
    if (!taken[k/3]) keep.push(indices[k], indices[k+1], indices[k+2]);
  }
  assert.equal(keep.length + fans.length*24, indices.length);
  return {fans, keep};
}

function retainOtherGeometry(p, keep) {
  const remap = new Map();
  const ids = keep.map(id => {
    if (!remap.has(id)) remap.set(id, remap.size);
    return remap.get(id);
  });
  assert(remap.size < 65535);
  p.indices = append(bytes(new Uint16Array(ids)), 2, {type: 'SCALAR', componentType: 5123}, undefined, 34963);
  for (const [semantic, index] of Object.entries(p.attributes)) {
    const a = doc.accessors[index], stride = read(index).length / a.count;
    const data = Buffer.alloc(stride * remap.size), xyz = [];
    for (const [old, id] of remap) {
      read(index).copy(data, id*stride, old*stride, (old+1)*stride);
      if (semantic === 'POSITION') for (const c of [0,2,4]) xyz.push(data.readInt16LE(id*stride+c));
    }
    p.attributes[semantic] = append(data, stride, xyz.length ? {...a, ...bounds(xyz)} : a, undefined, 34962);
  }
}

const stats = {original: 0, near: 0, far: 0, unchangedTrianglesInMixedCells: 0};
function batch(n, positions, fans) {
  const point = i => new Vector3().fromArray([0,2,4].map(c => positions.readInt16LE(i*8+c)/32767));
  const size = n.scale[0];
  let count = fans.length;
  assert(n.scale.every(s => Math.abs(s-size) < 1e-5));
  const world = new Matrix4().compose(new Vector3(...n.translation), new Quaternion(...(n.rotation ?? [0,0,0,1])), new Vector3(...n.scale));
  let translations = new Float32Array(count*3), rotations = new Float32Array(count*4), scales = new Float32Array(count*3);
  let nearest = Infinity;
  fans.forEach(({center, ring}, i) => {
    const origin = point(center);
    origin.toArray(translations, 3*i);
    const {x,z} = origin.applyMatrix4(world);
    nearest = Math.min(nearest, Math.hypot(Math.max(0, Math.abs(x)-8), Math.max(0, Math.abs(z)-4)));
    // Opposite rim samples cancel the slight cupping in build.py. The two
    // resulting diameters span the original ellipse, but can be skewed.
    // Diagonalize their Gram matrix: a pure rotation and two orthogonal
    // radii preserve its area, tilt and aspect ratio without a shear matrix.
    const u = point(ring[0]).sub(point(ring[4])).multiplyScalar(.5);
    const v = point(ring[2]).sub(point(ring[6])).multiplyScalar(.5);
    const angle = .5*Math.atan2(2*u.dot(v), u.lengthSq()-v.lengthSq());
    const c = Math.cos(angle), s = Math.sin(angle);
    const a = u.clone().multiplyScalar(c).addScaledVector(v, s);
    const b = v.clone().multiplyScalar(c).addScaledVector(u,-s);
    assert(a.length()*size > .065 && a.length()*size < .16 && b.length()*size > .045);
    scales.set([a.length(), b.length(), 1/size], 3*i);
    const normal = new Vector3().crossVectors(a.normalize(), b.normalize()).normalize();
    assert(normal.clone().transformDirection(world).y < 0);
    new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(a,b,normal)).normalize().toArray(rotations,4*i);
  });
  stats.original += count;
  const far = nearest >= 2;
  if(far) {
    // Stratify the canopy by source order: each successive neighbourhood
    // contributes a full blade, preserving its projected area and hue.
    const stride = nearest < 12 ? 2 : 3;
    const retained = Math.ceil(count/stride), factor = Math.sqrt(count/retained);
    for(let i=0;i<retained;i++) {
      const j = Math.min(count-1, i*stride+(i%stride));
      translations.copyWithin(3*i, 3*j, 3*j+3);
      rotations.copyWithin(4*i, 4*j, 4*j+4);
      scales.copyWithin(3*i, 3*j, 3*j+3);
      scales[3*i] *= factor; scales[3*i+1] *= factor;
    }
    count=retained;
    translations = translations.subarray(0, count*3);
    rotations = rotations.subarray(0, count*4);
    scales = scales.subarray(0, count*3);
  }
  stats[far ? 'far' : 'near'] += count;
  if (far) {
    // Match the projected area of the source octagon at every placement.
    const factor = Math.sqrt((4*Math.sin(Math.PI/4))/(3*Math.sin(Math.PI/3)));
    for (let i = 0; i < scales.length; i++) if (i%3 !== 2) scales[i] *= factor;
  }
  const packed = (data, bits) => append(MeshoptEncoder.encodeFilterExp(data, count, 12, bits, 'SharedComponent'),
    12, {type: 'VEC3', componentType: 5126}, 'EXPONENTIAL');
  n.extensions = { [instancing]: { attributes: {
    TRANSLATION: packed(translations, 16),
    ROTATION: append(MeshoptEncoder.encodeFilterQuat(rotations, count, 8, 12), 8,
      {type: 'VEC4', componentType: 5122, normalized: true}, 'QUATERNION'),
    SCALE: packed(scales, 11),
  } } };
  return blade(far ? 6 : 8);
}

for (const node of [...doc.nodes]) {
  const mesh = doc.meshes[node.mesh], p = mesh.primitives[0];
  if (!/^Beech leaf [0-3]$/.test(doc.materials[p.material].name)) continue;
  assert(mesh.primitives.length === 1 && !node.extensions);
  const positions = read(p.attributes.POSITION), ids = read(p.indices);
  const Type = doc.accessors[p.indices].componentType === 5125 ? Uint32Array : Uint16Array;
  const indices = new Type(ids.buffer, ids.byteOffset, ids.byteLength / Type.BYTES_PER_ELEMENT);
  const {fans, keep} = extractFans(positions, indices);
  if (!fans.length) continue;
  let leaves = node;
  if (keep.length) {
    stats.unchangedTrianglesInMixedCells += keep.length / 3;
    retainOtherGeometry(p, keep);
    leaves = {...node, name: node.name + ' canopy'};
    doc.scenes[doc.scene].nodes.push(doc.nodes.push(leaves)-1);
  }
  const template = batch(leaves, positions, fans);
  if (leaves === node) Object.assign(p, template);
  else leaves.mesh = doc.meshes.push({name: leaves.name, primitives: [{...p, ...template}]})-1;
}
console.log(stats);
assert.equal(stats.original, 387600);
assert.equal(stats.near + stats.far, 199280);
clusterSprigs(doc,read,append);
await simplifyCover(doc,read,append);

// Drop orphaned pre-instancing streams and the original high-density fans.
// Both index streams include unrelated architecture, so preserve every live
// range in them. Copy all other live meshopt blocks without re-encoding.
const accessors = new Map(), views = new Map();
function use(index) {
  if (accessors.has(index)) return accessors.get(index);
  const a = doc.accessors[index], view = doc.bufferViews[a.bufferView];
  if (!views.has(view)) views.set(view, {index: views.size, attributes: []});
  const group = views.get(view);
  group.attributes.push(index);
  a.bufferView = group.index;
  accessors.set(index, accessors.size);
  return accessors.get(index);
}
function remap(attributes) {
  for (const key of Object.keys(attributes)) attributes[key] = use(attributes[key]);
}
for (const mesh of doc.meshes) for (const p of mesh.primitives) {
  // Blade templates share the original (uncompacted) accessor IDs.
  p.attributes = {...p.attributes};
  remap(p.attributes); p.indices = use(p.indices);
}
for (const node of doc.nodes) if (node.extensions?.[instancing]) remap(node.extensions[instancing].attributes);

const chunks = [];
let length = 0, fallback = 0;
const align = size => Math.ceil(size/4)*4;
for (const [view, group] of views) {
  const ext = view.extensions[codec];
  if (ext.mode === 'TRIANGLES' && group.attributes.length > 1) {
    const data = decode(view), parts = [];
    let offset = 0;
    for (const index of group.attributes) {
      const a = doc.accessors[index], start = a.byteOffset ?? 0;
      parts.push(data.subarray(start, start + a.count*ext.byteStride));
      a.byteOffset = offset;
      offset += a.count*ext.byteStride;
    }
    encode(view, Buffer.concat(parts));
  }
  const part = compressed(view);
  assert.equal(part.length, ext.byteLength);
  chunks.push(part, Buffer.alloc(align(part.length)-part.length));
  ext.buffer = 0; ext.byteOffset = length; length += align(part.length);
  view.byteOffset = fallback; fallback += align(view.byteLength);
}
const binary = Buffer.concat(chunks);
assert.equal(binary.length, length);
assert(length < 30_000_000);
const name = 'woodland-v9.bin';
mkdirSync(out,{recursive:true});
writeFileSync(out + name, binary);
for (const tier of ['desktop','mobile']) {
  const model = manifest(tier);
  const imageViews = model.images.map(image => model.bufferViews[image.bufferView]);
  model.buffers = [{uri: name, byteLength: length}, {...doc.buffers[1], byteLength: fallback}, ...model.buffers.slice(2,-1)];
  model.accessors = Array.from(accessors.keys(), index => doc.accessors[index]);
  model.bufferViews = [...views.keys(), ...imageViews];
  model.images.forEach((image, i) => { image.bufferView = views.size + i; });
  model.meshes = doc.meshes; model.nodes = doc.nodes; model.scenes = doc.scenes;
  writeFileSync(out + 'forest-' + tier + '-v9.gltf', JSON.stringify(model));
  console.log({tier, length, fallback, views: views.size, accessors: accessors.size});
}
