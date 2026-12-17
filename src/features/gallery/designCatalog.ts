import type { CeilingFinish, DecorPlacement, DecorId, FloorFinish, LightingPreset, WallFinish } from "./types";

// Stable tile numbers in studio-finishes-v1.webp, independent of display order.
// Regenerate with node scripts/studio-swatches.mjs after changing the samples.
export type FinishOption<T extends string = string> = [id: T, tile: number, label: string];

export const WALL_OPTIONS: FinishOption<WallFinish>[] = [
  ["chalk", 0, "plaster"],
  ["warm", 1, "clay limewash"],
  ["light-concrete", 2, "light concrete"],
  ["charcoal", 3, "dark concrete"],
  ["microcement", 4, "greige microcement"],
  ["limestone", 5, "gold sandstone"],
  ["oak-slats", 6, "light oak slats"],
  ["black-slats", 7, "black oak slats"],
  ["marble-wall", 8, "white marble"],
  ["dark-stone", 9, "green stone"],
  ["travertine", 10, "roman travertine"],
  ["linen", 11, "woven linen"],
  ["sage", 12, "sage plaster"],
  ["ink-blue", 13, "ink blue paint"],
  ["dusty-rose", 14, "rose limewash"],
  ["sand", 15, "sand plaster"],
];

export const FLOOR_OPTIONS: FinishOption<FloorFinish>[] = [
  ["concrete", 16, "mineral concrete"],
  ["dark-concrete", 17, "dark polished concrete"],
  ["microcement", 18, "warm microcement"],
  ["slate", 19, "black slate"],
  ["travertine-floor", 20, "beige travertine"],
  ["marble", 21, "white marble"],
  ["black-marble", 22, "black marble"],
  ["walnut", 23, "walnut"],
  ["oak", 24, "natural oak"],
  ["terrazzo", 25, "light terrazzo"],
  ["dark-oak", 26, "smoked oak"],
  ["cork", 27, "natural cork"],
  ["terracotta", 28, "terracotta tile"],
  ["basalt-terrazzo", 29, "basalt terrazzo"],
  ["parquet", 30, "basketweave oak"],
];

export const CEILING_OPTIONS: FinishOption<CeilingFinish>[] = [
  ["gallery", 31, "modern"],
  ["warm", 32, "luxury coffers"],
  ["dark", 33, "LED light strips"],
  ["skylight", 34, "luminous skylight"],
  ["vaulted", 35, "barrel vault"],
];

export const LIGHTING_OPTIONS: FinishOption<LightingPreset>[] = [
  ["daylight", 36, "daylight"],
  ["museum", 37, "museum"],
  ["evening", 38, "evening"],
];

export const DECOR_CATALOG: Array<{ id: DecorId; name: string; size: string }> = [
  { id: "olive", name: "Olive tree", size: "1.8 m high · 1.25 m footprint" },
  {
    id: "snake-plant",
    name: "Snake plant",
    size: "1.0 m high · 0.78 m footprint",
  },
  { id: "arc-lamp", name: "Arc lamp", size: "2.75 m high · 2.05 × 0.9 m" },
  { id: "pedestal", name: "Pedestal", size: "1.27 m high · 1.05 m square" },
  { id: "leather-bench", name: "Leather bench", size: "2.45 × 0.92 m footprint" },
  {
    id: "stone-sculpture",
    name: "Stone study",
    size: "1.7 m high · 1.2 m footprint",
  },
  { id: "monstera", name: "Monstera", size: "Broad leaves · 1.55 m footprint" },
  { id: "floor-vase", name: "Branch vase", size: "Ceramic · 0.85 m footprint" },
  { id: "wood-stool", name: "Walnut stool", size: "Three legs · 0.72 m footprint" },
  { id: "rope-barrier", name: "Rope barrier", size: "Brass · 2.25 × 0.58 m" },
  { id: "lounge-chair", name: "Lounge chair", size: "Bouclé · 1.12 m square" },
  { id: "stone-table", name: "Stone table", size: "Low table · 1.40 × 0.90 m" },
  { id: "light-column", name: "Light column", size: "Opal glass · 0.64 m footprint" },
];

// Older saved variants remain readable, but are not offered as extra copies.
export function catalogObject(decor: DecorPlacement[], type: DecorId) {
  return decor.find(item => item.type === type ||
    (item.type === "ficus" && type === "monstera") ||
    (item.type === "gallery-bench" && type === "leather-bench"));
}
