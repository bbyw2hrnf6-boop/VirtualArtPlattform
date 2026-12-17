// Offline orthographic catalogue renders from the live Y-up Studio meshes.
// Run from the repository root with Node 22.23+ and libwebp's CLI tools:
// node --experimental-strip-types scripts/studio-objects.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Color, Vector3 } from 'three';
import { DECOR_CATALOG } from '../src/features/gallery/designCatalog.ts';
import { createDesignObject } from '../src/features/gallery/scene/designObjects.ts';

const dir = 'artifacts/catalog';
const size = 416, pixels = size * size, tile = 156;
const sheet = Buffer.alloc(pixels * DECOR_CATALOG.length * 3);
const files = {
  marble: 'aura-calacatta-marble-v4', walnut: 'aura-american-walnut-v2',
  travertine: 'aura-roman-travertine-v2', 'travertine-floor': 'premium-v3/honed-limestone',
};
const textures = new Map();
function readMap(id) {
  if (id === 'ceramic') return () => new Color('#b9aa91');
  const bytes = execFileSync('dwebp', ['-quiet', '-ppm', '-resize', '384', '384',
    'public/assets/materials/' + files[id] + '.webp', '-o', '-']);
  const rgb = bytes.subarray(-384 * 384 * 3);
  const repeat = id === 'walnut' ? .38 : .55;
  const coord = v => Math.floor(((v * repeat % 1) + 1) % 1 * 384);
  return (u,v) => {
    const n = (coord(u) + 384 * (383 - coord(v))) * 3;
    return new Color(rgb.readUIntBE(n, 3));
  };
}
const up = new Vector3(0,1,0), view = new Vector3(0,.35,1).normalize();
const rows = new Vector3().crossVectors(new Vector3(1,0,0), view);
const axis = p => [p.x, p.dot(rows), p.dot(view)];
const screen = v => (v + .5) * size;

// Rasterise both the camera and each area-light depth map. Interpolate the
// actual normals, UVs and vertex colours only at the visible camera samples.
function draw(parts, project, shade) {
  const z = new Float32Array(pixels).fill(-Infinity);
  for (const {vertices, index, material} of parts) {
    const points = vertices.map(({p}) => project(p));
    for (let i=0; i<index.length; i+=3) {
      const a = index[i], b = index[i+1], c = index[i+2];
      const [x0,y0,z0] = points[a], [x1,y1,z1] = points[b], [x2,y2,z2] = points[c];
      const dx1=x1-x0, dx2=x2-x0, dy1=y1-y0, dy2=y2-y0;
      const det=dx1*dy2-dx2*dy1;
      if (Math.abs(det)<1e-8) continue;
      const right = Math.min(size-1, Math.max(x0,x1,x2));
      const bottom = Math.min(size-1, Math.max(y0,y1,y2));
      for (let y=Math.max(0,Math.ceil(Math.min(y0,y1,y2))); y<=bottom; y++) {
        for (let x=Math.max(0,Math.ceil(Math.min(x0,x1,x2))); x<=right; x++) {
          const u=((x-x0)*dy2-(y-y0)*dx2)/det, v=((y-y0)*dx1-(x-x0)*dy1)/det, w=1-u-v;
          if (u<0 || v<0 || w<0) continue;
          const depth=w*z0+u*z1+v*z2, n=y*size+x;
          if (depth < z[n]) continue;
          z[n] = depth;
          if (shade) shade(n, vertices[a], vertices[b], vertices[c], w, u, v, material);
        }
      }
    }
  }
  return z;
}

