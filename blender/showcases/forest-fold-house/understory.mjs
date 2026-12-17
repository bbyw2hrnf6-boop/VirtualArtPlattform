/** The decimated source contains disconnected triangle fragments. Rebuild
 * whole scanned sprigs using the intact branch in the retained alpha atlas.
 * This is fixed world-space geometry; no camera-facing billboards. */
import assert from 'node:assert/strict';
import { Vector3 } from 'three';

export function clusterSprigs(doc,read,append) {
  const canopy = doc.meshes.flatMap(m=>m.primitives).filter(p=>doc.materials[p.material].name==='tree_small_02_leaves');
  assert.equal(canopy.length,3);
  const original = canopy[0], pos = read(original.attributes.POSITION), ids = read(original.indices);
  const point = i => new Vector3(...[0,2,4].map(axis=>pos.readInt16LE(8*ids.readUInt32LE(4*i)+axis)/32767));
  const surfaces=[];
  let area=0, seed=11649;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<ids.length/4;i+=3) {
    const a=point(i), b=point(i+1), c=point(i+2);
    const normal=b.clone().sub(a).cross(c.clone().sub(a));
    area+=normal.length()/2;
    surfaces.push({area,normal:normal.normalize(),centre:a.add(b).add(c).multiplyScalar(1/3)});
  }
  assert(Math.abs(area-2.36)<.01);
  const bytes = a=>new Uint8Array(a.buffer);
  for(const [tier,p] of canopy.entries()) {
    const count=[2450,1150,700][tier], step=area/count;
    const positions=[], normals=[], uvs=[], indices=[];
    const min=[32767,32767,32767], max=[-32767,-32767,-32767];
    let cursor=0;
    for(let i=0;i<count;i++) {
      // Stratified sampling of the full crown by triangle area. Large
      // fragments get proportionally more coverage than tiny slivers.
      const sample=(i+random())*step;
      while(surfaces[cursor].area<sample)cursor++;
      const {normal,centre}=surfaces[cursor];
      const axis=new Vector3(centre.x, .15, centre.z).normalize();
      const right=new Vector3().crossVectors(axis,normal).normalize().applyAxisAngle(normal,(random()-.5)*1.3);
      const up=new Vector3().crossVectors(normal,right);
      const length=Math.sqrt(step*1.6/.64);
      const first=positions.length/4;
      for(const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
        const pt=centre.clone().addScaledVector(right,x*length*.32).addScaledVector(up,y*length*.5);
        for(const [k,v] of pt.toArray().entries()) {
          const value=Math.round(Math.max(-1,Math.min(1,v))*32767);
          positions.push(value);min[k]=Math.min(min[k],value);max[k]=Math.max(max[k],value);
        }
        positions.push(0);
        normals.push(...normal.toArray().map(v=>Math.round(v*127)),0);
        // Right-hand spray in tree_small_02_leaves_diff: seven leaf blades
        // and their vertical stem, cropped clear of adjacent atlas islands.
        uvs.push(Math.round((x<0?.535:.843)*65535),Math.round((y<0?.6:.14)*65535));
      }
      indices.push(first,first+1,first+2,first,first+2,first+3);
    }
    const add=(data, stride, type, componentType, extra={})=>append(bytes(data),stride,
      {type,componentType,normalized:true,...extra},undefined,34962);
    const uv=add(new Uint16Array(uvs),4,'VEC2',5123);
    p.attributes={
      POSITION:add(new Int16Array(positions),8,'VEC3',5122,{min,max}),
      NORMAL:add(new Int8Array(normals),4,'VEC3',5120),
      TEXCOORD_0:uv,TEXCOORD_1:uv,
    };
    p.indices=append(bytes(new Uint16Array(indices)),2,{type:'SCALAR',componentType:5123},undefined,34963);
  }
}
