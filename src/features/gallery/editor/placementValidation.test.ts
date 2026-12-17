import { describe, expect, it } from "vitest";
import { Box3 } from "three";
import { parseGalleryDocument, prepareGalleryDraftForPublication, validateGalleryDraft } from "../../../services/galleryValidation";
import { createDesignObject } from "../scene/designObjects";
import { reviewGalleryForPublish } from "./publishReview";
import type {
  Artwork,
  DecorId,
  DecorPlacement,
  GalleryDraft,
  TemplateId,
} from "../types";
import {
  DEFAULT_ARTWORK_EYE_LINE_METRES,
  DECOR_FOOTPRINTS,
  PLACEMENT_GRID_STEP_METRES,
  findAvailableArtworkPlacement,
  findAvailableDecorPlacement,
  galleryWalls,
  artworkHorizontalBounds,
  distributeArtworksOnWall,
  repairDraftPlacements,
  updateArtworkPlacement,
  updateDecorPlacement,
  validateArtworkPlacement,
  validateDecorPlacement,
  validateDraftPlacements,
} from "./placementValidation";

function draft(
  templateId: TemplateId = "white-cube",
  artworks: Artwork[] = [],
  decor: DecorPlacement[] = [],
): GalleryDraft {
  return {
    title: "A real exhibition",
    artist: "A real artist",
    templateId,
    wall:
      templateId === "nocturne"
        ? "charcoal"
        : templateId === "pavilion"
          ? "travertine"
          : "chalk",
    floor:
      templateId === "nocturne"
        ? "dark-oak"
        : templateId === "pavilion"
          ? "marble"
          : "concrete",
    ceiling: templateId === "nocturne" ? "dark" : "gallery",
    lighting: templateId === "nocturne" ? "evening" : "daylight",
    artworks,
    decor,
  };
}

function artwork(id: string, overrides: Partial<Artwork> = {}): Artwork {
  return {
    id,
    title: `Artwork ${id}`,
    year: "2026",
    description: "A visitor-facing note.",
    src: `data:image/png;base64,${id}`,
    aspect: 1,
    wall: "south",
    x: 0,
    y: DEFAULT_ARTWORK_EYE_LINE_METRES,
    scale: 1,
    ...overrides,
  };
}

function object(
  id: string,
  overrides: Partial<DecorPlacement> = {},
): DecorPlacement {
  return {
    id,
    type: "pedestal",
    x: 0,
    z: 0,
    rotation: 0,
    scale: 1,
    ...overrides,
  };
}

