import { afterEach, describe, expect, it, vi } from "vitest";
import { createGalleryDraft } from "../gallery/editor/draftDefaults";
import type { GalleryRecord } from "../../services/galleryRepository";
import type { StoredGalleryDraft } from "../../services/draftStorage";
import { galleryDraftSignature, publishedProjectState, checkWorkspace, keepPrivateCopy, prepareLinkedDraft } from "./projectWorkspace";
import * as storage from "../../services/draftStorage";

const liveRoom = (): GalleryRecord => ({
  ...createGalleryDraft("white-cube"),
  id: "space-1",
  ownerId: "owner-1",
  publishedAt: "2026-08-20T10:00:00.000Z",
  updatedAt: "2026-08-21T10:00:00.000Z",
  expiresAt: "2027-08-20T10:00:00.000Z",
  visibility: "public",
  retention: "account-preview",
  accessVersion: 1,
  revision: 4,
  lifecycleStatus: "active",
  exploreListed: true,
  creatorProfileListed: true,
});

const localProject = (room: GalleryRecord): StoredGalleryDraft => ({
  projectId: "published-space-1",
  templateId: room.templateId,
  schemaVersion: 2,
  revision: 7,
  savedAt: "2026-08-21T11:00:00.000Z",
  draft: { ...room },
  publication: {
    id: room.id,
    ownerId: room.ownerId!,
    publishedAt: room.publishedAt,
    expiresAt: room.expiresAt,
    visibility: room.visibility,
    retention: room.retention,
    accessVersion: 1,
    revision: room.revision,
    role: "owner",
  },
  publishedDraftSignature: galleryDraftSignature(room),
});

describe("published creator workspace state", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("checks the freshly loaded server revision even when My Spaces still shows the local basis", () => {
    const listing = { ...liveRoom(), revision: 3 };
    const stored = localProject(listing);
    stored.draft.title = "Local change";
    const same = { draft: listing, target: stored.publication! };
    const remote = { draft: liveRoom(), target: { ...stored.publication!, revision: 4 } };
    expect(publishedProjectState(listing, stored).state).toBe("changes");
    expect(checkWorkspace(same, stored, "owner-1")).toBe("local");
    expect(checkWorkspace(remote, stored, "owner-1")).toBe("conflict");
    expect(checkWorkspace(remote, null, "owner-1")).toBe("live");
    expect(checkWorkspace(same, { ...stored, publication: undefined }, "owner-1")).toBe("conflict");
    expect(() => checkWorkspace(remote, {
      ...stored, publication: { ...stored.publication!, accountUid: "another-account" },
    }, "owner-1")).toThrow("different account");
  });

  it("keeps the original project and hidden works when updating settings for the same revision", async () => {
    const room = liveRoom();
    const stored = localProject(room);
    stored.projectId = "white-cube-first-publication";
    stored.draft.title = "Local work";
    const target = { ...stored.publication!, visibility: "private" as const };
    const latest = { ...stored, revision: stored.revision + 1, publication: target };
    const write = vi.spyOn(storage, "saveGalleryDraft").mockResolvedValue(latest);
    vi.spyOn(storage, "loadGalleryDraft").mockResolvedValue(latest);
    expect(await prepareLinkedDraft({ target, draft: room }, stored, true)).toBe(stored.projectId);
    expect(write).toHaveBeenCalledWith(stored.projectId, stored.draft, latest.revision, target, stored.publishedDraftSignature, stored);
  });

  it("refuses an unverified recovery copy and never writes to the original project", async () => {
    const stored = localProject(liveRoom());
    const write = vi.spyOn(storage, "saveGalleryDraft").mockResolvedValue(stored);
    vi.spyOn(storage, "loadGalleryDraft").mockResolvedValue(null);
    await expect(keepPrivateCopy(stored)).rejects.toThrow("could not be verified");
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0][0]).not.toBe(stored.projectId);
    expect(write.mock.calls[0][3]).toBeUndefined();
  });

  it("distinguishes live, local changes, and a stale conflict", () => {
    const room = liveRoom();
    const stored = localProject(room);
    expect(publishedProjectState(room, stored).state).toBe("published");

    stored.draft = { ...stored.draft, title: "Local title" };
    expect(publishedProjectState(room, stored).state).toBe("changes");

    stored.publication = { ...stored.publication!, revision: 3 };
    expect(publishedProjectState(room, stored)).toMatchObject({
      state: "conflict",
      label: "Review conflict",
    });
  });

  it("does not include temporary image source URLs in the authored signature", () => {
    const draft = createGalleryDraft("white-cube");
    draft.artworks = [{
      id: "art-1",
      title: "Work",
      src: "blob:first",
      aspect: 1,
      wall: "north",
      x: 0,
      y: 1.55,
      scale: 1,
      frame: "none",
      mat: "none",
      locked: false,
      hidden: false,
    }];
    expect(galleryDraftSignature(draft)).toBe(
      galleryDraftSignature({
        ...draft,
        artworks: [{ ...draft.artworks[0], src: "https://storage.example/work.jpg" }],
      }),
    );
  });
});
