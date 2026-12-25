import { describe, expect, it } from "vitest";
import {
  expectedGalleryUploadPaths,
  validateGalleryDistribution,
  validateTrustedGalleryManifest,
} from "./galleryManifest.js";

const context = {
  ownerId: "owner-1",
  galleryId: "space-123",
};

function validManifest(overrides: Record<string, unknown> = {}) {
  return {
    title: "Material Futures",
    artist: "Studio North",
    templateId: "white-cube",
    wall: "chalk",
    floor: "concrete",
    ceiling: "gallery",
    lighting: "daylight",
    decor: [{ id: "plant-1", type: "olive", x: 1, z: 2, rotation: 0, scale: 1 }],
    artworks: [{
      id: "work-1",
      title: "Study",
      src: "",
      storagePath: "published/owner-1/space-123/artworks/1.webp",
      aspect: 1.25,
      wall: "north",
      x: 0,
      y: 2,
      scale: 1,
      frame: "oak",
    }],
    ...overrides,
  };
}

describe("trusted gallery manifest", () => {
  it("normalizes a bounded create manifest and derives exact upload paths", () => {
    const manifest = validateTrustedGalleryManifest(validManifest(), context);
    expect(manifest).toMatchObject({ title: "Material Futures", templateId: "white-cube" });
    expect(expectedGalleryUploadPaths(manifest, context)).toEqual([
      "published/owner-1/space-123/cover.webp",
      "published/owner-1/space-123/artworks/1.webp",
    ]);
  });

  it("preserves text accepted by the shipped client validator", () => {
    const manifest = validateTrustedGalleryManifest(validManifest({
      title: "  Material Futures ",
      artist: " Studio North  ",
    }), context);
    expect(manifest.title).toBe("  Material Futures ");
    expect(manifest.artist).toBe(" Studio North  ");
  });

  it("accepts only the exact immutable revision prefix", () => {
    const revisionContext = { ...context, revisionId: "r2-abc" };
    const manifest = validManifest({
      artworks: [{
        ...validManifest().artworks[0],
        storagePath: "published/owner-1/space-123/revisions/r2-abc/artworks/1.webp",
      }],
    });
    expect(validateTrustedGalleryManifest(manifest, revisionContext).artworks[0].storagePath)
      .toContain("/revisions/r2-abc/");
    expect(() => validateTrustedGalleryManifest(manifest, { ...revisionContext, revisionId: "r2-other" }))
      .toThrow(/trusted upload slot/);
  });

  it("rejects hostile fields, embedded bytes, malformed geometry, and excess lists", () => {
    expect(() => validateTrustedGalleryManifest({ ...validManifest(), ownerId: "attacker" }, context))
      .toThrow(/unexpected field ownerId/);
    expect(() => validateTrustedGalleryManifest(validManifest({
      artworks: [{ ...validManifest().artworks[0], src: "data:image/png;base64,AAAA" }],
    }), context)).toThrow(/embedded image data is forbidden/);
    expect(() => validateTrustedGalleryManifest(validManifest({
      artworks: [{ ...validManifest().artworks[0], x: 100 }],
    }), context)).toThrow(/finite number/);
    expect(() => validateTrustedGalleryManifest(validManifest({
      artworks: Array.from({ length: 9 }, (_, index) => ({
        ...validManifest().artworks[0],
        id: `work-${index}`,
        storagePath: `published/owner-1/space-123/artworks/${index + 1}.webp`,
      })),
    }), context)).toThrow(/at most 8/);
    expect(() => expectedGalleryUploadPaths(validManifest() as never, {
      ownerId: null as never,
      galleryId: "space-123",
    })).toThrow(/portable identifier/);
  });

  it("strips legacy asset IDs and requires explicit bounded distribution", () => {
    const manifest = validateTrustedGalleryManifest(validManifest({
      artworks: [{ ...validManifest().artworks[0], assetId: "legacy-asset" }],
    }), context);
    expect(manifest.artworks[0]).not.toHaveProperty("assetId");
    expect(validateGalleryDistribution({ exploreListed: true, creatorProfileListed: false }))
      .toEqual({ exploreListed: true, creatorProfileListed: false });
    expect(() => validateGalleryDistribution({ exploreListed: true }))
      .toThrow(/explicit boolean/);
  });
});


it("accepts the expanded Studio material and furnishing contract without changing schema v3", () => {
  for (const change of [
    ...["sage", "ink-blue", "dusty-rose", "sand"].map(wall => ({ wall })),
    ...["cork", "terracotta", "basalt-terrazzo", "parquet"].map(floor => ({ floor })),
    ...["lounge-chair", "stone-table", "light-column"].map(type => ({ decor: [{ id: "furnishing", type, x: 3, z: 2, rotation: 0, scale: 1 }] })),
  ]) {
    expect(validateTrustedGalleryManifest(validManifest(change), context)).toMatchObject(change);
  }
});