function render(id, slot) {
  const root = createDesignObject(id, 'light', key => {
    if (!textures.has(key)) textures.set(key, readMap(key));
    return textures.get(key);
  });
  const azimuth = ({'arc-lamp': -.18, 'rope-barrier': -.23, 'stone-sculpture': -.31})[id] ?? -.55;
  const parts = root.children.filter(child => child.isMesh).map(({geometry,material}) => {
    geometry.rotateY(azimuth);
    const {position, normal, uv, color} = geometry.attributes;
    const vertices = Array.from({length:position.count}, (_,i) => ({
      p: new Vector3().fromBufferAttribute(position,i),
      normal: new Vector3().fromBufferAttribute(normal,i),
      uv: new Vector3(uv.getX(i),uv.getY(i),0),
      color: color ? new Vector3().fromBufferAttribute(color,i) : new Vector3(1,1,1),
    }));
    return {vertices, material, index:geometry.index?.array ?? vertices.map((_,i)=>i)};
  });
  const points = parts.flatMap(part => part.vertices.map(({p})=>axis(p)));
  const bounds = [0,1].map(i => {
    const xy = points.map(p=>p[i]);
    return [Math.min(...xy),Math.max(...xy)];
  });
  const scale = .84 / Math.max(...bounds.map(([a,b]) => b-a));
  const [cx,cy] = bounds.map(([a,b]) => (a+b)*scale/2);
  for (const {vertices} of parts) for (const {p} of vertices) p.multiplyScalar(scale).sub(new Vector3(cx,0,cy/rows.z));
  const scene = new Array(pixels);
  draw(parts, p=>[screen(p.x),screen(p.dot(rows)),p.dot(view)], (index,a,b,c,w,u,v,m) => {
    const mix = key => a[key].clone().multiplyScalar(w).addScaledVector(b[key],u).addScaledVector(c[key],v);
    const n = mix('normal').normalize(), tint = mix('color'), uv = mix('uv');
    if (n.dot(view)<0) n.negate();
    const base = m.color.clone().multiply(new Color(tint.x,tint.y,tint.z));
    if (m.map) base.multiply(m.map(uv.x,uv.y));
    scene[index] = {n, p:mix('p'), base, metal:m.metalness, rough:m.roughness, glow:m.emissive.clone().multiplyScalar(m.emissiveIntensity)};
  });

  // Soft studio key, cool bounce, and a narrow highlight along the rear edge.
  const exposures = [];
  for (const [x,y,z,energy,count,radius] of [[-.8,1,.75,1.18,30,.6],[.81,.61,-.94,.76,12,.51],[.6,.6,1,.32,10,.64]]) {
    const center = new Vector3(x,y,z).normalize();
    const right = new Vector3().crossVectors(up,center).normalize();
    const vertical = new Vector3().crossVectors(right,center);
    for(let i=0;i<count;i++) {
      const a=i*2.4, r=radius*Math.sqrt((i+.5)/count);
      const dir = center.clone().addScaledVector(right,Math.cos(a)*r).addScaledVector(vertical,Math.sin(a)*r).normalize();
      const h = dir.clone().add(view).normalize();
      const sx = new Vector3().crossVectors(up,dir).normalize();
      const sy = new Vector3().crossVectors(dir,sx);
      const zMap = draw(parts, p=>[screen(p.dot(sx)*.48),screen(p.dot(sy)*.48),p.dot(dir)]);
      exposures.push({dir, h, sx, sy, zMap, weight:energy/count});
    }
  }
  const ground = new Color('#c1bbad');
  for (let i=0;i<pixels;i++) {
    const x=i%size, y=Math.floor(i/size);
    const {p,n,base,metal,rough,glow} = scene[i] ?? {
      p: new Vector3(x/size-.5,0,(y/size-.5)/rows.z), n:up, base:ground, metal:0, rough:1, glow:new Color(0,0,0),
    };
    let diffuse=.134+.093*n.y, shine=.065;
    const power=2/(rough*rough)**2;
    for (const {dir,h,sx,sy,zMap,weight} of exposures) {
      const nl=n.dot(dir);
      if (nl<0) continue;
      const u=Math.round(screen(p.dot(sx)*.48)), v=Math.round(screen(p.dot(sy)*.48));
      if (u>=0&&v>=0&&u<size&&v<size&&zMap[v*size+u]>p.dot(dir)+.0035/Math.max(.18,nl)) continue;
      diffuse+=nl*weight;
      shine+=weight*nl*Math.pow(Math.max(0,n.dot(h)),power)*(power+2)/8;
    }
    const rgb = base.clone().multiplyScalar((1-metal)*diffuse + metal*(.26+shine*1.6)).addScalar(.035*shine).add(glow);
    const offset=3*(slot*size+x+y*size*DECOR_CATALOG.length);
    for (const [j,c] of [rgb.r,rgb.g,rgb.b].entries()) sheet[offset+j]=Math.min(255,255*Math.sqrt(c/(1+c*.85)));
  }
}

mkdirSync(dir, {recursive:true});
DECOR_CATALOG.forEach(({id},index) => render(id,index));
const header = Buffer.from('P6\n'+size*DECOR_CATALOG.length+' '+size+'\n255\n');
writeFileSync(dir+'/objects.ppm',Buffer.concat([header,sheet]));
execFileSync('cwebp', ['-quiet','-q','94','-m','6','-resize',String(tile*DECOR_CATALOG.length),String(tile),
  dir+'/objects.ppm','-o','src/assets/studio-objects.webp']);
