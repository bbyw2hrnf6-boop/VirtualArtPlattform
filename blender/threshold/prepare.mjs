import fs from 'node:fs';
import { createRequire } from 'node:module';
import { botanical } from './botanical.mjs';
import { details } from './details.mjs';
const sharp = createRequire(import.meta.url)('sharp');

export const dir = 'artifacts/threshold26/';
const decoded = 'artifacts/threshold-source/';
const { meshes, lamps } = JSON.parse(fs.readFileSync(decoded + 'geometry.json'));
const geo = fs.readFileSync(decoded + 'geometry.bin');
fs.mkdirSync(dir, { recursive: true });

const all = meshes
  .filter((m) => !/^(?:ARCH_(?:Leaf_[AB]|Stem|Plaque)|Botanical_.*|CATALOGUE_LABEL_.*)$/.test(m.name))
  .map(({ name, material, vbo, ibo, nv, ni }) => ({
    name,
    material,
    vertices: Array.from(new Float32Array(geo.buffer, geo.byteOffset + vbo, 8 * nv)),
    indices: Array.from(new Uint32Array(geo.buffer, geo.byteOffset + ibo, ni)),
  }));
// The original rounded slabs left a 40 mm trench. Retain the bevels, but
// close the joints to 3 mm and use a 2.5 mm radius at the finished surface.
for (const slab of all.filter((m) => m.name.startsWith('ARCH_Floor_Tile_'))) {
  const v = slab.vertices;
  for (let i = 0; i < v.length; i += 8) {
    for (const [axis, step] of [
      [0, 3.4],
      [2, 1.92],
    ]) {
      const edge = Math.round(v[i + axis] / step) * step;
      const d = v[i + axis] - edge;
      v[i + axis] = edge + Math.sign(d) * (0.0016 + Math.max(0, Math.abs(d) - 0.0196) * 0.18);
    }
    if (v[i + 1] > 0.02) v[i + 1] = 0.03525 + (v[i + 1] - 0.03525) * 0.18;
  }
}
all.push(...botanical(), ...details());
const bytes = (a) => Buffer.from(a.buffer);
const geometry = [];
for (const { vertices, indices, material } of all) {
  geometry.push(
    bytes(new Uint32Array([material, vertices.length / 8, indices.length])),
    bytes(new Float32Array(vertices)),
    bytes(new Uint32Array(indices)),
  );
}
fs.writeFileSync(dir + 'scene.bin', Buffer.concat(geometry));
fs.writeFileSync(
  dir + 'sources.bin',
  bytes(
    new Float32Array(
      lamps.filter((l) => l.type === 'spot' && l.pos[2] < 8).flatMap((l) => [...l.pos, ...l.dir]),
    ),
  ),
);
fs.writeFileSync(dir + 'original.json', JSON.stringify(all));
for (const [id, path] of Object.entries({
  5: 'public/assets/materials/aura-nero-marquina-v2',
  9: decoded + 'saddle-leather',
  15: 'public/assets/materials/aura-graphite-concrete-v5',
  16: decoded + 'smoked-walnut',
  ...Object.fromEntries(
    meshes.filter((m) => m.material >= 24).map((m) => [m.material, decoded + m.texture]),
  ),
})) {
  const { data, info } = await sharp(path + '.webp')
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  fs.writeFileSync(
    dir + 'tex' + id + '.bin',
    Buffer.concat([bytes(new Uint32Array([info.width, info.height])), data]),
  );
}
