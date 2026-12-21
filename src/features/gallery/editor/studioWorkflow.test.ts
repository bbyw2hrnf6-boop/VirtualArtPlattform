import { afterEach, describe, expect, it, vi } from "vitest";
import type { GalleryEditTarget } from "../../../services/galleryAccess";
import type { GalleryRecord } from "../../../services/galleryRepository";
import { galleryDraftSignature } from "../../account/projectWorkspace";
import { createGalleryDraft } from "./draftDefaults";
import {
  duplicateArtwork, initialPublicationOptions, previousArtworkStates,
  reviewStillCurrent, saveStudioCopy, studioHubNavigation, studioProjectRoute,
} from "./studioWorkflow";

const storage = vi.hoisted(() => ({ saveGalleryDraft: vi.fn(), loadGalleryDraft: vi.fn() }));
vi.mock("../../../services/draftStorage", () => storage);
const artwork = { id: "art", title: "Test", src: "data:image/jpeg;base64,private", aspect: 1, scale: 1,
  wall: "north" as const, x: 0, y: 1.75, hidden: true, locked: true };
const draft = { ...createGalleryDraft("white-cube"), artworks: [artwork] };
const target: GalleryEditTarget = {
  id: "space", ownerId: "owner", publishedAt: "2026-01-01", expiresAt: "2027-01-01",
  visibility: "public", revision: 3, role: "owner", accessVersion: 1,
  retention: "account-preview", creatorProfileListed: false, exploreListed: true,
};
const published: GalleryRecord = {
  ...draft, ...target, updatedAt: target.publishedAt, lifecycleStatus: "active",
  creatorProfileListed: false, exploreListed: true,
};

afterEach(() => vi.resetAllMocks());

describe("Studio and Hub hand-off", () => {
  it("opens published projects with underscores and preserves demo and legacy ids", () => {
    expect(studioProjectRoute("/create/nocturne/published-Room_7-a")).toEqual({
      template: "nocturne", demoArt: false, projectId: "published-Room_7-a",
    });
    expect(studioProjectRoute("/create/pavilion/demo")?.projectId).toBe("demo-pavilion");
    expect(studioProjectRoute("/create/white-cube")?.projectId).toBe("legacy-white-cube");
    expect(studioProjectRoute("/create/nocturne/published-Room%2F7")).toBeNull();
    expect(studioProjectRoute("/create/nocturne/published-Room/7")).toBeNull();
  });

  it("only returns to a known Hub route with a valid post id", () => {
    expect(studioHubNavigation("https://lieuva.com/?hubPost=Reply-1_hash#/create/room")).toEqual({
      hub: "/creator-hub?post=Reply-1_hash#creator-feed", post: "Reply-1_hash",
    });
    for (const id of ["//elsewhere.example", "a%26x%3D1", "x".repeat(129), ""]) {
      expect(studioHubNavigation("https://lieuva.com/?hubPost=" + id).hub).toBe("/creator-hub");
    }
  });

  it("copies hidden and locked state without changing the source", () => {
    const copy = duplicateArtwork(draft, artwork, "second");
    expect(copy).toMatchObject({ hidden: true, locked: true, id: "second" });
    expect(copy?.x).not.toBe(artwork.x);
    expect(draft.artworks).toEqual([artwork]);
    expect([...draft.artworks, copy].filter(work => !work?.hidden)).toHaveLength(0);
  });

  it("does not place a duplicate for which no wall can fit the work", () => {
    expect(duplicateArtwork(draft, { ...artwork, aspect: 500 }, "huge")).toBeUndefined();
  });

  it("reads only comparison fields from the published baseline", () => {
    expect(previousArtworkStates(galleryDraftSignature(draft)).get("art")).toEqual({
      title: artwork.title, hidden: true, y: 1.75,
    });
    for (const signature of [undefined, "old", "null", '{"artworks":[{}]}']) {
      expect(previousArtworkStates(signature).size).toBe(0);
    }
  });

  it.each(["private", "unlisted"] as const)("clears both placements when %s", visibility => {
    expect(initialPublicationOptions(visibility, true, true, false)).toEqual({
      visibility, exploreListed: false, creatorProfileListed: false,
    });
  });
  it("keeps a guest profile-free, while public creators can request each placement independently", () => {
    expect(initialPublicationOptions("public", true, true, true)).toEqual({
      visibility: "public", exploreListed: true, creatorProfileListed: false,
    });
    expect(initialPublicationOptions("public", false, true, false)).toEqual({
      visibility: "public", exploreListed: false, creatorProfileListed: true,
    });
  });

  it("rejects a stale audience, listing, owner, revision or revoked room", () => {
    expect(reviewStillCurrent(target, published)).toBe(true);
    expect(reviewStillCurrent(target, null)).toBe(false);
    for (const patch of [
      { revision: 4 }, { visibility: "private" }, { ownerId: "else" },
      { exploreListed: false }, { creatorProfileListed: true }, { lifecycleStatus: "archived" },
    ] as const) {
      expect(reviewStillCurrent(target, { ...published, ...patch })).toBe(false);
    }
  });

  it("retries a confirmed local receipt independently and checks what was actually stored", async () => {
    const signature = galleryDraftSignature(draft);
    const attempt = () => saveStudioCopy("project", draft, 9, target, signature);
    storage.saveGalleryDraft.mockResolvedValue({ savedAt: "now" }).mockRejectedValueOnce(new Error("quota"));
    await expect(attempt()).rejects.toThrow("quota");
    storage.loadGalleryDraft.mockResolvedValueOnce({ revision: 8, draft });
    await expect(attempt()).rejects.toThrow("could not be verified");
    storage.loadGalleryDraft.mockResolvedValueOnce({
      revision: 9, savedAt: "now", draft: { ...draft, artworks: [{ ...artwork, src: "different" }] },
      publication: target, publishedDraftSignature: signature,
    });
    await expect(attempt()).rejects.toThrow("could not be verified");
    storage.loadGalleryDraft.mockResolvedValueOnce({
      revision: 9, savedAt: "now", draft, publication: target, publishedDraftSignature: signature,
    });
    await expect(attempt()).resolves.toBeUndefined();
    expect(storage.saveGalleryDraft).toHaveBeenLastCalledWith("project", draft, 9, target, signature);
  });
});