describe("artwork placement", () => {
  it("reserves wall space for frames and mats", () => {
    const bare = artwork("bare", { frame: "none", mat: "none" });
    const mounted = artwork("mounted", {
      frame: "dark-wood",
      mat: "white",
    });
    const bareBounds = artworkHorizontalBounds(draft("white-cube", [bare]), bare);
    const mountedBounds = artworkHorizontalBounds(
      draft("white-cube", [mounted]),
      mounted,
    );
    expect(mountedBounds.min).toBeGreaterThan(bareBounds.min);
    expect(mountedBounds.max).toBeLessThan(bareBounds.max);
  });

  it("exposes divider walls only for the pavilion", () => {
    expect(galleryWalls("white-cube")).toEqual([
      "north",
      "south",
      "west",
      "east",
    ]);
    expect(galleryWalls("pavilion")).toContain("divider-front");
    expect(galleryWalls("pavilion")).toContain("divider-back");
    expect(galleryWalls("pavilion")).toContain("north-cross-west");
    expect(galleryWalls("pavilion")).toContain("south-room-east");
    expect(new Set(galleryWalls("pavilion")).size).toBe(14);
  });

  it("validates artwork on a Grand Forum interior wall", () => {
    const item = artwork("interior", {
      wall: "north-cross-west",
      x: 0,
      y: DEFAULT_ARTWORK_EYE_LINE_METRES,
      scale: .8,
    });
    expect(validateArtworkPlacement(draft("pavilion", [item]), item)).toBeNull();
    expect(
      validateArtworkPlacement(
        draft("pavilion"),
        artwork("outside", { wall: "north-cross-west", x: 5.2 }),
      )?.code,
    ).toBe("out-of-bounds");
  });

  it("rejects invalid numbers, unavailable walls, and unsafe scales", () => {
    expect(
      validateArtworkPlacement(draft(), artwork("nan", { x: Number.NaN }))
        ?.code,
    ).toBe("invalid-number");
    expect(
      validateArtworkPlacement(draft(), artwork("aspect", { aspect: 0 }))?.code,
    ).toBe("invalid-number");
    expect(
      validateArtworkPlacement(
        draft(),
        artwork("wall", { wall: "divider-front" }),
      )?.code,
    ).toBe("invalid-wall");
    expect(
      validateArtworkPlacement(draft(), artwork("small", { scale: 0.44 }))
        ?.code,
    ).toBe("scale");
    expect(
      validateArtworkPlacement(draft(), artwork("large", { scale: 1.66 }))
        ?.code,
    ).toBe("scale");
  });

  it("validates the complete rectangle against all wall edges", () => {
    expect(
      validateArtworkPlacement(draft(), artwork("left", { x: -7.1 }))?.code,
    ).toBe("out-of-bounds");
    expect(
      validateArtworkPlacement(draft(), artwork("right", { x: 7.1 }))?.code,
    ).toBe("out-of-bounds");
    expect(
      validateArtworkPlacement(draft(), artwork("floor", { y: 0.8 }))?.code,
    ).toBe("out-of-bounds");
    expect(
      validateArtworkPlacement(draft(), artwork("ceiling", { y: 4.5 }))?.code,
    ).toBe("out-of-bounds");
    expect(validateArtworkPlacement(draft(), artwork("valid"))).toBeNull();
  });

  it("keeps artwork clear of authored wall architecture", () => {
    const issue = validateArtworkPlacement(
      draft(),
      artwork("reveal", { wall: "north", x: 16 * 0.31 }),
    );
    expect(issue).toMatchObject({
      code: "opening",
      target: "artwork",
      targetId: "reveal",
    });
  });

  it("detects overlap on the same wall but permits the same coordinates on another wall", () => {
    const existing = artwork("first");
    const overlapping = artwork("second", { x: 1.7 });
    const issue = validateArtworkPlacement(
      draft("white-cube", [existing, overlapping]),
      overlapping,
    );
    expect(issue).toMatchObject({ code: "overlap", relatedId: "first" });

    const otherWall = artwork("other-wall", { wall: "north" });
    expect(
      validateArtworkPlacement(
        draft("white-cube", [existing, otherWall]),
        otherWall,
      ),
    ).toBeNull();
  });

  it("keeps rejected transforms transactional and snaps accepted placement to the 3 cm grid", () => {
    const original = draft("white-cube", [
      artwork("first"),
      artwork("second", { x: 3 }),
    ]);
    const rejected = updateArtworkPlacement(original, "second", { x: 0 });
    expect(rejected.ok).toBe(false);
    expect(rejected.draft).toBe(original);
    expect(original.artworks[1].x).toBe(3);

    const accepted = updateArtworkPlacement(original, "second", {
      x: 2.137,
      y: 1.731,
    });
    expect(accepted.ok).toBe(true);
    expect(accepted.draft).not.toBe(original);
    expect(accepted.draft.artworks[1]).toMatchObject({ x: 2.13, y: 1.72 });
    expect(original.artworks[1].x).toBe(3);
  });

  it("exposes safe alignment bounds and keeps locked artwork stationary", () => {
    const item = artwork("locked", { locked: true });
    const current = draft("white-cube", [item]);
    const bounds = artworkHorizontalBounds(current, item);
    expect(bounds.min).toBeLessThan(0);
    expect(bounds.max).toBeGreaterThan(0);
    const result = updateArtworkPlacement(current, item.id, { x: bounds.min });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issue.code).toBe("locked");
    expect(result.draft).toBe(current);
  });

  it("finds a snapped free slot instead of returning an overlapping preference", () => {
    const moving = artwork("moving");
    const existing = artwork("existing");
    const current = draft("white-cube", [existing, moving]);
    const placement = findAvailableArtworkPlacement(
      current,
      moving.id,
      "south",
      0,
      DEFAULT_ARTWORK_EYE_LINE_METRES,
    );
    expect(placement).not.toBeNull();
    expect(placement?.x).not.toBe(0);
    expect((placement?.x ?? 0) / PLACEMENT_GRID_STEP_METRES).toBeCloseTo(
      Math.round((placement?.x ?? 0) / PLACEMENT_GRID_STEP_METRES),
      8,
    );
    expect(
      ((placement?.y ?? 0) - DEFAULT_ARTWORK_EYE_LINE_METRES) /
        PLACEMENT_GRID_STEP_METRES,
    ).toBeCloseTo(
      Math.round(
        ((placement?.y ?? 0) - DEFAULT_ARTWORK_EYE_LINE_METRES) /
          PLACEMENT_GRID_STEP_METRES,
      ),
      8,
    );
    expect(
      validateArtworkPlacement(current, { ...moving, ...placement }),
    ).toBeNull();
  });

  it("distributes visible wall artwork transactionally and respects locks", () => {
    const current = draft("white-cube", [
      artwork("left", { x: -2.4 }),
      artwork("middle", { x: 0 }),
      artwork("right", { x: 2.4 }),
    ]);
    const result = distributeArtworksOnWall(current, "south");
    expect(result.ok).toBe(true);
    expect(validateDraftPlacements(result.draft)).toEqual([]);
    const positions = result.draft.artworks.map((item) => item.x);
    expect(positions[0]).toBeLessThan(positions[1]);
    expect(positions[1]).toBeLessThan(positions[2]);

    const locked = draft("white-cube", [
      artwork("fixed", { x: -2.4, locked: true }),
      artwork("free", { x: 2.4 }),
    ]);
    const blocked = distributeArtworksOnWall(locked, "south");
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.issue.code).toBe("locked");
    expect(blocked.draft).toBe(locked);
  });
});

