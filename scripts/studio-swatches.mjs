// Offline only. Run from the repository root with Node 22.23+ and libwebp's CLIs.
// A single atlas keeps browsing finishes independent of downloading 3D textures.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { WALL_OPTIONS, FLOOR_OPTIONS, CEILING_OPTIONS, LIGHTING_OPTIONS } from '../src/features/gallery/designCatalog.ts';
import { ARTWORK_FRAME_OPTIONS, ARTWORK_MAT_OPTIONS } from '../src/features/gallery/artworkPresentation.ts';

const width = 224, height = 128, cols = 7;
const atlas = Buffer.alloc(cols ** 2 * width * height * 3);
const scene = readFileSync('src/features/gallery/scene/roomFinishes.ts', 'utf8');
// Read the existing asset map; never fetch or embed the full-size maps in Studio UI.
const texturePaths = new Map(Array.from(scene.matchAll(/^\s*"?([\w-]+)"?:\s*"\.\/(assets\/materials\/[^"]+\.webp)"/gm),
  ([, id, path]) => [id, path]));
function texture(path) {
  const size = String(width);
  const bytes = execFileSync('dwebp', ['-quiet', '-ppm', '-resize', size, size, 'public/' + path, '-o', '-']);
  const start = bytes.length - width * width * 3;
  return (x, y) => {
    const i = start + ((y + (width - height) / 2) * width + x) * 3;
    return bytes.subarray(i, i + 3);
  };
}
const rgb = hex => [16, 8, 0].map(bits => (hex >> bits) & 255);
const tone = (hex, light = 0) => rgb(hex).map(c => c + light);
let seed = 12;
const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5;

function surface(id) {
  if (texturePaths.has(id)) return texture(texturePaths.get(id));
  // Representative studies of the remaining seeded CanvasTexture finishes.
  const base = { linen: 0xc8c0b3, sage: 0x8c9b88, 'ink-blue': 0x344752, 'dusty-rose': 0xb98f89, sand: 0xc7b697, cork: 0xaa8153 };
  if (id === 'parquet' || id === 'terracotta') {
    const tile = id === 'terracotta', step = tile ? 60 : 28;
    const grain = Array.from({length: 64}, () => noise() * 18);
    return (x, y) => {
      const col = Math.floor(x / step), row = Math.floor(y / step);
      const line = ((col + row) % 2 ? x : y) % 5 === 0;
      const seam = x % step === 0 || y % step === 0;
      return tone(tile ? 0xb26043 : 0xb4885e, noise() * 12 + grain[col + row * 8] - (seam ? 20 : !tile && line ? 10 : 0));
    };
  }
  if (id === 'basalt-terrazzo') {
    const chips = Array.from({length: 250}, () => [(noise() + .5) * width, (noise() + .5) * height, 1 + (noise() + .5) * 3]);
    return (x, y) => {
      const i = chips.findIndex(([cx, cy, r]) => Math.abs(x - cx) + Math.abs(y - cy) < r);
      return tone(i < 0 ? 0x303536 : [0x8c8171, 0x626c69, 0x7c7367, 0x1a2425][i % 4], noise() * 8);
    };
  }
  if (!base[id]) throw new Error('Missing Studio sample: ' + id);
  return (x, y) => tone(base[id], noise() * (id === 'cork' ? 42 : 10) +
    (id === 'linen' ? (x % 3 + y % 3 - 2) * 8 : Math.sin(x / 23 + Math.cos(y / 11)) * 3));
}

