/** Verify v9 foliage, preserved non-leaf geometry and v7 texture references against v8. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { MeshoptDecoder } from 'meshoptimizer';
import { Quaternion, Vector3 } from 'three';

await MeshoptDecoder.ready;
const directory = 'public/assets/showcases/forest-fold-house/desktop-v6/';
const candidate = 'artifacts/forest-v9/candidate/';
const scanned = new Set(['tree_small_02_leaves', 'fern_02', 'periwinkle_plant']);
const instancing = node => node.extensions?.EXT_mesh_gpu_instancing?.attributes ?? {};
const beech = (doc, primitive) => /^Beech leaf [0-3]$/.test(doc.materials[primitive.material].name);

function open(path, base = directory) {
  const doc = JSON.parse(readFileSync(path)), binaries = new Map(), decoded = new Map();
  function read(index) {
    const {bufferView, byteOffset = 0, ...format} = doc.accessors[index];
    const view = doc.bufferViews[bufferView], ext = view.extensions.EXT_meshopt_compression;
    const stride = ext.byteStride, count = format.count;
    assert.equal(view.byteLength, ext.count * stride);
    const offset = view.byteOffset ?? 0;
    assert.ok(offset >= 0 && offset + view.byteLength <= doc.buffers[view.buffer].byteLength);
    assert.ok(count > 0 && byteOffset >= 0 && byteOffset % stride === 0 && byteOffset + count * stride <= view.byteLength);
    const bytes = {5120:1, 5121:1, 5122:2, 5123:2, 5125:4, 5126:4}[format.componentType];
    const size = bytes * {SCALAR:1, VEC2:2, VEC3:3, VEC4:4}[format.type];
    assert.equal(stride, view.byteStride ?? size);
    assert.ok(size <= stride);
    if (!decoded.has(bufferView)) {
      const {uri, byteLength} = doc.buffers[ext.buffer];
      if (!binaries.has(uri)) binaries.set(uri, readFileSync(base + uri));
      const source = binaries.get(uri), start = ext.byteOffset ?? 0;
      assert.equal(source.length, byteLength);
      assert.ok(start >= 0 && start + ext.byteLength <= byteLength);
      const data = Buffer.alloc(view.byteLength);
      MeshoptDecoder.decodeGltfBuffer(data, ext.count, stride, source.subarray(start, start + ext.byteLength), ext.mode, ext.filter);
      decoded.set(bufferView, data);
    }
    const data = decoded.get(bufferView).subarray(byteOffset, byteOffset + count * stride);
    return {format, data};
  }
  return {doc, read};
}

function indices({format, data}) {
  assert.ok(format.type === 'SCALAR' && [5123,5125].includes(format.componentType));
  const Type = format.componentType === 5123 ? Uint16Array : Uint32Array;
  return new Type(data.buffer, data.byteOffset, format.count);
}

function values({format, data}) {
  const Type = {5120:Int8Array, 5122:Int16Array, 5126:Float32Array}[format.componentType];
  return new Type(data.buffer, data.byteOffset, data.byteLength / Type.BYTES_PER_ELEMENT);
}

function checkInstances(read, attrs, node, primitive) {
  // Winding is +Z in the template. Positive scales preserve its handedness
  // under the inverse-transpose normal transform used by Three.js.
  const xyz = values(read(primitive.attributes.POSITION)), normals = values(read(primitive.attributes.NORMAL));
  const ids = indices(read(primitive.indices));
  const at = i => new Vector3().fromArray(xyz, 3*i);
  for (let k = 0; k < ids.length; k += 3) {
    const [a,b,c] = ids.subarray(k, k+3);
    const face = at(b).sub(at(a)).cross(at(c).sub(at(a))).normalize();
    assert.ok(face.z > .99, 'Reversed leaf face');
    for (const id of [a,b,c]) {
      const normal = new Vector3().fromArray(normals, 3*id);
      assert.ok(Math.abs(normal.length()-1) < 1e-6 && face.dot(normal) > .99);
    }
  }
  assert.ok(node.scale.every(s => s > 0));
  const root = new Quaternion(...(node.rotation ?? [0,0,0,1]));
  const orientation = new Quaternion(), normal = new Vector3();
  const {format} = read(attrs.ROTATION), q = values(read(attrs.ROTATION));
  const unit = format.normalized ? 2 ** (q.BYTES_PER_ELEMENT * 8 - 1) - 1 : 1;
  for (let i = 0; i < q.length; i += 4) {
    orientation.set(q[i]/unit, q[i+1]/unit, q[i+2]/unit, q[i+3]/unit);
    assert.ok(Math.abs(orientation.length()-1) < .001, 'Invalid leaf quaternion');
    normal.set(0,0,1).applyQuaternion(orientation).applyQuaternion(root);
    assert.ok(normal.y < 0, 'Reversed leaf orientation compared with build.py');
  }
  assert.ok(values(read(attrs.SCALE)).every(v => Number.isFinite(v) && v > 0));
  assert.ok(values(read(attrs.TRANSLATION)).every(Number.isFinite));
}

const masks = new Map(), fractions = new WeakMap();
function opacity(model, p, ids) {
  if (fractions.has(p)) return fractions.get(p);
  const m = model.doc.materials[p.material], tex = m.pbrMetallicRoughness.baseColorTexture;
  assert.equal(tex.texCoord ?? 0, 0); assert.ok(!tex.extensions);
  const t = model.doc.textures[tex.index], image = model.doc.images[t.extensions.EXT_texture_webp.source];
  if (!masks.has(image.name)) {
    const view = model.doc.bufferViews[image.bufferView], input = readFileSync(directory + model.doc.buffers[view.buffer].uri).subarray(view.byteOffset, view.byteOffset + view.byteLength);
    const raw = execFileSync('dwebp', ['-quiet', '-pam', '-o', '-', '--', '-'], {input, maxBuffer:72<<20});
    const header = raw.subarray(0, raw.indexOf('ENDHDR')).toString('ascii');
    const w=Number(header.match(/WIDTH (\d+)/)[1]), h=Number(header.match(/HEIGHT (\d+)/)[1]);
    assert.ok(header.includes('DEPTH 4'));
    masks.set(image.name,{w,h,pixels:raw.subarray(raw.indexOf('ENDHDR')+7)});
  }
  const {w,h,pixels} = masks.get(image.name);
  const uv = model.read(p.attributes.TEXCOORD_0);
  assert.ok([5123,5126].includes(uv.format.componentType)); const uMax=uv.format.normalized ? 65535:1;
  const UVType=uv.format.componentType===5123?Uint16Array:Float32Array; const pts = new UVType(uv.data.buffer,uv.data.byteOffset,uv.format.count*2);
  const weights = new Float64Array(ids.length/3);
  const samples = 192;
  for(let i=0;i<ids.length;i+=3) {
    const a=2*ids[i], b=2*ids[i+1], c=2*ids[i+2];
    let covered = 0;
    for(let k=0;k<samples;k++) {
      const r=Math.sqrt((k+.5)/samples), t=(k*.6180339887498949+.5)%1, A=1-r, B=r*(1-t), C=r*t;
      const x=(w+Math.floor(w*(A*pts[a]+B*pts[b]+C*pts[c])/uMax)%w)%w;
      const y=(h+Math.floor(h*(A*pts[a+1]+B*pts[b+1]+C*pts[c+1])/uMax)%h)%h;
      if(pixels[4*(y*w+x)+3]>=255*m.alphaCutoff)covered++;
    }
    weights[i/3]=covered/samples;
  }
  fractions.set(p, weights);
  return weights;
}

// Surface area before alpha masking, using each original nonuniform instance scale.
// Screen-space density also depends on the cutout mask and camera angle.
function area(model, node, primitive) {
  const pos = model.read(primitive.attributes.POSITION);
  const a = values(pos), step = a.length / pos.format.count;
  const unit = pos.format.normalized ? 2 ** (a.BYTES_PER_ELEMENT * 8 - 1) - 1 : 1;
  const scales = values(model.read(instancing(node).SCALE));
  const ids = indices(model.read(primitive.indices));
  let sum = 0;
  const weights = process.env.FOREST_VERIFY_MASKS ? opacity(model,primitive,ids) : null;
  for (let i=0; i<ids.length; i+=3) {
    const b = ids[i]*step, c = ids[i+1]*step, d = ids[i+2]*step;
    const x = a[c]-a[b], y = a[c+1]-a[b+1], z = a[c+2]-a[b+2];
    const u = a[d]-a[b], v = a[d+1]-a[b+1], w = a[d+2]-a[b+2];
    const cx = y*w-z*v, cy = z*u-x*w, cz = x*v-y*u;
    for (let j=0; j<scales.length; j+=3) {
      const sx = scales[j], sy = scales[j+1], sz = scales[j+2];
      sum += (weights?.[i/3] ?? 1)*Math.sqrt((cx*sy*sz)**2 + (cy*sx*sz)**2 + (cz*sx*sy)**2);
    }
  }
  return sum / (2 * unit * unit);
}

for (const tier of ['desktop', 'mobile']) {
  const before = open(directory + 'forest-' + tier + '-v8.gltf');
  const after = open(candidate + 'forest-' + tier + '-v9.gltf', candidate);
  const {doc} = after;
  assert.deepEqual(doc.materials, before.doc.materials);
  assert.deepEqual(doc.buffers.slice(2), before.doc.buffers.slice(2,-1));
  assert.deepEqual(doc.textures, before.doc.textures);
  const imageRefs = model => model.images.map(image => ({...image, bufferView:model.bufferViews[image.bufferView]}));
  assert.deepEqual(imageRefs(doc), imageRefs(before.doc));
  assert.deepEqual(doc.scenes[0].nodes.slice(0, before.doc.nodes.length), before.doc.scenes[0].nodes);
  assert.equal(doc.scenes[0].nodes.length, doc.nodes.length);
  assert.equal(new Set(doc.scenes[0].nodes).size, doc.nodes.length);
  for (const id of doc.scenes[0].nodes) assert.ok(doc.nodes[id]);
  doc.accessors.forEach((_, i) => after.read(i));
  for (const mesh of doc.meshes) for (const p of mesh.primitives) {
    const position = after.read(p.attributes.POSITION), {count, min, max} = position.format;
    const points = values(position), stride = points.length / count;
    for (let k = 0; k < 3; k++) {
      let lo = Infinity, hi = -Infinity;
      for (let j = k; j < points.length; j += stride) {
        lo = Math.min(lo, points[j]); hi = Math.max(hi, points[j]);
      }
      assert.equal(lo, Math.fround(min[k]), mesh.name);
      assert.equal(hi, Math.fround(max[k]), mesh.name);
    }
    for (const i of Object.values(p.attributes)) assert.equal(doc.accessors[i].count, count);
    const ids = indices(after.read(p.indices));
    assert.equal(ids.length % 3, 0);
    for (const id of ids) assert.ok(id < count);
  }

  const referenced = new Map(); let usedVertices=0;
  let originalNodes = 0, protectedNodes = 0, protectedPrimitives = 0, triangles = 0, vertices = 0, leaves = 0;
  let protectedInstances = 0; const areas = {};
  const stats = {};
  function countGeometry(model) {
    for (const n of model.nodes) {
      const count = model.accessors[instancing(n).TRANSLATION]?.count ?? 1;
      for (const p of model.meshes[n.mesh].primitives) {
        const name = model.materials[p.material].name;
        const key = beech(model, p) ? 'Beech leaf' : scanned.has(name) || name.startsWith('tree_small_02') ? name : 'other';
        const s = stats[key] ??= {oldTris:0, newTris:0, oldVerts:0, newVerts:0};
        s[model === doc ? 'newTris' : 'oldTris'] += count * model.accessors[p.indices].count / 3;
        s[model === doc ? 'newVerts' : 'oldVerts'] += count * model.accessors[p.attributes.POSITION].count;
      }
    }
  }
  countGeometry(before.doc); countGeometry(doc);
  function compare(a, b, label) {
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), label);
    for (const key of Object.keys(a)) {
      const x = before.read(a[key]), y = after.read(b[key]);
      assert.deepEqual(x.format, y.format, label);
      if (x.data.equals(y.data)) continue;
      // Meshopt may rotate the three corners when adjacent triangles change.
      assert.equal(key, 'indices', label + ' changed ' + key);
      const s = indices(x), t = indices(y);
      for (let i = 0; i < s.length; i += 3) {
        const shift = [0,1,2].find(k => s[i] === t[i+k] && s[i+1] === t[i+(k+1)%3] && s[i+2] === t[i+(k+2)%3]);
        assert.notEqual(shift, undefined, label + ' changed triangle at ' + i);
      }
    }
  }
  doc.nodes.forEach((node, i) => {
    const old = before.doc.nodes[i], mesh = doc.meshes[node.mesh], attrs = instancing(node);
    const count = doc.accessors[attrs.TRANSLATION]?.count ?? 1;
    for (const a of Object.values(attrs)) assert.equal(doc.accessors[a].count, count);
    for (const p of mesh.primitives) {
      triangles += count * doc.accessors[p.indices].count / 3;
      vertices += count * doc.accessors[p.attributes.POSITION].count;
      if (!referenced.has(p.indices)) referenced.set(p.indices, new Set(indices(after.read(p.indices))).size);
      usedVertices += count * referenced.get(p.indices);
    }
    if (!old || before.doc.meshes[old.mesh].primitives.every(p => beech(before.doc,p))) {
      assert.ok(mesh.primitives.every(p => beech(doc,p)));
      if (attrs.TRANSLATION !== undefined) {
        leaves += count;
        assert.equal(mesh.primitives.length, 1);
        assert.equal(doc.materials[mesh.primitives[0].material].doubleSided, true);
        checkInstances(after.read, attrs, node, mesh.primitives[0]);
      }
      if (old) assert.equal(node.name, old.name);
      return;
    }
    assert.deepEqual({...node, mesh:0, extensions:null}, {...old, mesh:0, extensions:null});
    compare(instancing(old), attrs, old.name);
    originalNodes++;
    if (attrs.TRANSLATION !== undefined) protectedInstances += count;
    const original = before.doc.meshes[old.mesh];
    let protectedCount = 0;
    assert.equal(mesh.name, original.name);
    assert.equal(mesh.primitives.length, original.primitives.length);
    original.primitives.forEach((p, j) => {
      const q = mesh.primitives[j];
      assert.equal(q.material, p.material);
      assert.equal(q.mode, p.mode);
      if (scanned.has(doc.materials[p.material].name)) {
        assert.ok(doc.accessors[q.indices].count > 0);
        const name = doc.materials[p.material].name;
        for (const attr of ['POSITION', 'NORMAL', 'TEXCOORD_0']) assert.ok(q.attributes[attr] !== undefined);
        if (name !== 'tree_small_02_leaves') compare(p.attributes, q.attributes, old.name);
        else {
          assert.equal(doc.materials[q.material].alphaMode, 'MASK');
          assert.equal(doc.materials[q.material].doubleSided, true);
          const ids = indices(after.read(q.indices));
          // Every sprig is a complete pair of triangles sharing one edge.
          assert.equal(ids.length % 6, 0);
          for (let k=0; k<ids.length; k+=6) assert.equal(new Set(ids.subarray(k,k+6)).size,4);
        }
        if (tier === 'desktop') {
          const totals = areas[name] ??= {before:0, after:0};
          totals.before += area(before, old, p);
          totals.after += area(after, node, q);
        }
        return;
      }
      compare({...p.attributes, indices:p.indices}, {...q.attributes, indices:q.indices}, old.name);
      protectedCount++;
      protectedPrimitives++;
    });
    if (protectedCount) protectedNodes++;
  });
  assert.equal(originalNodes, 682, 'Unexpected changes to non-Beech transforms');
  assert.equal(protectedNodes, 159);
  assert.equal(protectedPrimitives, 249);
  assert.equal(protectedInstances, 6439);
  assert.equal(leaves, 199280);
  assert.equal(triangles, 3920935);
  console.log({tier, originalNodes, protectedNodes, protectedPrimitives, protectedInstances, leaves, triangles, vertices, usedVertices, bytes:doc.buffers[0].byteLength});
  console.table(stats);
  if (tier === 'desktop') for (const [name, s] of Object.entries(areas))
    console.log(name, process.env.FOREST_VERIFY_MASKS ? 'approximate masked triangle area' : 'triangle surface area before alpha masking', (100*s.after/s.before).toFixed(2) + '%');
}
