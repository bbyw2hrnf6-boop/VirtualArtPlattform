import { describe, expect, it } from "vitest";
import type { GalleryRecord } from "../../services/galleryRepository";
import { hubLaunch, selectedRoomFirst, spaceAttachment, spaceShareMode, visibleWorks } from "./hubSpace";

const now = Date.parse("2026-12-21T12:00:00Z");
const base = {
  id: "gallery_1", ownerId: "a", revision: 3, visibility: "public", lifecycleStatus: "active",
  expiresAt: "2026-12-22T12:00:00Z",
  artworks: [{ id: "seen", assetId: "art" }, { id: "hidden", hidden: true, src: "url" }, { id: "empty" }],
} as unknown as GalleryRecord;
const selected = { id: base.id, revision: base.revision };

describe("Studio and Hub handoff", () => {
  it("only accepts identifiers from handoff URLs", () => {
    expect(hubLaunch("https://lieuva.com/creator-hub?space=gallery_1&post=a-b#creator-spaces"))
      .toEqual({ space: base.id, post: "a-b" });
    expect(hubLaunch("https://lieuva.com/creator-hub?space=a%2Fb&post=.."))
      .toEqual({ space: undefined, post: undefined });
  });

  it("promotes a requested Space beyond the short list without mutating its order", () => {
    const rooms = Array.from({ length: 10 }, (_, n) => ({ ...base, id: String(n) }));
    expect(selectedRoomFirst(rooms, "8", false).map((s) => s.id)).toEqual(["8", "0", "1", "2"]);
    expect(selectedRoomFirst(rooms, "8", true)).toHaveLength(10);
    expect(selectedRoomFirst(rooms, "none", true)).toEqual(rooms);
    expect(rooms[0].id).toBe("0");
  });

  it("distinguishes link-only access from public posts and unavailable Spaces", () => {
    expect(spaceShareMode(base, now)).toBe("hub");
    expect(spaceShareMode({ ...base, visibility: "private" }, now)).toBe("private");
    expect(spaceShareMode({ ...base, visibility: "unlisted" }, now)).toBe("link");
    expect(spaceShareMode({ ...base, artworks: [] }, now)).toBe("link");
    expect(spaceShareMode({ ...base, revision: 0 }, now)).toBe("link");
    expect(spaceShareMode({ ...base, lifecycleStatus: "archived" }, now)).toBe("closed");
    expect(spaceShareMode({ ...base, expiresAt: "unknown" }, now)).toBe("closed");
    expect(spaceShareMode(base, Date.parse(base.expiresAt))).toBe("closed");
    expect(spaceShareMode({ ...base, id: "/" }, now)).toBe("closed");
  });

  it("checks ownership, exact revision and availability again at submission", () => {
    expect(spaceAttachment([base], "a", selected, now)?.room).toBe(base);
    expect(spaceAttachment([base], "b", selected, now)).toBeUndefined();
    expect(spaceAttachment([base], "a", { ...selected, revision: 1 }, now)).toBeUndefined();
    expect(spaceAttachment([{ ...base, visibility: "unlisted" }], "a", selected, now)).toBeUndefined();
    expect(spaceAttachment([base], "a", selected, Date.parse(base.expiresAt))).toBeUndefined();
    expect(spaceAttachment([], "a", selected, now)).toBeUndefined();
  });

  it("rejects a selected work instead of falling back to another one", () => {
    expect(visibleWorks(base).map((work) => work.id)).toEqual(["seen"]);
    const attach = (artworkId: string) => spaceAttachment([base], "a", { ...selected, artworkId }, now);
    expect(attach("seen")?.work?.id).toBe("seen");
    for (const id of ["hidden", "empty", "deleted"]) expect(attach(id)).toBeUndefined();
  });
});
