import fs from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer';
import { Matrix4, Matrix3, Quaternion, Vector3 } from 'three';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../artifacts/threshold-source/', import.meta.url));
fs.mkdirSync(root, { recursive: true });
const file = fs.readFileSync(root + '../../public/assets/demo/danny-gallery.glb');
const n = file.readUInt32LE(12);
const json = JSON.parse(file.subarray(20, 20 + n));
const bin = file.subarray(28 + n);
await MeshoptDecoder.ready;
const views = json.bufferViews.map((v) => {
  const e = v.extensions?.EXT_meshopt_compression;
  if (!e) return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
  const target = Buffer.alloc(e.count * e.byteStride);
  MeshoptDecoder.decodeGltfBuffer(
    target,
    e.count,
    e.byteStride,
    bin.subarray(e.byteOffset ?? 0, (e.byteOffset ?? 0) + e.byteLength),
    e.mode,
    e.filter ?? 'NONE',
  );
  return target;
});
for (const im of json.images) fs.writeFileSync(root + im.name + '.webp', views[im.bufferView]);
function accessor(idx) {
  const a = json.accessors[idx],
    v = json.bufferViews[a.bufferView],
    b = views[a.bufferView];
  const [len, read, den] = {
    5122: [2, 'readInt16LE', 32767],
    5123: [2, 'readUInt16LE', 65535],
    5126: [4, 'readFloatLE', 1],
  }[a.componentType];
  const stride = v.byteStride ?? len * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  return (i, c = 0) => {
    const raw = b[read]((a.byteOffset ?? 0) + stride * i + len * c);
    return a.normalized ? Math.max(-1, raw / den) : raw;
  };
}
let meshes = [],
  lamps = [],
  offset = 0,
  chunks = [],
  triangles = 0,
  vertices = 0;
function add(bytes) {
  chunks.push(bytes);
  const pos = offset;
  offset += bytes.length;
  return pos;
}
function visit(idx, base = new Matrix4(), parent = '') {
  const o = json.nodes[idx],
    name = o.name ?? parent;
  const mat = base
    .clone()
    .multiply(
      o.matrix
        ? new Matrix4().fromArray(o.matrix)
        : new Matrix4().compose(
            new Vector3(...(o.translation ?? [0, 0, 0])),
            new Quaternion(...(o.rotation ?? [0, 0, 0, 1])),
            new Vector3(...(o.scale ?? [1, 1, 1])),
          ),
    );
  for (const k of o.children ?? []) visit(k, mat, name);
  if (o.extensions?.KHR_lights_punctual)
    lamps.push({
      ...json.extensions.KHR_lights_punctual.lights[o.extensions.KHR_lights_punctual.light],
      pos: new Vector3().setFromMatrixPosition(mat).toArray(),
      dir: new Vector3(0, 0, -1).transformDirection(mat).toArray(),
    });
  if (o.mesh === undefined) return;
  for (const p of json.meshes[o.mesh].primitives) {
    if (p.mode !== 4) throw Error('not tris');
    const m = json.materials[p.material];
    const nm = new Matrix3().getNormalMatrix(mat);
    const pos = accessor(p.attributes.POSITION),
      normal = accessor(p.attributes.NORMAL),
      uv = p.attributes.TEXCOORD_0 !== undefined ? accessor(p.attributes.TEXCOORD_0) : () => 0;
    const nv = json.accessors[p.attributes.POSITION].count,
      ni = json.accessors[p.indices].count;
    const readIndex = accessor(p.indices),
      v = new Vector3(),
      N = new Vector3(),
      min = new Vector3(Infinity, Infinity, Infinity),
      max = new Vector3(-Infinity, -Infinity, -Infinity);
    const vb = Buffer.alloc(nv * 32),
      ib = Buffer.alloc(ni * 4);
    for (let i = 0; i < nv; i++) {
      v.set(pos(i, 0), pos(i, 1), pos(i, 2)).applyMatrix4(mat);
      N.set(normal(i, 0), normal(i, 1), normal(i, 2)).applyNormalMatrix(nm);
      min.min(v);
      max.max(v);
      [...v.toArray(), ...N.toArray(), uv(i, 0), uv(i, 1)].forEach((a, j) => {
        if (!Number.isFinite(a)) throw Error('invalid vertex');
        vb.writeFloatLE(a, 32 * i + j * 4);
      });
    }
    for (let i = 0; i < ni; i++) {
      const ix = readIndex(i);
      if (ix >= nv) throw Error('out of range');
      ib.writeUInt32LE(ix, 4 * i);
    }
    const rec = {
      name,
      node: idx,
      material: p.material,
      matname: m.name,
      texture:
        json.images[
          json.textures[m.pbrMetallicRoughness.baseColorTexture?.index]?.extensions.EXT_texture_webp
            .source
        ]?.name,
      min: min.toArray(),
      max: max.toArray(),
      nv,
      ni,
      vbo: add(vb),
      ibo: add(ib),
    };
    meshes.push(rec);
    triangles += ni / 3;
    vertices += nv;
    console.log(
      name,
      nv,
      ni / 3,
      rec.min.map((q) => q.toFixed(3)).join(','),
      rec.max.map((q) => q.toFixed(3)).join(','),
    );
  }
}
json.scenes[json.scene ?? 0].nodes.forEach((n) => visit(n));
fs.writeFileSync(root + 'geometry.bin', Buffer.concat(chunks));
fs.writeFileSync(
  root + 'geometry.json',
  JSON.stringify({ meshes, lamps, materials: json.materials }, null, 2),
);
console.log({ triangles, vertices, meshes: meshes.length, lamps: lamps.length });
