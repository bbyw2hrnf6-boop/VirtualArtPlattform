import assert from 'node:assert/strict';
import { MeshoptSimplifier } from 'meshoptimizer';

// Reuse each scanned plant's original vertex attributes and every placement.
// Keep UV seams for the masked fronds. Set a stricter error bound on dense
// periwinkles: reducing these to a fixed ratio alone loses entire small leaves.
export async function simplifyCover(doc, read, append) {
  await MeshoptSimplifier.ready;
  const placements = new Uint32Array(doc.meshes.length);
  for (const node of doc.nodes) {
    const translation = node.extensions?.EXT_mesh_gpu_instancing?.attributes.TRANSLATION;
    if (node.mesh !== undefined) placements[node.mesh] += doc.accessors[translation]?.count ?? 1;
  }
  let before = 0, after = 0;
  for (const [i, mesh] of doc.meshes.entries()) for (const p of mesh.primitives) {
    const name = doc.materials[p.material].name, fern = name === 'fern_02';
    if (!fern && name !== 'periwinkle_plant') continue;
    const {POSITION, TEXCOORD_0} = p.attributes;
    const count = doc.accessors[POSITION].count, position = read(POSITION), uv = read(TEXCOORD_0);
    const floats = doc.accessors[TEXCOORD_0].componentType === 5126;
    assert(count < 65535 && position.length === count*8 && uv.length === count*(floats ? 8 : 4));
    const xyz = new Float32Array(count*3), tex = new Float32Array(count*2);
    for (let j = 0; j < count; j++) {
      for (let k = 0; k < 3; k++) xyz[3*j+k] = position.readInt16LE(8*j+2*k)/32767;
      for (let k = 0; k < 2; k++) tex[2*j+k] = floats ? uv.readFloatLE(8*j+4*k) : uv.readUInt16LE(4*j+2*k)/65535;
    }
    const a = doc.accessors[p.indices], data = read(p.indices);
    const Type = a.componentType === 5125 ? Uint32Array : Uint16Array;
    const indices = Uint32Array.from(new Type(data.buffer, data.byteOffset, a.count));
    const small = indices.length/3 < 400;
    const ratio = fern ? .18 : small ? .45 : .14;
    const error = fern ? .038 : small ? .03 : .012;
    const target = Math.round(indices.length/3*ratio)*3;
    const [reduced] = MeshoptSimplifier.simplifyWithAttributes(indices, xyz, 3,
      tex, 2, [.2, .2], null, target, error, ['Regularize']);
    assert(reduced.length > 0 && reduced.length%3 === 0 && reduced.every(index => index < count));
    const packed = new Uint8Array(new Uint16Array(reduced).buffer);
    p.indices = append(packed, 2, {type:'SCALAR', componentType:5123}, undefined, 34963);
    before += placements[i]*indices.length/3;
    after += placements[i]*reduced.length/3;
  }
  console.log('Ground cover triangles', {before, after});
}
