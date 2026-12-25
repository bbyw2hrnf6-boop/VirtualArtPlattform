export type TemplateId = "white-cube" | "nocturne" | "pavilion";
export type WallId =
  | "north"
  | "south"
  | "west"
  | "east"
  | "divider-front"
  | "divider-back"
  | "north-cross-west"
  | "north-room-west"
  | "north-cross-east"
  | "north-room-east"
  | "south-cross-west"
  | "south-room-west"
  | "south-cross-east"
  | "south-room-east";

export const FORUM_INTERIOR_WALLS = [
  "north-cross-west",
  "north-room-west",
  "north-cross-east",
  "north-room-east",
  "south-cross-west",
  "south-room-west",
  "south-cross-east",
  "south-room-east",
] as const satisfies readonly WallId[];

export const isShortGalleryWall = (wall: WallId) =>
  wall.startsWith("divider") || FORUM_INTERIOR_WALLS.includes(wall as (typeof FORUM_INTERIOR_WALLS)[number]);
export type WallFinish =
  | "chalk"
  | "warm"
  | "travertine"
  | "linen"
  | "charcoal"
  | "microcement"
  | "limestone"
  | "oak-slats"
  | "light-concrete"
  | "black-slats"
  | "marble-wall"
  | "dark-stone"
  | "sage"
  | "ink-blue"
  | "dusty-rose"
  | "sand";
export type FloorFinish =
  | "concrete"
  | "oak"
  | "terrazzo"
  | "marble"
  | "black-marble"
  | "walnut"
  | "dark-oak"
  | "microcement"
  | "slate"
  | "dark-concrete"
  | "travertine-floor"
  | "cork"
  | "terracotta"
  | "basalt-terrazzo"
  | "parquet";
export type CeilingFinish = "gallery" | "warm" | "dark" | "skylight" | "vaulted";
export type LightingPreset = "daylight" | "museum" | "evening";
export type PlantPotFinish = "light" | "black";
export type DecorId =
  | "olive"
  | "monstera"
  | "arc-lamp"
  | "pedestal"
  | "gallery-bench"
  | "stone-sculpture"
  | "floor-vase"
  | "ficus"
  | "snake-plant"
  | "leather-bench"
  | "wood-stool"
  | "rope-barrier"
  | "lounge-chair"
  | "stone-table"
  | "light-column";
export type ArtworkFrame =
  | "black"
  | "white"
  | "oak"
  | "dark-wood"
  | "metal"
  | "none";
export type ArtworkMat = "white" | "warm-white" | "black" | "none";

export interface DecorPlacement {
  id: string;
  type: DecorId;
  x: number;
  z: number;
  rotation: number;
  scale: number;
  potColor?: PlantPotFinish;
}

export interface Artwork {
  id: string;
  assetId?: string;
  storagePath?: string;
  title: string;
  year?: string;
  medium?: string;
  dimensions?: string;
  description?: string;
  src: string;
  aspect: number;
  wall: WallId;
  x: number;
  y: number;
  scale: number;
  frame?: ArtworkFrame;
  mat?: ArtworkMat;
  locked?: boolean;
  hidden?: boolean;
}

export interface GalleryDraft {
  /** Reviewed geometry only. Studio finishes and new artwork stay independently editable. */
  scan?: import('../../services/roomPlans').RoomPlan;
  /** Private device draft only. Visitor plans include only the visible furniture in scan. */
  hiddenScanFurniture?: Extract<import('../../services/roomPlans').RoomPlan, {version: 2}>['furnishings'];
  title: string;
  artist: string;
  templateId: TemplateId;
  wall: WallFinish;
  floor: FloorFinish;
  ceiling?: CeilingFinish;
  lighting: LightingPreset;
  decor: DecorPlacement[];
  artworks: Artwork[];
}

export const EMPTY_DRAFT: GalleryDraft = {
  title: "Untitled exhibition",
  artist: "Your name",
  templateId: "white-cube",
  wall: "chalk",
  floor: "concrete",
  ceiling: "gallery",
  lighting: "daylight",
  decor: [],
  artworks: [],
};