describe("decor placement", () => {
  it.each([-1, 1])("checks an arc lamp shade on the rendered side of a quarter turn (%s)", (side) => {
    const lamp = object("lamp", { type: "arc-lamp", rotation: side * Math.PI / 2, z: -side * 5.1 });
    const current = draft("white-cube", [], [lamp]);
    expect(validateDecorPlacement(current, lamp)?.code).toBe("out-of-bounds");
    // App adds the candidate before looking for a slot. Presence alone
    // cannot identify a previously accepted position.
    const placed = findAvailableDecorPlacement(current, lamp);
    expect(placed).not.toBeNull();
    expect(Math.abs(placed!.z)).toBeLessThanOrEqual(5.8 - 1.525);
    const safe = draft("white-cube", [], [placed!]);
    const rejected = updateDecorPlacement(safe, lamp.id, { z: lamp.z });
    expect(rejected.ok).toBe(false);
    expect(rejected.draft).toBe(safe);
  });

  it.each([-1, 1])("accounts for diagonal furniture and the Warm Gallery wing (%s)", (side) => {
    const bench = object("bench", { type: "gallery-bench", rotation: side * Math.PI / 4 });
    const stool = object("stool", { type: "wood-stool", x: .9, z: -side * .9 });
    const pair = draft("white-cube", [], [bench, stool]);
    expect(validateDecorPlacement(pair, bench)?.relatedId).toBe("stool");
    expect(validateDecorPlacement(pair, stool)?.relatedId).toBe("bench");

    const pot = object("olive", { type: "olive", x: side * 4.76, z: -.52, scale: .5 });
    const existing = draft("nocturne", [], [pot]);
    expect(validateDecorPlacement(existing, pot)?.code).toBe("architecture");
    const color = updateDecorPlacement(existing, pot.id, { potColor: "black" });
    expect(color.ok).toBe(true);
    expect(color.draft.decor[0]).toEqual({ ...pot, potColor: "black" });
    expect(updateDecorPlacement(existing, pot.id, { scale: .55 }).ok).toBe(false);
  });

  it("checks the neighbor's oriented clearance before an edit can block publication", () => {
    const first = object("fixed", { rotation: Math.PI / 4 });
    const second = object("moving", { x: 2 });
    const current = draft("white-cube", [], [first, second]);
    const rejected = updateDecorPlacement(current, second.id, { x: 1.47 });
    expect(rejected.ok).toBe(false);
    expect(rejected.draft).toBe(current);
    expect(validateDraftPlacements(current)).toEqual([]);
  });

  it("preserves historical poses in restored, undo and visitor snapshots", () => {
    const lamp = object("lamp", { type: "arc-lamp", x: .124, rotation: Math.PI / 2, z: -5.1 });
    const stored = draft("white-cube", [artwork("image", { src: "data:image/webp;base64,YQ==" })], [lamp]);
    const restored = validateGalleryDraft(stored);
    expect(repairDraftPlacements(restored)).toEqual({ draft: restored, unresolved: [] });
    const unchanged = updateDecorPlacement(restored, lamp.id, { x: lamp.x, z: lamp.z });
    expect(unchanged.ok).toBe(true);
    expect(unchanged.draft.decor).toEqual([lamp]);
    const moved = updateDecorPlacement(restored, lamp.id, { z: 0 });
    expect(moved.ok).toBe(true);
    expect(moved.draft.decor[0].z).toBe(0);
    // Undo restores the previous immutable draft, not a fresh transform.
    expect(restored.decor).toEqual([lamp]);
    expect(reviewGalleryForPublish(restored)).toEqual([]);
    const payload = prepareGalleryDraftForPublication(restored);
    const visitor = parseGalleryDocument("old", {
      ...payload, publishedAt: "2026-01-01", expiresAt: "2026-01-06",
    });
    expect(visitor.decor).toEqual([lamp]);
  });

  it("fits all catalog meshes near the room edge at signed rotations and maximum scale", () => {
    const room = draft();
    for (const type of Object.keys(DECOR_FOOTPRINTS) as DecorId[]) {
      const mesh = createDesignObject(type);
      for (const rotation of [-Math.PI / 2, -.37, .37, Math.PI / 2]) {
        const placed = findAvailableDecorPlacement(room, object(type, {
          type, rotation, scale: 1.8, x: 7.5, z: -Math.sign(rotation) * 5.7,
        }));
        expect(placed, type).not.toBeNull();
        mesh.position.set(placed!.x, 0, placed!.z);
        mesh.rotation.y = placed!.rotation;
        mesh.scale.setScalar(placed!.scale);
        const box = new Box3().setFromObject(mesh, true);
        expect(Math.max(-box.min.x, box.max.x), type).toBeLessThanOrEqual(7.8);
        expect(Math.max(-box.min.z, box.max.z), type).toBeLessThanOrEqual(5.8);
        expect(validateDraftPlacements({ ...room, decor: [placed!] })).toEqual([]);
      }
    }
  });

  it("rejects invalid values, unsafe scales, and rotated footprints outside the room", () => {
    expect(
      validateDecorPlacement(
        draft(),
        object("nan", { rotation: Number.POSITIVE_INFINITY }),
      )?.code,
    ).toBe("invalid-number");
    expect(
      validateDecorPlacement(draft(), object("small", { scale: 0.49 }))?.code,
    ).toBe("scale");
    expect(
      validateDecorPlacement(draft(), object("large", { scale: 1.81 }))?.code,
    ).toBe("scale");
    expect(
      validateDecorPlacement(
        draft(),
        object("edge", { type: "gallery-bench", z: 5, rotation: Math.PI / 2 }),
      )?.code,
    ).toBe("out-of-bounds");
  });

  it("detects procedural architecture in different templates", () => {
    const reveal = object("reveal", {
      x: 16 * 0.31,
      z: -12 / 2 + 12 * 0.1 + 0.18,
    });
    expect(validateDecorPlacement(draft("white-cube"), reveal)?.code).toBe(
      "architecture",
    );

    const stage = object("stage", { x: 0, z: 0.65 });
    expect(validateDecorPlacement(draft("nocturne"), stage)).toMatchObject({
      code: "architecture",
      targetId: "stage",
    });
  });

  it("uses oriented footprints for object overlap", () => {
    const first = object("first", {
      type: "gallery-bench",
      rotation: Math.PI / 4,
    });
    const second = object("second", {
      type: "gallery-bench",
      rotation: -Math.PI / 4,
    });
    expect(
      validateDecorPlacement(draft("white-cube", [], [first, second]), second),
    ).toMatchObject({ code: "overlap", relatedId: "first" });

    const clear = object("clear", { type: "gallery-bench", x: 4 });
    expect(
      validateDecorPlacement(draft("white-cube", [], [first, clear]), clear),
    ).toBeNull();
  });

  it("keeps rejected transforms transactional", () => {
    const original = draft(
      "white-cube",
      [],
      [object("first"), object("second", { x: 3 })],
    );
    const rejected = updateDecorPlacement(original, "second", { x: 0 });
    expect(rejected.ok).toBe(false);
    expect(rejected.draft).toBe(original);

    const accepted = updateDecorPlacement(original, "second", {
      x: 3.137,
      z: 0.123,
      rotation: 0.37,
    });
    expect(accepted.ok).toBe(true);
    expect(accepted.draft.decor[1]).toMatchObject({
      x: 3.15,
      z: 0.12,
      rotation: 0.37,
    });

    const recolored = updateDecorPlacement(accepted.draft, "second", {
      potColor: "black",
    });
    expect(recolored.ok).toBe(true);
    expect(recolored.draft.decor[1].potColor).toBe("black");
  });

  it("finds a valid snapped slot around occupied floor space", () => {
    const existing = object("existing");
    const moving = object("moving");
    const current = draft("white-cube", [], [existing, moving]);
    const placement = findAvailableDecorPlacement(current, moving, 0, 0);
    expect(placement).not.toBeNull();
    expect(placement && (placement.x !== 0 || placement.z !== 0)).toBe(true);
    expect((placement?.x ?? 0) / PLACEMENT_GRID_STEP_METRES).toBeCloseTo(
      Math.round((placement?.x ?? 0) / PLACEMENT_GRID_STEP_METRES),
      8,
    );
    expect((placement?.z ?? 0) / PLACEMENT_GRID_STEP_METRES).toBeCloseTo(
      Math.round((placement?.z ?? 0) / PLACEMENT_GRID_STEP_METRES),
      8,
    );
    expect(
      validateDecorPlacement(current, placement as DecorPlacement),
    ).toBeNull();
  });
});

