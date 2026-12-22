// Transfer static lighting to world-aligned charts for stone and plaster.
// Vertex colors are used for foliage, furniture, luminaires and metalwork.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('sharp');
const dir = 'artifacts/threshold26/';
const all = JSON.parse(fs.readFileSync(dir + 'original.json'));
const colors = fs.readFileSync(dir + 'colors.rgb');
const charts = [
  ['Threshold_Marquina', 2048, 2048, 92],
  ['Threshold_Plaster', 1536, 2304, 91],
  ['Threshold_Ceiling', 768, 768, 86],
];
for (const [name, width, height, quality] of charts) {
  const pixels = fs.readFileSync(dir + 'atlas' + charts.findIndex((c) => c[0] === name) + '.rgb');
  const s = sharp(pixels, { raw: { width, height, channels: 3 } });
  await s
    .clone()
    .webp({ quality, effort: 5 })
    .toFile(dir + name + '.webp');
  await s
    .resize({ width: width === 2048 ? 1280 : Math.round(width * 0.625) })
    .webp({ quality: 86, effort: 5 })
    .toFile(dir + name + '-compact.webp');
}

function walls(mesh) {
  // Remap shared corner vertices once per wall to keep adjacent charts separate.
  const source = mesh.vertices;
  const ids = new Map();
  const vertices = [],
    indices = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const tri = mesh.indices.slice(i, i + 3);
    const x = tri.reduce((s, j) => s + source[8 * j], 0) / 3;
    const z = tri.reduce((s, j) => s + source[8 * j + 2], 0) / 3;
    const side = Math.abs(x) > 6.7 && Math.abs(z) < 7.848;
    const chart = side ? (x < 0 ? 0 : 1) : z < 0 ? 2 : 3;
    for (const j of tri) {
      const key = j * 4 + chart;
      if (!ids.has(key)) {
        ids.set(key, vertices.length / 8);
        const point = source.slice(j * 8, j * 8 + 8);
        point[6] = 0.5 + point[side ? 2 : 0] / 16.8;
        point[7] = (chart + (6.1 - point[1]) / 6.4) / 4;
        vertices.push(...point);
      }
      indices.push(ids.get(key));
    }
  }
  return { ...mesh, vertices, indices, atlas: charts[1][0] };
}

// The source batches track fixtures together with the dark frame backing.
// Separate only overhead triangles so the dollhouse view can lift the rails
// and the lens housings together without hiding the picture frames.
function splitTracks(mesh) {
  const groups = [[], []];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const tri = mesh.indices.slice(i, i + 3);
    const overhead = tri.every((j) => {
      const [x, y, z] = mesh.vertices.slice(j * 8, j * 8 + 3);
      if (mesh.name.startsWith('DEMO_')) return y > 4.25 && Math.abs(x) < 6.56 && z > 8.3 && z < 15.6;
      return y > 4.45 && Math.abs(x) < 6.56 && Math.abs(z) < 7.47;
    });
    groups[Number(overhead)].push(...tri);
  }
  return groups.map((group, i) => {
    const ids = new Map(),
      vertices = [],
      colors = [];
    const indices = group.map((j) => {
      if (!ids.has(j)) {
        ids.set(j, vertices.length / 8);
        vertices.push(...mesh.vertices.slice(j * 8, j * 8 + 8));
        colors.push(...mesh.colors.slice(j * 3, j * 3 + 3));
      }
      return ids.get(j);
    });
    if (!indices.length) throw Error('Empty fixture batch ' + mesh.name);
    const name = i ? 'Threshold_Ceiling_' + mesh.name : mesh.name;
    return { name, vertices, indices, colors, material: mesh.material };
  });
}

let offset = 0;
const result = [];
for (const mesh of all) {
  const { name, material: m, vertices: v } = mesh;
  const start = offset;
  offset += (3 * v.length) / 8;
  if (/^(ARCH|DEMO)_(Shadow|Emissive)$/.test(name)) {
    mesh.colors = Array.from(colors.subarray(start, offset));
    result.push(...splitTracks(mesh));
    continue;
  }
  if (!name.startsWith('ARCH_') && !name.startsWith('Threshold_')) continue;
  if (m === 4 || m === 15) {
    result.push(walls(mesh));
    continue;
  }
  if (m === 5 || m === 6 || m === 1) {
    mesh.atlas = charts[m === 1 ? 2 : 0][0];
    for (let i = 0; i < v.length; i += 8) {
      v[i + 6] = 0.5 + v[i] / 14.6;
      v[i + 7] = 0.5 + v[i + 2] / 16.4;
    }
  } else mesh.colors = Array.from(colors.subarray(start, offset));
  // A 12 mm recessed strip falls below one sample per pixel at the
  // entrance on mobile. Bake its visible diffusion into a 32 mm aperture
  // on the front lip, so it remains continuous without a screen blur pass.
  if (m === 39) {
    for (let i = 0; i < v.length; i += 8) {
      if (name.includes('Ceiling')) {
        v[i + 1] = 5.451 + Math.sign(v[i + 1] - 5.451) * 0.016;
        v[i] = Math.sign(v[i]) * 6.596;
        v[i + 2] = Math.sign(v[i + 2]) * 7.516;
      } else {
        const axis = Math.sign(v[i]) * 3.14;
        v[i] = axis + Math.sign(v[i] - axis) * 0.016;
        v[i + 2] = -7.601;
      }
      mesh.colors.splice((i / 8) * 3, 3, 255, 215, 158);
    }
  }
  result.push(mesh);
}
if (colors.length !== offset) throw Error('Stale vertex bake');
fs.writeFileSync(dir + 'mesh.json', JSON.stringify(result));