describe("publication of a Studio scan", () => {
  const v1 = {
    version: 1, width: 6, depth: 4.8, height: 3,
    walls: Array(4).fill("#f0eaca"), floor: "#ac8061", ceiling: "#eeeeee",
    openings: [], art: [],
  };
  const cabinet = { wall: 0, x: 1, width: 2, height: 1.9, depth: 1.5, kind: "cabinet", color: "#b87632" };
  const v2 = {
    ...v1, version: 2, stucco: true, floorFinish: "oak", wallFinish: "chalk", furnishings: [cabinet],
  };
  const work = { ...validManifest().artworks[0], y: 1.5, aspect: 1, scale: 0.8 };
  const stool = { id: "seat", type: "wood-stool", x: 0, z: 0, rotation: Math.PI / 4, scale: 1 };
  const publish = (scan: unknown, changes: Record<string, unknown> = {}) =>
    validateTrustedGalleryManifest(validManifest({ scan, artworks: [work], decor: [], ...changes }), context);

  it("preserves v1, furnished and cleared v2 plans without creating photo upload slots", () => {
    for (const scan of [v1, v2, { ...v2, furnishings: [] }]) {
      const result = publish(scan, { decor: [stool] });
      expect(result.scan).toEqual(scan);
      expect(expectedGalleryUploadPaths(result, context)).toHaveLength(2);
    }
    expect(validateTrustedGalleryManifest(validManifest(), context)).not.toHaveProperty("scan");
  });

  it("rejects foreign templates, invalid plans, profile IDs and nested capture data", () => {
    for (const templateId of ["nocturne", "pavilion"])
      expect(() => publish(v1, { templateId })).toThrow(/at scan/);
    for (const scan of [null, { ...v1, version: 3 }, { ...v1, width: 100 }, { ...v2, ownerUid: "abc" },
      { ...v2, prompt: "room description" }, { ...v2, photos: ["data:image/jpeg;base64,abc"] },
      { ...v2, furnishings: [{ ...cabinet, photograph: "blob:local" }] },
      { ...v2, furnishings: [cabinet, cabinet] }])
      expect(() => publish(scan)).toThrow(/at scan/);
  });

  it("uses the reviewed dimensions even when they exceed White Cube bounds", () => {
    const scan = { ...v1, width: 24, depth: 18, height: 6 };
    const artwork = { ...work, x: 9, y: 5.34, scale: 0.45 };
    const decor = [{ ...stool, x: -9, z: 7 }];
    expect(publish(scan, { artworks: [artwork], decor }).scan).toEqual(scan);
    expect(() => publish(v1, { artworks: [artwork] })).toThrow(/artworks\[0\].x/);
    expect(() => publish(v1, { decor })).toThrow(/decor\[0\].x/);
  });

  it("includes the frame, mat, wall axis, scale limits and neighbouring artwork", () => {
    const artwork = { ...work, x: 2.1 };
    expect(publish(v1, { artworks: [artwork] }).artworks[0].x).toBe(2.1);
    for (const changes of [{ mat: "white" }, { wall: "west" }, { y: 0.7 }, { y: 2.4 }, { scale: 0.3 }])
      expect(() => publish(v1, { artworks: [{ ...artwork, ...changes }] })).toThrow(/artworks\[0\]/);
    const second = { ...work, x: 1.5, id: "work-2", storagePath: work.storagePath.replace("1.webp", "2.webp") };
    expect(() => publish(v1, { artworks: [work, second] })).toThrow(/artworks\[1\]/);
  });

  it("protects mirrored south and west openings, colour studies and adjacent cabinet faces", () => {
    for (const [i, wall, offset] of [[2, "south", 1.8], [3, "west", 1.2]] as const) {
      const window = { kind: "window", wall: i, x: offset, y: 1.45, width: 1, height: 1 };
      const scan = { ...v1, openings: [window] };
      expect(() => publish(scan, { artworks: [{ ...work, wall, x: 1.2 }] })).toThrow(/artworks\[0\]/);
      expect(publish(scan, { artworks: [{ ...work, wall, x: -1.2 }] }).scan).toEqual(scan);
    }
    const swatch = { wall: 0, x: 3, y: 1.5, width: 0.5, height: 0.7, color: "#996633" };
    expect(() => publish({ ...v1, art: [swatch] })).toThrow(/artworks\[0\]/);
    expect(() => publish(v2, { artworks: [{ ...work, wall: "west", x: -1.2 }] })).toThrow(/artworks\[0\]/);
    const nearCorner = { ...v2, furnishings: [{ ...cabinet, x: 1.1 }] };
    expect(() => publish(nearCorner, { artworks: [{ ...work, wall: "west", x: -1.2 }] })).toThrow(/artworks\[0\]/);
    expect(() => publish(v2, { artworks: [{ ...work, x: -2 }] })).toThrow(/artworks\[0\]/);
  });

  it("keeps rotated decor clear of walls, doorways, furniture and neighbouring objects", () => {
    const door = { kind: "door", wall: 2, x: 3, y: 1, width: 1, height: 2 };
    const scan = { ...v2, openings: [door] };
    for (const changes of [
      { x: 2.4 }, { z: 1.68 }, { x: -2, z: -1.5 }, { scale: 0.4 },
      { type: "arc-lamp", rotation: Math.PI / 2, z: -1 },
    ]) expect(() => publish(scan, { decor: [{ ...stool, ...changes }] })).toThrow(/decor\[0\]/);
    expect(() => publish(v1, { decor: [stool, { ...stool, x: 0.8, id: "other" }] })).toThrow(/decor/);
    expect(publish(scan, { decor: [stool] }).decor).toEqual([stool]);
  });
});
