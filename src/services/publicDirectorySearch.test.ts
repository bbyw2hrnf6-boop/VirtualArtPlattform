import { describe, expect, it } from "vitest";
import type { GalleryRecord } from "./galleryRepository";
import type { PublicCreatorDirectoryEntry } from "./creatorProfile";
import { searchPublicDirectory } from "./publicDirectorySearch";

const spaces = [
  { id: "s1", title: "Material Futures", artist: "Studio North" },
  { id: "s2", title: "Über Räume", artist: "Lina" },
] as GalleryRecord[];
const creators: PublicCreatorDirectoryEntry[] = [
  { handle: "studio-north", displayName: "Studio North", bio: "Material studies", imagePresent: false },
  { handle: "lina", displayName: "Lina", bio: "Spatial artist", imagePresent: true },
];

describe("public Space and Creator search", () => {
  it("matches Space titles and Creator identities", () => {
    expect(searchPublicDirectory(spaces, creators, "material").spaces.map(({ id }) => id)).toEqual(["s1"]);
    expect(searchPublicDirectory(spaces, creators, "studio-north").creators.map(({ handle }) => handle)).toEqual(["studio-north"]);
  });

  it("matches visible works and materials without revealing hidden works", () => {
    const collection = [{ ...spaces[0], artworks: [
      { title: "Lichtfall", medium: "Textile" },
      { title: "Secret piece", medium: "Marble", hidden: true },
    ] }] as GalleryRecord[];
    for (const q of ["lichtfall", "textile"])
      expect(searchPublicDirectory(collection, creators, q).spaces).toEqual(collection);
    for (const q of ["secret", "marble"])
      expect(searchPublicDirectory(collection, creators, q).spaces).toEqual([]);
  });

  it("finds a typed @handle by prefix or full name without matching other profiles' mentions", () => {
    const profiles = [...creators, { ...creators[1], handle: "other", bio: "With @studio-north" }];
    for (const query of ["@stu", "  @STUDIO-NORTH  "]) {
      expect(searchPublicDirectory(spaces, profiles, query).creators).toEqual([creators[0]]);
    }
    expect(searchPublicDirectory(spaces, profiles, "@").creators).toEqual([]);
    expect(searchPublicDirectory(spaces, profiles, "@north").creators).toEqual([]);
    expect(searchPublicDirectory(spaces, profiles, "spatial").creators).toEqual([creators[1]]);
  });

  it("is case and accent insensitive and keeps Creator results hidden before search", () => {
    expect(searchPublicDirectory(spaces, creators, "uber").spaces.map(({ id }) => id)).toEqual(["s2"]);
    expect(searchPublicDirectory(spaces, creators, "").creators).toEqual([]);
  });
});
