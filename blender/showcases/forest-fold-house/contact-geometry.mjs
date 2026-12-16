// Extract the actual shipped triangles and their lightmap UVs, including quantization.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer';
import { Vector3, Quaternion, Matrix4 } from 'three';
import assert from 'node:assert/strict';
const dir='public/assets/showcases/forest-fold-house/desktop-v6/';
const out='artifacts/forest-v7/';
mkdirSync(out,{recursive:true});
const doc=JSON.parse(readFileSync(dir+'forest-fold-house-desktop.gltf'));
const bin=readFileSync(dir+doc.buffers[0].uri);
await MeshoptDecoder.ready;
const decoded=new Map();
function read(index){
  const a=doc.accessors[index],v=doc.bufferViews[a.bufferView],e=v.extensions.EXT_meshopt_compression;
  if(!decoded.has(v)){
    const bytes=Buffer.alloc(v.byteLength);
    MeshoptDecoder.decodeGltfBuffer(bytes,e.count,e.byteStride,bin.subarray(e.byteOffset||0,(e.byteOffset||0)+e.byteLength),e.mode,e.filter);
    decoded.set(v,bytes);
  }
  const bytes=decoded.get(v), type=a.componentType;
  assert([5122,5123,5125,5126].includes(type));
  const size=type<=5123?2:4;
  return (i,c=0)=>{
    const at=(a.byteOffset||0)+i*e.byteStride+c*size;
    const value=type===5122?bytes.readInt16LE(at):type===5123?bytes.readUInt16LE(at):type===5125?bytes.readUInt32LE(at):bytes.readFloatLE(at);
    return a.normalized?value/(type===5122?32767:65535):value;
  };
}
const groups=[],chunks=[];
for(const node of doc.nodes.filter(n=>n.extras?.baked_diffuse).sort((a,b)=>a.name<b.name?-1:1)){
  assert(!node.matrix && !node.children && !node.extensions);
  const matrix=new Matrix4().compose(new Vector3(...node.translation??[0,0,0]),new Quaternion(...node.rotation??[0,0,0,1]),new Vector3(...node.scale??[1,1,1]));
  for(const p of doc.meshes[node.mesh].primitives){
    const group=doc.materials[p.material].extras.forest_atlas_group;
    assert(group && p.mode===4 && doc.materials[p.material].emissiveTexture.texCoord===1);
    if(!groups.includes(group)) groups.push(group);
    const pos=read(p.attributes.POSITION),uv=read(p.attributes.TEXCOORD_1),idx=read(p.indices);
    const n=doc.accessors[p.indices].count,chunk=Buffer.alloc(n/3*64);
    let at=0;
    for(let i=0;i<n;i++){
      if(i%3===0)at=chunk.writeInt32LE(groups.indexOf(group),at);
      const j=idx(i),v=new Vector3(pos(j),pos(j,1),pos(j,2)).applyMatrix4(matrix);
      for(const x of [v.x,v.y,v.z,uv(j),uv(j,1)])at=chunk.writeFloatLE(x,at);
    }
    chunks.push(chunk);
  }
}
assert.equal(groups.length,20);
writeFileSync(out+'geometry.bin',Buffer.concat(chunks));
writeFileSync(out+'groups.json',JSON.stringify(groups));
console.log(groups);
