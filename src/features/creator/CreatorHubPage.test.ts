import { describe, expect, it } from "vitest";
import { creatorHandleBase, creatorProfileSavePlan, type CreatorProfile } from "../../services/creatorProfile";

describe("creatorHandleBase", () => {
  it("prefers the account nickname and makes it URL-safe", () => {
    expect(creatorHandleBase({ nickname: "Skipper Admin", displayName: "Other" }))
      .toBe("skipper-admin");
  });

  it("keeps private mail out of name suggestions and pads deliberately chosen short names", () => {
    expect(creatorHandleBase({ email: "xy@example.com" })).toBe("");
    expect(creatorHandleBase({ displayName: "xy@example.com" })).toBe("");
    expect(creatorHandleBase({ displayName: "XY" })).toBe("xy-art");
  });

  it("removes accents and caps handles at 30 characters", () => {
    expect(creatorHandleBase({ displayName: "Émil Creator With A Very Long Studio Name" }))
      .toBe("emil-creator-with-a-very-long");
  });
});

describe("profile media consent", () => {
  const profile: CreatorProfile = {
    displayName: "Mara", handle: "mara", profilePublic: true, imagePresent: true, coverPresent: true,
    updatedAt: "2026-12-21T11:00:00.00123Z", links: [], bio: "", bioFont: "sans", profileTone: "paper",
  };
  const reviewed = {
    published: false, mediaChanged: false,
    confirmImage: true, confirmCover: true, confirmProfile: true,
  };
  it("only stages new or removed media privately before a separate confirmation", () => {
    expect(creatorProfileSavePlan(profile, { ...reviewed, mediaChanged: true })).toEqual({
      profile: { ...profile, profilePublic: false }, prepareOnly: true,
    });
  });
  it("requires consent for each present image and binds it to the last saved revision", () => {
    for (const key of ["confirmImage", "confirmCover", "confirmProfile"]) {
      expect(creatorProfileSavePlan(profile, { ...reviewed, [key]: false })).toBeNull();
    }
    expect(creatorProfileSavePlan({ ...profile, updatedAt: undefined }, reviewed)).toBeNull();
    expect(creatorProfileSavePlan(profile, reviewed)).toEqual({
      profile, prepareOnly: false, publicMediaConsent: {
        image: true, cover: true, updatedAt: profile.updatedAt,
      },
    });
  });
  it("allows a profile with initials and no cover after confirming its details", () => {
    const initials = { ...profile, imagePresent: false, coverPresent: false };
    const options = { ...reviewed, confirmImage: false, confirmCover: false };
    expect(creatorProfileSavePlan(initials, options)).toEqual({ profile: initials, prepareOnly: false });
    expect(creatorProfileSavePlan(initials, { ...options, confirmProfile: false })).toBeNull();
  });
  it("allows a public profile to go private even if the user declines every media option", () => {
    const privateProfile = { ...profile, profilePublic: false };
    expect(creatorProfileSavePlan(privateProfile, {
      published: true, mediaChanged: true, confirmImage: false, confirmCover: false, confirmProfile: false,
    })).toEqual({ profile: privateProfile, prepareOnly: false });
  });
});
