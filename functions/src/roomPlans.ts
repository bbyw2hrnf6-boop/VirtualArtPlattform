import { HttpsError } from "firebase-functions/v2/https";

// 30 records of 8 KiB also fit in the 600 KiB managed profile export chunk.
const ROOM_LIMIT = 30;
const ROOM_BYTES = 8 * 1024;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COLOUR = /^#[0-9a-f]{6}$/i;
const EPSILON = 1e-6;
const FLOOR_FINISHES = ["oak", "walnut", "parquet", "concrete", "marble", "terrazzo"] as const;
const WALL_FINISHES = ["chalk", "limestone", "warm", "travertine", "charcoal"] as const;
const FURNISHINGS = ["sofa", "cabinet", "table", "bed"] as const;

type Placement = { wall: number; x: number; y: number; width: number; height: number };
type Furnishing = Omit<Placement, "y" | "wall"> & {
  wall: 0 | 1 | 2 | 3;
  kind: typeof FURNISHINGS[number];
  depth: number;
  color: string;
};
export type Plan = {
  width: number;
  depth: number;
  height: number;
  walls: string[];
  floor: string;
  ceiling: string;
  openings: (Placement & { kind: "window" | "door" })[];
  art: (Placement & { color: string })[];
} & ({ version: 1 } | {
  version: 2;
  furnishings: Furnishing[];
  stucco: boolean;
  floorFinish: typeof FLOOR_FINISHES[number];
  wallFinish: typeof WALL_FINISHES[number];
});
type Room = { id: string; revision: number; updatedAt: number; title: string; plan: Plan };
type Request =
  | { action: "list" }
  | { action: "save"; id: string; revision: number; title: string; plan: Plan }
  | { action: "delete"; id: string; revision: number };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return record(value) &&
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function within(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function colour(value: unknown) {
  return typeof value === "string" && COLOUR.test(value);
}

function choice(options: readonly string[], value: unknown) {
  return typeof value === "string" && options.includes(value);
}

type Box = [number, number, number, number];
type Dimensions = Pick<Plan, "width" | "depth" | "height">;

// Clockwise wall coordinates as in room-lab/model.mjs. Openings and art
// reserve a 3 cm strip where furniture would rise above their lower edge.
export function footprint(room: Dimensions, wall: number, x: number, width: number, depth: number): Box {
  const left = x - width / 2, right = x + width / 2;
  switch (wall) {
    case 0: return [left, 0, right, depth];
    case 1: return [room.width - depth, left, room.width, right];
    case 2: return [room.width - right, room.depth - depth, room.width - left, room.depth];
    default: return [0, room.depth - right, depth, room.depth - left];
  }
}

function overlaps([l, t, r, b]: Box, [x, y, endX, endY]: Box, epsilon = 0) {
  return l < endX - epsilon && r > x + epsilon && t < endY - epsilon && b > y + epsilon;
}

function validFurnishings(items: unknown, room: Dimensions, placed: Placement[]) {
  if (!Array.isArray(items) || items.length > 12) return false;
  const boxes: Box[] = [];
  for (const item of items) {
    if (!exact(item, ["wall", "kind", "x", "width", "height", "depth", "color"]) ||
        !choice(FURNISHINGS, item.kind) || !colour(item.color)) return false;
    const { wall, x, width, height, depth } = item;
    if (!within(wall, 0, 3) || !Number.isInteger(wall)) return false;
    const span = wall % 2 ? room.depth : room.width;
    if (!within(width, 0.1, span + 2 * EPSILON) || !within(height, 0.1, room.height) ||
        !within(depth, 0.1, wall % 2 ? room.width : room.depth) ||
        !within(x, width / 2 - EPSILON, span - width / 2 + EPSILON)) return false;
    const box = footprint(room, wall, x, width, depth);
    if (boxes.some((other) => overlaps(box, other, EPSILON)) ||
        placed.some((p) => p.y - p.height / 2 < height &&
          overlaps(box, footprint(room, p.wall, p.x, p.width, 0.03)))) return false;
    boxes.push(box);
  }
  return true;
}

// Keep the original plan schema exact. Version 2 only adds approved finishes
// and solid geometry. Photos, measurement text and arbitrary fields stay out.
export function validPlan(value: unknown): value is Plan {
  if (!record(value) || (value.version !== 1 && value.version !== 2)) return false;
  const fields = ["version", "width", "depth", "height", "walls", "floor", "ceiling", "openings", "art"];
  if (value.version === 2) fields.push("furnishings", "stucco", "floorFinish", "wallFinish");
  if (!exact(value, fields) || !within(value.width, 1.5, 30) || !within(value.depth, 1.5, 30) ||
      !within(value.height, 2, 6) || !colour(value.floor) || !colour(value.ceiling) ||
      !Array.isArray(value.walls) || value.walls.length !== 4 || !value.walls.every(colour) ||
      !Array.isArray(value.openings) || value.openings.length > 12 ||
      !Array.isArray(value.art) || value.art.length > 16) return false;
  const placed: Placement[] = [];
  for (const [items, art] of [[value.openings, false], [value.art, true]] as const) {
    for (const item of items) {
      if (!exact(item, ["wall", "x", "y", "width", "height", art ? "color" : "kind"]) ||
          !(art ? colour(item.color) : item.kind === "door" || item.kind === "window")) return false;
      const { wall, x, y, width, height } = item;
      if (!within(wall, 0, 3) || !Number.isInteger(wall)) return false;
      const span = wall % 2 ? value.depth : value.width;
      if (!within(width, 0.02, span) || !within(height, 0.02, value.height) ||
          !within(x, width / 2 - EPSILON, span - width / 2 + EPSILON) ||
          !within(y, height / 2 - EPSILON, value.height - height / 2 + EPSILON) ||
          placed.some((p) => p.wall === wall && Math.abs(p.x - x) < (width + p.width) / 2 - EPSILON &&
            Math.abs(p.y - y) < (height + p.height) / 2 - EPSILON)) return false;
      placed.push({ wall, x, y, width, height });
    }
  }
  if (value.version === 1) return true;
  const { width, depth, height } = value;
  return typeof value.stucco === "boolean" && choice(FLOOR_FINISHES, value.floorFinish) &&
    choice(WALL_FINISHES, value.wallFinish) && validFurnishings(value.furnishings, { width, depth, height }, placed);
}

function validTitle(title: unknown): title is string {
  return typeof title === "string" && title.length > 0 && title.length <= 140 && [...title].length <= 70 &&
    !/[\p{Cc}\p{Cs}]/u.test(title);
}

export function parseRoomPlanRequest(data: unknown, uid: string): Request {
  const invalid = () => new HttpsError("invalid-argument", "Check the room name, revision and plan.");
  if (!record(data) || typeof data.ownerUid !== "string") throw invalid();
  if (data.ownerUid !== uid) throw new HttpsError("permission-denied", "The active account changed.");
  const base = ["action", "ownerUid"];
  if (data.action === "list" && exact(data, base)) return { action: "list" };
  const fields = [...base, "id", "revision"];
  if (!exact(data, data.action === "save" ? [...fields, "title", "plan"] : fields) ||
      typeof data.id !== "string" || !UUID_V4.test(data.id) ||
      !within(data.revision, 0, Number.MAX_SAFE_INTEGER - 1) || !Number.isInteger(data.revision)) throw invalid();
  const id = data.id.toLowerCase();
  const revision = data.revision;
  if (data.action === "delete" && revision > 0) return { action: "delete", id, revision };
  const title = typeof data.title === "string" ? data.title.trim() : "";
  if (data.action !== "save" || !validTitle(title) || !validPlan(data.plan)) throw invalid();
  return { action: "save", id, revision, title, plan: data.plan };
}

/** Trust only records written by this service. A malformed document must not
 * silently become an empty collection on the next save. */
export function readRoomPlans(document: unknown): Room[] {
  if (document === undefined) return [];
  if (!exact(document, ["rooms"]) || !Array.isArray(document.rooms) || document.rooms.length > ROOM_LIMIT ||
      !document.rooms.every((room) => exact(room, ["id", "revision", "updatedAt", "title", "plan"]) &&
        typeof room.id === "string" && UUID_V4.test(room.id) && validTitle(room.title) &&
        within(room.revision, 1, Number.MAX_SAFE_INTEGER) && Number.isInteger(room.revision) &&
        within(room.updatedAt, 0, Number.MAX_SAFE_INTEGER) && validPlan(room.plan))) {
    throw new HttpsError("data-loss", "The saved rooms could not be read.");
  }
  return document.rooms;
}

export function applyRoomPlanRequest(rooms: Room[], request: Request, now: number): Room[] {
  if (request.action === "list") return rooms;
  const current = rooms.find((room) => room.id === request.id);
  if ((current?.revision ?? 0) !== request.revision)
    throw new HttpsError("aborted", "This room changed. Refresh your saved rooms.");
  const rest = rooms.filter((room) => room.id !== request.id);
  if (request.action === "delete") return rest;
  if (rest.length >= ROOM_LIMIT)
    throw new HttpsError("resource-exhausted", "You can save up to 30 Room Lab rooms.");
  const room = {
    id: request.id, revision: request.revision + 1, title: request.title,
    updatedAt: now, plan: request.plan,
  };
  if (Buffer.byteLength(JSON.stringify(room), "utf8") > ROOM_BYTES)
    throw new HttpsError("resource-exhausted", "This room exceeds 8 KiB.");
  return [room, ...rest];
}
