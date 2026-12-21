import { describe, expect, it } from "vitest";
import {
  creatorFeedWindow,
  parseCreatorSpaceReference,
  projectCreatorPost,
  projectCreatorPostSpace,
} from "./creatorSpacePost.js";
import type { PublicCreatorProfile } from "./creatorIdentity.js";

const owner = "owner-secret";
const ref = { id: "gallery-01", revision: 3, artworkId: "blue" };
const now = Date.parse("2026-12-01T04:05:06Z");
const gallery = {
  title: "Through light",
  artist: "Mara White",
  schemaVersion: 3,
  revision: 3,
  ownerId: owner,
  lifecycleStatus: "active",
  publishedAt: { toMillis: () => now - 60_000 },
  expiresAt: new Date("2100-01-01T00:00:00Z"),
  visibility: "public",
  creatorProfileListed: true,
  exploreListed: false,
  discoverEligible: true,
  artworks: [
    { id: "blue", title: "Blue cloth", storagePath: "private-path", description: "unused" },
    { id: "yellow", title: "Hidden cloth", hidden: true, storagePath: "second-path" },
  ],
};
const profile: PublicCreatorProfile = {
  handle: "mara", displayName: "Mara", links: [], bio: "", profilePublic: true,
  imagePresent: false, coverPresent: false, bioFont: "serif", profileTone: "paper", followerCount: 0,
};

describe("Creator Space post boundary", () => {
  it("only accepts identifiers and a positive, exact revision", () => {
    expect(parseCreatorSpaceReference(ref)).toEqual(ref);
    const room = { id: "gallery-01", revision: 1 };
    expect(parseCreatorSpaceReference(room)).toEqual(room);
    for (const bad of [false, null, [], {}, "text", { ...ref, id: "room/private" }, { ...ref, revision: "3" },
      { ...ref, revision: 0 }, { ...ref, revision: 1.5 }, { ...ref, revision: Infinity }, { ...ref, artworkId: "" },
      { ...ref, artworkId: 7 }, { ...ref, artworkId: "a".repeat(101) }, { ...ref, ownerId: owner }, { ...ref, title: "injected" }])
      expect(parseCreatorSpaceReference(bad)).toBeNull();
  });

  it("projects an owner-checked work without private data and binds its card to the intended revision", () => {
    const work = projectCreatorPostSpace(ref, gallery, owner, "profile", now);
    expect(work).toEqual({ ...ref, title: "Through light", artworkTitle: "Blue cloth", coverUrl: "/space-cards/gallery-01?v=3&post=1" });
    expect(projectCreatorPostSpace({ id: ref.id, revision: 3 }, gallery, owner, "hub", now)).toEqual({
      id: ref.id, revision: 3, title: "Through light", coverUrl: "/space-cards/gallery-01?v=3&post=1",
    });
    expect(projectCreatorPostSpace({ ...ref, artworkId: "yellow" }, gallery, owner, "hub", now)).toBeNull();
    expect(projectCreatorPostSpace({ ...ref, artworkId: "missing" }, gallery, owner, "hub", now)).toBeNull();
  });

  it("enforces public listing approval independently of an authenticated direct share", () => {
    for (const patch of [{ discoverEligible: false }, { discoverEligible: undefined }, { creatorProfileListed: false }]) {
      const room = { ...gallery, ...patch };
      expect(projectCreatorPostSpace(ref, room, owner, "hub", now)).toBeTruthy();
      expect(projectCreatorPostSpace(ref, room, owner, "profile", now)).toBeNull();
    }
  });

  it("fails closed after a revision, visibility, owner or lifecycle change", () => {
    for (const patch of [
      { revision: 4 }, { revision: 2 }, { visibility: "unlisted" }, { visibility: "private" }, { visibility: null },
      { guestPublication: true }, { ownerId: "someone-else" }, { lifecycleStatus: "archived" }, { lifecycleStatus: "trashed" },
      { lifecycleStatus: "purging" }, { expiresAt: new Date(now) }, { publishedAt: null },
      { publishedAt: new Date(now + 1_000) }, { moderationStatus: "removed" },
      { artworks: [] }, { artworks: [{ id: "blue", storagePath: "x", moderationStatus: "removed" }] },
      { artworks: [{ id: "blue", storagePath: "x", hidden: true }] }, { artworks: [{ id: "blue" }] },
    ]) {
      expect(projectCreatorPostSpace(ref, { ...gallery, ...patch }, owner, "hub", now)).toBeNull();
      expect(projectCreatorPostSpace(ref, { ...gallery, ...patch }, owner, "profile", now)).toBeNull();
    }
  });

  it("keeps ordinary notes compatible and hides inaccessible attachment text on every read", () => {
    const note = { createdAt: new Date(now), body: "  Feedback?  ", reactionCount: 4, commentCount: -1 };
    const published = new Map([[ref.id, gallery]]);
    const projected = projectCreatorPost("q1", note, profile, owner, published, "profile");
    expect(projected).toEqual({
      id: "q1", handle: "mara", displayName: "Mara", createdAt: new Date(now).toISOString(),
      body: "Feedback?", reactionCount: 4, commentCount: 0,
    });
    const question = { ...note, space: ref };
    expect(projectCreatorPost("q1", question, profile, owner, published, "hub")?.space?.artworkTitle).toBe("Blue cloth");
    expect(projectCreatorPost("q1", question, profile, owner, new Map(), "hub")).toBeNull();
    for (const patch of [{ moderationStatus: "removed" }, { space: null }, { space: { id: "oops" } }, { space: { ...ref, revision: 4 } }])
      expect(projectCreatorPost("q1", { ...question, ...patch }, profile, owner, published, "profile")).toBeNull();
  });

  it("adds only the authorized target when a discussion falls outside the first 30 rows", () => {
    const notes = Array.from({ length: 33 }, (_, i) =>
      projectCreatorPost("q" + i, { body: "one", createdAt: new Date(now + i) }, profile, owner, new Map(), "hub")!);
    expect(creatorFeedWindow(notes)).toHaveLength(30);
    expect(creatorFeedWindow(notes, { id: "q0", handle: "mara" }).at(-1)?.id).toBe("q0");
    expect(creatorFeedWindow(notes, { id: "q0", handle: "other" })).toHaveLength(30);
    expect(creatorFeedWindow(notes, { id: "q32", handle: "mara" })).toHaveLength(30);
  });
});
