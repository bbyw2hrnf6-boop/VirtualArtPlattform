import { describe, expect, it } from "vitest";
import {
  acceptsProfilePublication,
  clearInactivePlacements,
  discussionPage,
  matchesGallerySettings,
  matchesReplyAlert,
  placementPatch,
  profileVersion,
  revisionPlacementMatches,
} from "./hubSettings.js";

describe("Hub consent and placement", () => {
  const time = { seconds: 1_779_970_100, nanoseconds: 12000 };
  const updatedAt = profileVersion(time)!;
  const profile = { profilePublic: false, imagePresent: true, coverPresent: true };
  const consent = { image: true, cover: true, updatedAt };
  it("binds publishing private images to both choices and the exact inspected revision", () => {
    expect(acceptsProfilePublication(profile, updatedAt, consent)).toBe(true);
    expect(acceptsProfilePublication(profile, updatedAt, undefined)).toBe(false);
    expect(acceptsProfilePublication(profile, updatedAt, { ...consent, image: false })).toBe(false);
    expect(acceptsProfilePublication(profile, updatedAt, { ...consent, cover: false })).toBe(false);
    const later = profileVersion({ ...time, nanoseconds: time.nanoseconds + 1000 });
    expect(later).not.toEqual(updatedAt);
    expect(acceptsProfilePublication(profile, later, consent)).toBe(false);
    expect(acceptsProfilePublication(profile, undefined, consent)).toBe(false);
    expect(acceptsProfilePublication(profile, updatedAt, [])).toBe(false);
    expect(profileVersion(undefined)).toBeUndefined();
    expect(Date.parse(updatedAt)).toBe(time.seconds * 1000);
  });

  it("supports new profiles, edits and explicit no-media confirmation", () => {
    expect(acceptsProfilePublication(undefined, undefined, undefined)).toBe(true);
    expect(acceptsProfilePublication({ ...profile, profilePublic: true }, updatedAt, undefined)).toBe(true);
    expect(acceptsProfilePublication({}, updatedAt, { image: false, cover: false, updatedAt })).toBe(true);
    expect(acceptsProfilePublication({}, updatedAt, consent)).toBe(false);
  });

  it("invalidates both stale placements in either direction", () => {
    for (const hidden of ["private", "unlisted"]) {
      const cleared = { exploreListed: false, creatorProfileListed: false };
      expect(clearInactivePlacements(hidden, "public")).toEqual(cleared);
      expect(clearInactivePlacements("public", hidden)).toEqual(cleared);
      expect(clearInactivePlacements(hidden, hidden)).toEqual(cleared);
    }
    expect(clearInactivePlacements("public", "public")).toEqual({});
  });

  it("does not clobber another settings field and preserves guest constraints", () => {
    const both = { exploreListed: false, creatorProfileListed: true };
    expect(placementPatch({}, both)).toEqual(both);
    expect(placementPatch({}, { ...both, field: "exploreListed" })).toEqual({ exploreListed: false });
    expect(placementPatch({}, { ...both, field: "creatorProfileListed" })).toEqual({ creatorProfileListed: true });
    expect(placementPatch({ guestPublication: true }, both)).toBeNull();
    expect(placementPatch({}, { ...both, field: "ownerId" })).toBeNull();
    expect(placementPatch({}, { ...both, exploreListed: "true" })).toBeNull();
  });

  it("binds a pending revision to the settings at permit issuance", () => {
    const live = { visibility: "public", exploreListed: true, creatorProfileListed: false };
    expect(revisionPlacementMatches(live, live)).toBe(true);
    expect(revisionPlacementMatches({ visibility: "public" }, live)).toBe(true);
    expect(revisionPlacementMatches({ ...live, visibility: "private" }, live)).toBe(false);
    expect(revisionPlacementMatches({ ...live, exploreListed: false }, live)).toBe(false);
    expect(revisionPlacementMatches({ ...live, creatorProfileListed: true }, live)).toBe(false);
    expect(revisionPlacementMatches(undefined, live)).toBe(false);
  });

  it("presents the 101st reply and pages backward without duplicating the cursor", () => {
    const replies = Array.from({ length: 101 }, (_, index) => ({ id: String(101 - index) }));
    const current = discussionPage(replies);
    expect(current.documents).toHaveLength(100);
    expect(current.documents.at(-1)?.id).toBe("101");
    expect(current.olderCursor).toBe("2");
    const previous = discussionPage(replies.slice(replies.findIndex(item => item.id === current.olderCursor) + 1));
    expect(previous).toEqual({ documents: [{ id: "1" }], hasMore: false });
    expect(discussionPage([])).toEqual({ documents: [], hasMore: false });
  });

  it("deletes only the matching thread's third-party comment alerts", () => {
    const alert = { kind: "comment", postCreatorId: "owner", postId: "note", replyToCommentId: "parent" };
    expect(matchesReplyAlert(alert, "owner", "note")).toBe(true);
    expect(matchesReplyAlert(alert, "another", "note")).toBe(false);
    expect(matchesReplyAlert(alert, "owner", "other")).toBe(false);
    expect(matchesReplyAlert({ ...alert, kind: "reaction" }, "owner", "note")).toBe(false);
    expect(matchesReplyAlert({ ...alert, replyToCommentId: undefined }, "owner", "note")).toBe(false);
    expect(matchesReplyAlert(undefined, "owner", "note")).toBe(false);
  });

  it("rejects stale inputs while retaining compatible legacy updates", () => {
    const live = { revision: 4, visibility: "private" };
    expect(matchesGallerySettings(live, {})).toBe(true);
    expect(matchesGallerySettings(live, { expectedRevision: 3 })).toBe(false);
    expect(matchesGallerySettings(live, { expectedRevision: 4, expectedVisibility: "public" })).toBe(false);
    expect(matchesGallerySettings(live, { expectedRevision: 4, expectedVisibility: "private" })).toBe(true);
    expect(matchesGallerySettings({}, { expectedRevision: 1 })).toBe(true);
  });
});
