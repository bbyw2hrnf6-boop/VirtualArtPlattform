// Bake hemisphere visibility for Rooted Silence only, using the final browser
// geometry (including face details, its foot, and the separate stone plinth).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

export async function traceIvory(doc, body, tracer) {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const decoded = new Map();
  function accessor(id) {
    const a = doc.accessors[id], view = doc.bufferViews[a.bufferView];
    const ext = view.extensions.EXT_meshopt_compression;
    if (!decoded.has(view)) {
      const data = Buffer.alloc(view.byteLength);
      const encoded = body.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength);
      MeshoptDecoder.decodeGltfBuffer(data, ext.count, ext.byteStride, encoded, ext.mode, ext.filter);
      decoded.set(view, data);
    }
    const bytes = decoded.get(view);
    assert([5120, 5122, 5123].includes(a.componentType));
    if (a.componentType !== 5123) assert(a.normalized);
    return (i, c = 0) => {
      const offset = (a.byteOffset || 0) + i * ext.byteStride;
      if (a.componentType === 5123) return bytes.readUInt16LE(offset);
      return a.componentType === 5120 ? Math.max(-1, bytes.readInt8(offset + c) / 127)
        : Math.max(-1, bytes.readInt16LE(offset + 2 * c) / 32767);
    };
  }
  const triangles = [];
  let target, samples;
  function collect(id, parent) {
    const node = doc.nodes[id];
    const matrix = new Matrix4().compose(
      new Vector3(...node.translation ?? [0, 0, 0]),
      new Quaternion(...node.rotation ?? [0, 0, 0, 1]),
      new Vector3(...node.scale ?? [1, 1, 1]),
    ).premultiply(parent);
    for (const child of node.children ?? []) collect(child, matrix);
    if (node.mesh === undefined || !(node.extras?.artwork_id === 'S01' || node.name === 'A_furniture_transport')) return;
    assert(!node.matrix && Math.abs(node.scale[0] - node.scale[1]) < 1e-6 && Math.abs(node.scale[0] - node.scale[2]) < 1e-6);
    for (const p of doc.meshes[node.mesh].primitives) {
      const pos = accessor(p.attributes.POSITION), normal = accessor(p.attributes.NORMAL), index = accessor(p.indices);
      const count = doc.accessors[p.attributes.POSITION].count;
      const positions = Array.from({ length: count }, (_, i) =>
        new Vector3(pos(i), pos(i, 1), pos(i, 2)).applyMatrix4(matrix));
      const vertices = doc.accessors[p.indices].count, stream = new Float32Array(vertices * 3);
      for (let i = 0; i < vertices; i++) positions[index(i)].toArray(stream, i * 3);
      triangles.push(Buffer.from(stream.buffer));
      if (node.extras?.artwork_id === 'S01' && doc.materials[p.material].name.startsWith('Porous ivory limestone')) {
        assert(!target && p.attributes.COLOR_0 === undefined);
        target = p;
        samples = new Float32Array(count * 6);
        for (let i = 0; i < count; i++) {
          positions[i].toArray(samples, i * 6);
          new Vector3(normal(i), normal(i, 1), normal(i, 2)).transformDirection(matrix).toArray(samples, i * 6 + 3);
        }
      }
    }
  }
  for (const id of doc.scenes[0].nodes) collect(id, new Matrix4());
  assert(target && samples && triangles.length === 4);
  const count = samples.length / 6;
  const input = Buffer.concat([Buffer.from(Uint32Array.of(count).buffer), Buffer.from(samples.buffer), ...triangles]);
  const visibility = execFileSync(tracer, { input });
  assert.equal(visibility.length, count);
  const colors = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i++) colors.fill(visibility[i], i * 4, i * 4 + 3);
  const encoded = MeshoptEncoder.encodeGltfBuffer(colors, count, 4, 'ATTRIBUTES');
  const roundTrip = Buffer.alloc(colors.length);
  MeshoptDecoder.decodeGltfBuffer(roundTrip, count, 4, encoded, 'ATTRIBUTES');
  assert(roundTrip.equals(colors));
  assert(visibility.every(v => v >= 89) && visibility.some(v => v === 255) && visibility.some(v => v < 185));
  return { material: target.material, count, encoded };
}

export function applyIvory(doc, body, { material, count, encoded }) {
  const targets = doc.meshes.flatMap(mesh => mesh.primitives).filter(p => p.material === material);
  assert.equal(targets.length, 1);
  const [target] = targets;
  assert.equal(doc.accessors[target.attributes.POSITION].count, count);
  assert(doc.materials[material].name.startsWith('Porous ivory limestone'));
  assert.equal(target.attributes.COLOR_0, undefined);
  // VEC3 with one alignment byte, not an alpha channel. Preserve the material
  // and atlas UVs, and keep the virtual meshopt buffer four-byte aligned.
  const virtual = doc.buffers[1];
  assert(virtual.byteLength % 4 === 0 && body.length % 4 === 0);
  target.attributes.COLOR_0 = doc.accessors.length;
  doc.accessors.push({bufferView: doc.bufferViews.length, componentType: 5121, normalized: true, count, type: 'VEC3'});
  doc.bufferViews.push({
    buffer: 1, byteOffset: virtual.byteLength, byteLength: count * 4, byteStride: 4, target: 34962,
    extensions: { EXT_meshopt_compression: {buffer: 0, byteOffset: body.length, byteLength: encoded.length,
      mode: 'ATTRIBUTES', byteStride: 4, count} },
  });
  virtual.byteLength += count * 4;
  const result = Buffer.concat([body, encoded, Buffer.alloc((4 - encoded.length % 4) % 4)]);
  doc.buffers[0].byteLength = result.length;
  return result;
}
