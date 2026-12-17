/** Assemble v9 from woodland.mjs and the Cycles render made by ridge.py.
 * Reuse the original material bytes. The two tiers share one set of indirect
 * lighting maps. Detailed surfaces and contact shading remain independent. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
const sharp = createRequire(import.meta.url)('sharp');
const dir = 'public/assets/showcases/forest-fold-house/desktop-v6/';
const input = 'artifacts/forest-v9/candidate/';
const name = tier => 'forest-' + tier + '-v9.gltf';
const model = tier => JSON.parse(readFileSync(input + name(tier)));
const charts = JSON.parse(readFileSync(dir + '../night-v1/manifest.json')).groups;
const mobile = model('mobile');
const files = new Map();
const imageBytes = (doc, i) => {
  const view = doc.bufferViews[doc.images[i].bufferView], uri = doc.buffers[view.buffer].uri;
  if (!files.has(uri)) files.set(uri, readFileSync(dir + uri));
  return files.get(uri).subarray(view.byteOffset, view.byteOffset + view.byteLength);
};
copyFileSync(input + 'woodland-v9.bin', dir + 'woodland-v9.bin');

// Two parallax layers beyond all walkable areas. Follow the master ridge
// elevation. Wrap by mirroring every other copy to avoid a cut at the seam.
const points = [], normals = [], uvs = [], faces = [];
for (const [radius, repeats, height, phase] of [[27,4,13,.4], [43,6,20,1.3]]) {
  const segments = repeats * 56;
  for (let i=0; i<=segments; i++) {
    const a = i / segments * 2 * Math.PI + phase, u = i * repeats / segments;
    const r = radius + 1.6*Math.sin(a*7) + .8*Math.cos(a*11);
    const x = r*Math.cos(a), y = r*Math.sin(a);
    const base = -.8 + 3.63*Math.min(1,Math.max(0,(y-2)/4.5)) + Math.min(1,(r-19)/23)*(3.2+.7*Math.sin(3*a));
    const k = points.length / 3;
    points.push(x, base, -y, x, base + height + 1.2*Math.cos(a*5), -y);
    normals.push(0,1,0, 0,1,0);
    const t = Math.abs(u % 2 - 1);
    uvs.push(t,1,t,0);
    if (i<segments) faces.push(k,k+1,k+2,k+2,k+1,k+3);
  }
}
for (const tier of ['desktop','mobile']) {
  const small = tier === 'mobile', doc = model(tier);
  const parts = [];
  let size = 0, area = 0;
  // Add a tier-specific ridge pack beside the shared geometry. On desktop build
  // separate texture packs, retaining every UV and all original samplers.
  if (!small) doc.buffers.length = 2;
  const flush = () => {
    const uri = 'desktop-v9-' + (doc.buffers.length-2) + '.bin';
    writeFileSync(dir + uri, Buffer.concat(parts));
    doc.buffers.push({ uri, byteLength:size });
    parts.length = size = 0;
  };
  const append = (data, view = {}) => {
    view.buffer = doc.buffers.length;
    view.byteOffset = size;
    view.byteLength = data.byteLength;
    const pad = (4-data.byteLength%4)%4;
    parts.push(data,Buffer.alloc(pad));
    size += data.byteLength + pad;
    return view;
  };
  const original = model(tier);
  for (const [i,image] of doc.images.entries()) {
    assert.equal(image.name,mobile.images[i].name);
    const chart = charts[image.name];
    const data = imageBytes(chart ? mobile : original, i);
    const meta = await sharp(data).metadata();
    assert.equal(image.mimeType,'image/' + meta.format);
    if (chart) {
      assert.equal(meta.width,chart.mobile.width);
      assert.equal(meta.height,chart.mobile.height);
    }
    area += meta.width * meta.height;
    if (!small) {
      if (size+data.length>12*1024**2) flush();
      append(data,doc.bufferViews[image.bufferView]);
    }
  }
  if (!small) flush();
  const attr = (data,type,count,props={}) => doc.accessors.push({
    type,count,componentType:type==='SCALAR'?5123:5126,
    bufferView:doc.bufferViews.push(append(Buffer.from(data.buffer),{target:type==='SCALAR'?34963:34962}))-1,...props,
  })-1;
  const columns = [0,1,2].map(c=>points.filter((_,i)=>i%3===c));
  const POSITION = attr(new Float32Array(points),'VEC3',points.length/3,{
    min:columns.map(c=>Math.fround(Math.min(...c))), max:columns.map(c=>Math.fround(Math.max(...c))),
  });
  const NORMAL = attr(new Float32Array(normals),'VEC3',normals.length/3);
  const TEXCOORD_0 = attr(new Float32Array(uvs),'VEC2',uvs.length/2);
  const indices = attr(new Uint16Array(faces),'SCALAR',faces.length);
  const width = small ? 1536 : 3072;
  const trees = await sharp('artifacts/forest-v9/ridge.png').resize(width).webp({quality:85,alphaQuality:72,effort:5}).toBuffer();
  const source = doc.images.push({name:'Woodland ridge',mimeType:'image/webp',bufferView:doc.bufferViews.push(append(trees))-1})-1;
  const index = doc.textures.push({extensions:{EXT_texture_webp:{source}}})-1;
  const material = doc.materials.push({name:'Woodland ridge',alphaMode:'MASK',alphaCutoff:.36,
    pbrMetallicRoughness:{baseColorTexture:{index},metallicFactor:0,roughnessFactor:1}})-1;
  const mesh = doc.meshes.push({primitives:[{attributes:{POSITION,NORMAL,TEXCOORD_0},indices,material}]})-1;
  doc.scenes[doc.scene].nodes.push(doc.nodes.push({name:'Woodland ridge',mesh})-1);
  const uri = 'ridge-' + tier + '-v9.bin';
  writeFileSync(dir + uri, Buffer.concat(parts));
  doc.buffers.push({uri,byteLength:size});
  const json = JSON.stringify(doc);
  writeFileSync(dir + name(tier),json);
  const total = Buffer.byteLength(json) + doc.buffers.reduce((n,b)=>n+(b.uri?b.byteLength:0),0);
  console.log({ tier,total,ridge:size,triangles:faces.length/3,textureMiB:Math.round((area+width**2/3)*16/3/1048576) });
}
