import type { TrustedGalleryArtwork as Artwork, TrustedGalleryDraft } from "./galleryManifest.js";
import { footprint, type Plan } from "./roomPlans.js";

// Match Studio's scanGeometry, artworkPresentation and placementValidation.
// Functions ships independently and cannot import the client or its renderer.
type Decor = TrustedGalleryDraft["decor"][number];
const WALLS = ["north", "east", "south", "west"] as const;
const FOOTPRINTS: Record<Decor["type"], [number, number]> = {
  olive: [1.25, 1.25], monstera: [1.55, 1.55], "arc-lamp": [2.05, 0.9],
  pedestal: [1.05, 1.05], "gallery-bench": [2.65, 0.9], "stone-sculpture": [1.2, 1.2],
  "floor-vase": [0.85, 0.85], ficus: [1.45, 1.45], "snake-plant": [0.78, 0.78],
  "leather-bench": [2.45, 0.92], "wood-stool": [0.72, 0.72], "rope-barrier": [2.25, 0.58],
  "lounge-chair": [1.12, 1.12], "stone-table": [1.4, 0.9], "light-column": [0.64, 0.64],
};

type Point = { x: number; z: number };
type Box = Point & { halfWidth: number; halfDepth: number; rotation: number };
type WallArea = { wall: Artwork["wall"]; x: number; y: number; width: number; height: number };

function frameArea(item: Artwork): WallArea {
  const height = 1.5 * item.scale;
  const width = height * item.aspect;
  const edge = Math.min(width, height);
  const mat = !item.mat || item.mat === "none" ? 0 : Math.min(0.18, Math.max(0.065, edge * 0.085));
  const frame = item.frame === "none" ? 0.008 :
    item.frame === "oak" || item.frame === "dark-wood"
      ? Math.min(0.085, Math.max(0.05, edge * 0.038))
      : Math.min(0.065, Math.max(0.038, edge * 0.03));
  const border = 2 * (frame + mat);
  return { wall: item.wall, x: item.x, y: item.y, width: width + border, height: height + border };
}

function overlaps(a: WallArea, b: WallArea, gapX: number, gapY: number) {
  return a.wall === b.wall && Math.abs(a.x - b.x) < (a.width + b.width) / 2 + gapX &&
    Math.abs(a.y - b.y) < (a.height + b.height) / 2 + gapY;
}

function obstructions(plan: Plan) {
  const floor: Box[] = [];
  const walls: WallArea[] = [...plan.openings, ...plan.art].map(item => ({
    ...item, wall: WALLS[item.wall],
    x: (item.wall < 2 ? 1 : -1) * (item.x - (item.wall % 2 ? plan.depth : plan.width) / 2),
  }));
  const furniture = plan.version === 2 ? plan.furnishings : [];
  const doors = plan.openings.filter(o => o.kind === "door").map(o => ({ ...o, depth: 0.4 }));
  for (const item of [...furniture, ...doors]) {
    const { wall, width, height, depth } = item;
    const [left, top, right, bottom] = footprint(plan, wall, item.x, width, depth);
    const x = (left + right - plan.width) / 2, z = (top + bottom - plan.depth) / 2;
    floor.push({ x, z, halfWidth: (wall % 2 ? depth : width) / 2,
      halfDepth: (wall % 2 ? width : depth) / 2, rotation: 0 });
    if (item.kind === "door") continue;
    // A cabinet at a corner also blocks a section of the adjacent wall.
    const gaps = [top, plan.width - right, plan.depth - bottom, left];
    WALLS.forEach((face, i) => {
      if (gaps[i] <= 0.1 + 1e-6) walls.push({ wall: face, x: i % 2 ? z : x, y: height / 2,
        width: i % 2 ? bottom - top : right - left, height });
    });
  }
  return { walls, floor };
}

function decorBox(item: Decor, sign: number, gap = 0): Box {
  const [width, depth] = FOOTPRINTS[item.type];
  const rotation = sign * item.rotation;
  const shift = item.type === "arc-lamp" ? 0.5 * item.scale : 0;
  return { x: item.x + shift * Math.cos(rotation), z: item.z + shift * Math.sin(rotation),
    halfWidth: width * item.scale / 2 + gap, halfDepth: depth * item.scale / 2 + gap, rotation };
}

function axes(box: Box) {
  const c = Math.cos(box.rotation), s = Math.sin(box.rotation);
  return [{ x: c, z: s }, { x: -s, z: c }];
}

function radius(box: Box, axis: Point) {
  const [right, forward] = axes(box);
  return box.halfWidth * Math.abs(right.x * axis.x + right.z * axis.z) +
    box.halfDepth * Math.abs(forward.x * axis.x + forward.z * axis.z);
}

function intersects(a: Box, b: Box) {
  return [...axes(a), ...axes(b)].every(axis =>
    Math.abs((b.x - a.x) * axis.x + (b.z - a.z) * axis.z) < radius(a, axis) + radius(b, axis));
}

/** The normal template manifests retain their original publication checks. */
export function scanPlacementIssue(plan: Plan, artworks: Artwork[], decor: Decor[]): string | undefined {
  const { walls, floor } = obstructions(plan);
  const areas = artworks.map(frameArea);
  for (const [i, a] of areas.entries()) {
    const span = a.wall === "north" || a.wall === "south" ? plan.width : plan.depth;
    if (artworks[i].scale < 0.45 || artworks[i].scale > 1.65 ||
        a.width + 0.44 > span || a.height + 0.44 > plan.height ||
        Math.abs(a.x) + a.width / 2 > span / 2 - 0.22 ||
        a.y - a.height / 2 < 0.22 || a.y + a.height / 2 > plan.height - 0.22 ||
        walls.some(other => overlaps(a, other, 0.12, 0.12)) ||
        areas.some((other, j) => j < i && overlaps(a, other, 0.3, 0.22)))
      return `artworks[${i}]`;
  }
  // Check stored and rendered rotation conventions. Each neighbour gets its
  // own clearance in its local axes as the pair is visited in both orders.
  for (const sign of [1, -1]) {
    const boxes = decor.map(item => decorBox(item, sign));
    for (const [i, box] of boxes.entries()) {
      const guarded = decorBox(decor[i], sign, 0.18);
      if (decor[i].scale < 0.5 || decor[i].scale > 1.8 ||
          Math.abs(box.x) + radius(box, { x: 1, z: 0 }) > plan.width / 2 - 0.2 ||
          Math.abs(box.z) + radius(box, { x: 0, z: 1 }) > plan.depth / 2 - 0.2 ||
          floor.some(other => intersects(guarded, other)) ||
          boxes.some((other, j) => j !== i && intersects(guarded, other)))
        return `decor[${i}]`;
    }
  }
}
