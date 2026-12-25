import { wallColors, floorColors } from '../src/features/gallery/scene/roomFinishes.ts';

// Compare sRGB samples in Oklab. The palette and the renderer share one
// source of truth, so even new Studio materials participate automatically.
function perceptual(hex) {
  const [r,g,b] = [1,3,5].map(i => {
    const v = parseInt(hex.slice(i,i+2),16) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(.4122214708*r + .5363325363*g + .0514459929*b);
  const m = Math.cbrt(.2119034982*r + .6806995451*g + .1073969566*b);
  const s = Math.cbrt(.0883024619*r + .2817188376*g + .6299787005*b);
  return [
    .2104542553*l + .793617785*m - .0040720468*s,
    1.9779984951*l - 2.428592205*m + .4505937099*s,
    .0259040371*l + .7827717662*m - .808675766*s,
  ];
}

function closest(palette, target, override) {
  if (typeof override === 'string' && Object.hasOwn(palette, override)) return override;
  let best, distance = Infinity;
  for (const [id, hex] of Object.entries(palette)) {
    const score = perceptual(hex).reduce((sum, value, i) => sum + (target[i] - value) ** 2, 0);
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
  return {
    wall: closest(wallPalette, wall, overrides.wall),
    floor: closest(floorPalette, perceptual(plan.floor), overrides.floor),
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