describe("draft validation and repair", () => {
  it("repairs overlapping artwork and decor into valid nearby slots", () => {
    const broken = draft(
      "white-cube",
      [artwork("art-1"), artwork("art-2")],
      [object("decor-1"), object("decor-2")],
    );
    expect(validateDraftPlacements(broken).map((issue) => issue.code)).toEqual([
      "overlap",
      "overlap",
      "overlap",
      "overlap",
    ]);

    const repaired = repairDraftPlacements(broken);
    expect(repaired.unresolved).toEqual([]);
    expect(validateDraftPlacements(repaired.draft)).toEqual([]);
    expect(repaired.draft.artworks[1]).not.toMatchObject({
      x: 0,
      y: DEFAULT_ARTWORK_EYE_LINE_METRES,
    });
    expect(repaired.draft.decor[1]).not.toMatchObject({ x: 0, z: 0 });
  });

  it("reports geometry that cannot fit any slot", () => {
    const impossible = draft("white-cube", [
      artwork("too-wide", { aspect: 20 }),
    ]);
    const repaired = repairDraftPlacements(impossible);
    expect(repaired.unresolved).toHaveLength(1);
    expect(repaired.unresolved[0]).toMatchObject({
      code: "out-of-bounds",
      targetId: "too-wide",
    });
  });
});
