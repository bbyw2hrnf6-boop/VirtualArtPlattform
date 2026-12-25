import { wallColors, floorColors } from '../src/features/gallery/scene/roomFinishes.ts';

// Compare sRGB samples in Oklab. The palette and the renderer share one
// source of truth, so even new Studio materials participate automatically.
function perceptual(hex) {
  const [r,g,b] = [1,3,5].map(i => {
    const v = parseInt(hex.slice(i,i+2),16) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(.41222*r + .53633*g + .05145*b);
  const m = Math.cbrt(.21190*r + .68070*g + .10740*b);
  const s = Math.cbrt(.08830*r + .28172*g + .62998*b);
  return [
    .21045*l + .79362*m - .00407*s,
    1.978*l - 2.42859*m + .45059*s,
    .02590*l + .78277*m - .80867*s,
  ];
}

function closest(palette, target, override) {
  if (typeof override === 'string' && Object.hasOwn(palette, override)) return override;
  let best, distance = Infinity;
  for (const [id, hex] of Object.entries(palette)) {
    // A flat swatch cannot establish vertical grooves. Break close colour
    // matches in favour of quieter finishes over pronounced patterns.
    if (id.endsWith('slats')) continue;
    const penalty = /marble|parquet|terracotta|terrazzo/.test(id) ? .00025 : 0;
    const score = perceptual(hex).reduce((sum, value, i) => sum + (target[i] - value) ** 2, penalty);
    if (score < distance) { best = id; distance = score; }
  }
  return best;
}

// Studio uses one finish across all four walls. A single bright window,
// deep shadow or feature wall should not dominate the whole room.
function match(plan, overrides, wallPalette, floorPalette) {
  const samples = plan.walls.map(perceptual);
  const wall = samples[0].map((_, i) => {
    const values = samples.map(sample => sample[i]).sort((a,b) => a-b);
    return (values[1] + values[2]) / 2;
  });
  const floor = perceptual(plan.floor);
  // Shared amber on three surfaces suggests warm indoor lighting. Use
  // the ceiling as a partial white point, with a bounded exposure lift.
  if (plan.ceiling) {
    const [l, a, b] = perceptual(plan.ceiling);
    if (Math.min(wall[2], floor[2], b) > .04) for (const sample of [wall, floor]) {
      sample[0] += Math.max(0, Math.min(.15, .87-l));
      sample[1] -= .5*a;
      sample[2] -= .4*b;
    }
  }
  return {
    wall: closest(wallPalette, wall, overrides.wall),
    floor: closest(floorPalette, floor, overrides.floor),
  };
}

export function studioFinishes(plan, overrides = {}) {
  return match(plan, overrides, wallColors, floorColors);
}

// Keep JSON and profile plans compatible with v2 and the Blender companion.
const subset = (palette, ids) => Object.fromEntries(ids.map(id => [id, palette[id]]));
const portableWalls = subset(wallColors, ['chalk','limestone','warm','travertine','charcoal']);
const portableFloors = subset(floorColors, ['oak','walnut','parquet','concrete','marble','terrazzo']);
export function portableFinishes(plan) {
  return match(plan, {}, portableWalls, portableFloors);
}
