import { describe, expect, it } from "vitest";
import appSource from "../../App.tsx?raw";
import accountSource from "../account/AccountDialog.tsx?raw";
import hubSource from "./CreatorHubPage.tsx?raw";

describe("Creator Hub account lifecycle contract", () => {
  it("routes every clean Creator URL through the persistent Hub shell", () => {
    expect(appSource).toContain('<CreatorHubPage view={{ kind: "profile", handle: route.handle }} onNavigate={navigate} />');
    expect(appSource).toContain('<CreatorHubPage view={{ kind: "directory" }} onNavigate={navigate} />');
    expect(appSource).toContain('route.hubView === "settings" ? "settings" : "home"');
    expect(appSource).toContain('hubView: "settings"');
    expect(appSource).toContain("creatorExperienceNavigationPath(path, location.href)");
    expect(appSource).not.toContain('lazy(() => import("./features/creator/CreatorProfilePage")');
    expect(appSource).not.toContain('lazy(() => import("./features/creator/CreatorDirectoryPage")');
  });

  it("keeps account subscriptions stable when parents pass a fresh callback", () => {
    expect(accountSource).toContain("const onSessionChangeRef = useRef(onSessionChange)");
    expect(accountSource).toContain("onSessionChangeRef.current?.(next)");
    expect(accountSource).toContain("const handleSessionChange = useCallback(");
  });

  it("loads the canonical profile once per account identity, not per hydrated session object", () => {
    expect(hubSource).toContain("const sessionUid = session && !session.isAnonymous ? session.uid : \"\"");
    expect(hubSource).toContain("}, [dashboardView, profileRefresh, sessionUid]);");
    expect(hubSource).not.toContain("<AccountButton light onSessionChange={(next)");
  });

  it("routes public profile activation through the shared account preview", () => {
    expect(hubSource).not.toContain("saveCreatorProfile(");
    expect(hubSource).not.toContain("session.email");
    expect(hubSource).toContain('href={profileSettingsUrl}>Review public profile');
  });

  it("keeps the Hub grounded in real account work instead of invented dashboard data", () => {
    expect(hubSource).toContain("galleryRepository.mine()");
    expect(hubSource).toContain("const posts: CreatorPost[] = home?.posts ?? []");
    expect(hubSource).not.toContain("DEMO_CREATOR_POSTS");
    expect(hubSource).toContain("Share a Space, ask about a work or write a note.");
  });

  it("renders directory and public profiles inside the persistent Hub shell", () => {
    expect(hubSource).toContain('import CreatorDirectoryPage from "./CreatorDirectoryPage"');
    expect(hubSource).toContain('import CreatorProfilePage from "./CreatorProfilePage"');
    expect(hubSource).toContain('view.kind === "directory"');
    expect(hubSource).toContain('<CreatorDirectoryPage embedded hubSession={session} />');
    expect(hubSource).toContain('<CreatorProfilePage');
    expect(hubSource).toContain('className={creatorsView ? "is-active" : ""}');
    expect(hubSource).toContain("creatorExperienceNavigationPath");
  });

  it("keeps mobile social navigation complete and uses one central profile editor", () => {
    expect(hubSource).toContain("creator-hub__mobile-account");
    expect(hubSource).toContain('href={profileSettingsUrl}');
    expect(hubSource).toContain('const profileSettingsUrl = accountSectionUrl("creator", window.location.href)');
    expect(hubSource).toContain('view.kind === "settings"');
    expect(hubSource).toContain("window.location.replace(profileSettingsUrl)");
    expect(hubSource).toContain("Continue to Account settings →");
    expect(hubSource).not.toContain('import { CreatorProfileSettings }');
    expect(hubSource).not.toContain('<CreatorProfileSettings');
    expect(hubSource).not.toContain('accountSectionUrl("account"');
    expect(hubSource).toContain('aria-current={dashboardView && activeSection === "feed" ? "location" : undefined}');
    expect(hubSource).not.toContain("Draft enabled · activate your profile to publish");
    expect(hubSource).toContain('record.ownerId ? record.ownerId === sessionUid : record.effectiveRole === "owner"');
  });

  it("surfaces only real activity on mobile and isolates comment drafts per post", () => {
    expect(hubSource).toContain("creator-hub__mobile-notifications");
    expect(hubSource).toContain('href={dashboardHref("creator-activity")}');
    expect(hubSource).toContain('notification.kind === "follow"');
    expect(hubSource).toContain('notification.kind === "comment"');
    expect(hubSource).toContain('notification.kind === "reaction"');
    expect(hubSource).toContain("notificationCount ?");
    expect(hubSource).toContain('commentDrafts[post.id] ?? ""');
    expect(hubSource).not.toContain('const [commentBody, setCommentBody]');
  });
});
