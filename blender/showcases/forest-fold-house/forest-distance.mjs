// Fixed distance bands measured from the entire walkable footprint. No LOD popping.
// Run from project root after contact-package.cjs. Both tiers share one new buffer.
import {MeshoptDecoder,MeshoptEncoder,MeshoptSimplifier} from 'meshoptimizer';
import fs from 'node:fs';
import assert from 'node:assert/strict';
await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready,MeshoptSimplifier.ready]);
const dir='public/assets/showcases/forest-fold-house/desktop-v6/';
const bin=fs.readFileSync(dir+'forest-fold-house-desktop.bin');
let shared;
for(const tier of ['desktop','mobile']){
 const doc=JSON.parse(fs.readFileSync(dir+'forest-'+tier+'-v7.gltf'));
 const chunks=[],cache=new Map(),variants=new Map();
 let bytes=0,seed=7381,removed=0;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 function read(i){
   const a=doc.accessors[i],v=doc.bufferViews[a.bufferView],e=v.extensions.EXT_meshopt_compression;
   if(!cache.has(v)){
     const b=Buffer.alloc(v.byteLength);
     MeshoptDecoder.decodeGltfBuffer(b,e.count,e.byteStride,bin.subarray(e.byteOffset||0,(e.byteOffset||0)+e.byteLength),e.mode,e.filter);
     cache.set(v,b);
   }
   const at=a.byteOffset||0;
   return cache.get(v).subarray(at,at+a.count*e.byteStride);
 }
 function append(data,mode,stride,source){
   const count=data.length/stride,encoded=Buffer.from(MeshoptEncoder.encodeGltfBuffer(data,count,stride,mode));
   const fallback=doc.buffers[1],padding=(4-encoded.length%4)%4;
   const view={buffer:1,byteOffset:fallback.byteLength,byteLength:data.length,target:mode==='TRIANGLES'?34963:34962,
     extensions:{EXT_meshopt_compression:{buffer:doc.buffers.length,byteOffset:bytes,byteLength:encoded.length,byteStride:stride,count,mode}}};
   if(mode==='ATTRIBUTES')view.byteStride=stride;
   chunks.push(encoded,Buffer.alloc(padding));bytes+=encoded.length+padding;
   fallback.byteLength+=Math.ceil(data.length/4)*4;
   return doc.accessors.push({...source,byteOffset:0,count,bufferView:doc.bufferViews.push(view)-1})-1;
 }
 function indices(p){
   const a=doc.accessors[p.indices],k=read(p.indices);
   assert([5123,5125].includes(a.componentType));
   return Uint32Array.from(a.componentType===5125?new Uint32Array(k.buffer,k.byteOffset,a.count):new Uint16Array(k.buffer,k.byteOffset,a.count));
 }
 function setIndices(p,ids){
   const data=Buffer.from(new Uint32Array(ids).buffer);
   p.indices=append(data,'TRIANGLES',4,{type:'SCALAR',componentType:5125});
 }
 function thin(p,ratio){
   // Select whole connected leaf islands, retaining their UVs and shading.
   // Compensate for lost area by scaling each about its own centre.
   const pos=p.attributes.POSITION,source=read(pos),count=doc.accessors[pos].count;
   assert.equal(source.length,count*8);
   const parent=Array.from({length:count},(_,i)=>i),byPoint=new Map(),ids=indices(p);
   function root(i){return i===parent[i]?i:(parent[i]=root(parent[i]));}
   for(let i=0;i<count;i++){
     const key=source.subarray(i*8,i*8+6).toString('hex');
     if(byPoint.has(key))parent[i]=byPoint.get(key);else byPoint.set(key,i);
   }
   for(let i=0;i<ids.length;i+=3)for(let k=1;k<3;k++)parent[root(ids[i+k])]=root(ids[i]);
   const islands=new Map();
   for(let i=0;i<ids.length;i+=3){
     const key=root(ids[i]);
     if(!islands.has(key))islands.set(key,[]);
     islands.get(key).push(ids[i],ids[i+1],ids[i+2]);
   }
   const selected=[],vertices=[],out=Buffer.alloc(source.length),min=[32767,32767,32767],max=[-32767,-32767,-32767];
   for(const island of islands.values()){
     if(rand()>ratio)continue;
     const map=new Map();
     for(const i of island){
       if(!map.has(i)){map.set(i,vertices.length);vertices.push(i);}
       selected.push(map.get(i));
     }
     for(let c=0;c<3;c++){
       let avg=0;
       for(const i of map.keys())avg+=source.readInt16LE(8*i+2*c)/map.size;
       for(const [i,n] of map){
         const value=Math.round(avg+(source.readInt16LE(8*i+2*c)-avg)/Math.sqrt(ratio));
         const v=Math.max(-32767,Math.min(32767,value));
         out.writeInt16LE(v,8*n+2*c);min[c]=Math.min(v,min[c]);max[c]=Math.max(v,max[c]);
       }
     }
   }
   for(const [name,index] of Object.entries(p.attributes)){
     const a=doc.accessors[index],src=read(index),stride=src.length/a.count;
     const dst=name==='POSITION'?out.subarray(0,vertices.length*8):Buffer.alloc(vertices.length*stride);
     if(name!=='POSITION')vertices.forEach((v,i)=>src.copy(dst,i*stride,v*stride,v*stride+stride));
     p.attributes[name]=append(dst,'ATTRIBUTES',stride,name==='POSITION'?{...a,min,max}:a);
   }
   setIndices(p,selected);
 }
 function simplify(p,ratio){
   const pos=read(p.attributes.POSITION),xyz=new Float32Array(pos.length/8*3),ids=indices(p);
   for(let i=0;i<xyz.length;i++)xyz[i]=pos.readInt16LE(8*Math.floor(i/3)+2*(i%3))/32767;
   const [reduced]=MeshoptSimplifier.simplify(ids,xyz,3,Math.floor(ids.length*ratio/3)*3,.025,['Regularize']);
   if(reduced.length)setIndices(p,reduced);
 }
 const stats={};
 for(const n of doc.nodes){
   const a=n.extensions?.EXT_mesh_gpu_instancing?.attributes;
   if(!a)continue;
   const t=read(a.TRANSLATION),count=doc.accessors[a.TRANSLATION].count;
   assert.equal(t.length,12*count);
   let dist=Infinity;
   for(let i=0;i<t.length;i+=12)dist=Math.min(dist,Math.hypot(Math.max(0,Math.abs(t.readFloatLE(i))-8),Math.max(0,Math.abs(t.readFloatLE(i+8))-4)));
   const band=dist>=14?2:dist>=6?1:0;
   if(!band)continue;
   const key=n.mesh+'-'+band;
   if(!variants.has(key)){
     const m=structuredClone(doc.meshes[n.mesh]);
     let changed=false;
     for(const p of m.primitives){
       const name=doc.materials[p.material].name;
       if(name==='tree_small_02_leaves')thin(p,band===2?.22:.45);
       else if(['fern_02','periwinkle_plant'].includes(name))simplify(p,band===2?.35:.6);
       else continue;
       changed=true;
     }
     if(!changed)continue;
     variants.set(key,doc.meshes.push(m)-1);
   }
   const triangles=i=>doc.meshes[i].primitives.reduce((sum,p)=>sum+doc.accessors[p.indices].count/3,0);
   const next=variants.get(key),delta=(triangles(n.mesh)-triangles(next))*count;
   removed+=delta;stats[key]=(stats[key]||0)+delta;n.mesh=next;
 }
 const data=Buffer.concat(chunks);
 if(shared)assert(data.equals(shared));else shared=data;
 doc.buffers.push({byteLength:data.length,uri:'grove-v8.bin'});
 fs.writeFileSync(dir+'forest-'+tier+'-v8.gltf',JSON.stringify(doc));
 console.log({tier,bytes,removed,stats});
}
fs.writeFileSync(dir+'grove-v8.bin',shared);