// Projection studies of each fixture and its colour temperature, not room renders.
function ceiling(id) {
  return (x, y) => {
    const u = Math.abs(x - width / 2) / (1 + y / 165), v = Math.abs(y - 60);
    const shade = noise() * 5 - v * .15 - u * .15;
    if (id === 'gallery') return tone(Math.abs(u - 32) < 1.8 ? 0x32322f : 0xe9e6de, shade);
    if (id === 'dark') {
      const d = Math.min(u, Math.abs(u - 44));
      return d < 1.45 ? rgb(0xfff6df) : tone(0x25231f, shade + 60 / d);
    }
    if (id === 'vaulted') {
      const arch = y - 52 * (u / 100) ** 2;
      return tone(Math.abs((arch + 55) % 48 - 22) < 2.5 ? 0x948677 : 0xe6d4ba, shade - u / 3);
    }
    const edge = Math.max(u - 56, v - 38);
    if (id === 'warm') return tone(Math.abs(edge) < 2 ? 0x786040 : 0xccac81, shade - 28 / (1 + Math.abs(edge)));
    return edge < 0 ? tone(0xe9f8ff, -v / 5) : tone(edge < 2 ? 0x414442 : 0xd8d7ce, shade + 20 / (1 + edge));
  };
}
function lighting(id) {
  const [hex, intensity, spread] = { daylight: [0xfff8e9, .92, 1], museum: [0xffe6bd, .55, .6], evening: [0xffc987, .32, .8] }[id];
  return (x, y) => {
    const distance = Math.abs(x - width / 2);
    const glow = Math.exp(-((distance / (14 + y * spread)) ** 2) - y / 130);
    const strength = y > 108 ? intensity * .7 : intensity * .68 + glow * .78 + noise() / 100;
    return rgb(hex).map(c => c * strength);
  };
}

// A common abstract print corner makes differences in mount and mat easy to compare.
function mount(id, mat) {
  const edge = mat ? 8 : { black: 9, white: 9, metal: 10, oak: 15, 'dark-wood': 15, none: 0 }[id];
  const frame = mat ? 0x22221e : { black: 0x201e1c, white: 0xf3f0e9, metal: 0x9b9d9c, oak: 0xb78352, 'dark-wood': 0x533828 }[id];
  return (x, y) => {
    const d = Math.min(x - 35, y - 22);
    if (d < 0) return tone(0xd0cec5, -36 * Math.exp(d / 5) + noise() * 4);
    if (d < edge) return tone(frame, d === 0 ? 30 : d === edge - 1 ? -24 :
      id === 'metal' ? 55 * Math.cos(d * .6) : edge > 10 ? noise() * 15 + Math.sin(d * 6.8) * 7 : -d);
    if (mat && id !== 'none' && d < 35)
      return tone({ black: 0x292a28, white: 0xf7f6f1, 'warm-white': 0xeaddc7 }[id], -32 * Math.exp((edge - d) / 4));
    return tone(y > 70 + 12 * Math.sin(x / 53) ? 0x2a3d3d : (x - 130) ** 2 + (y - 91) ** 2 < 1600 ? 0xae5941 : 0x9ea798, noise() * 10);
  };
}
function draw(options, render) {
  for (const [id, tile] of options) {
    const pixel = render(id);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const offset = ((Math.floor(tile / cols) * height + y) * cols * width + tile % cols * width + x) * 3;
      const color = pixel(x, y);
      for (let i = 0; i < 3; i++) atlas[offset + i] = Math.max(0, Math.min(255, Math.round(color[i])));
    }
  }
}
draw([...WALL_OPTIONS, ...FLOOR_OPTIONS], surface);
draw(CEILING_OPTIONS, ceiling);
draw(LIGHTING_OPTIONS, lighting);
draw(ARTWORK_FRAME_OPTIONS, id => mount(id, false));
draw(ARTWORK_MAT_OPTIONS, id => mount(id, true));
const header = Buffer.from('P6\n' + cols * width + ' ' + cols * height + '\n255\n');
mkdirSync('artifacts/studio', {recursive:true});
writeFileSync('artifacts/studio/finishes.ppm',Buffer.concat([header, atlas]));
execFileSync('cwebp', ['-quiet', '-q', '79', '-m', '6', 'artifacts/studio/finishes.ppm', '-o', 'public/assets/materials/studio-finishes-v1.webp']);
