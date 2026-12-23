import { lazy, Suspense, useCallback, useEffectEvent, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { EmojiPicker } from "../../components/EmojiPicker";
import { insertEmojiAtSelection } from "../../components/emojiInsertion";
import { Logo } from "../../components/Logo";
import { AccountButton } from "../account/AccountDialog";
import { accountSectionUrl } from "../account/accountPresentation";
import { isVerifiedAccount, type AccountSession } from "../../services/accountTypes";
import { discoverCoverSource, galleryRepository, type GalleryRecord } from "../../services/galleryRepository";
import {
  CREATOR_PROFILE_UPDATED_EVENT,
  creatorActionErrorMessage,
  createCreatorPost,
  creatorImageUrl,
  creatorNotificationPostAnchor,
  loadCreatorPostCommentsPage,
  type CreatorSpaceReference,
  loadCreatorHome,
  mergeCreatorHomeViewerState,
  loadMyCreatorProfile,
  loadPublicCreatorProfile,
  interactCreatorPost,
  manageCreatorBlock,
  markCreatorNotificationsRead,
  type CreatorComment,
  type CreatorHomePayload,
  type CreatorNotification,
  type CreatorPost,
  type CreatorProfile,
  type PublicCreatorDirectoryEntry,
  unreadCreatorNotificationCount,
} from "../../services/creatorProfile";
import { creatorCanonicalUrl, creatorExperienceNavigationPath, spaceCanonicalUrl } from "../../services/spaceRoutes";
import {
  CREATOR_HUB_TARGETS,
  creatorHubSectionAtViewportAnchor,
  creatorHubSectionFromHash,
  creatorHubTargetFromHash,
  type CreatorHubSection,
} from "./creatorHubNavigation";
import CreatorDirectoryPage from "./CreatorDirectoryPage";
import CreatorProfilePage from "./CreatorProfilePage";
import { CreatorReportDialog, type CreatorReportReason } from "./CreatorReportDialog";
import "./creatorHub.css";
import "./creatorHubMobile.css";
import { HubRoom } from "./HubRoom";
import { hubLaunch, selectedRoomFirst, spaceAttachment, spaceShareMode, visibleWorks } from "./hubSpace";

const PrivateRoomPlans = lazy(() => import("../account/PrivateRoomPlans"));

function relativeDate(value: string) {
  const elapsed = Date.now() - new Date(value).getTime();
  const hours = Math.max(0, Math.floor(elapsed / 3_600_000));
  if (elapsed < 60_000) return "Just now";
  if (hours < 1) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "Yesterday" : `${days}d ago`;
}

function CreatorMark({ creator, allowImage = true }: { creator: Pick<PublicCreatorDirectoryEntry, "displayName" | "handle" | "imagePresent">; allowImage?: boolean }) {
  return allowImage && creator.imagePresent
    ? <img src={creatorImageUrl(creator.handle)} alt="" loading="lazy" />
    : <>{creator.displayName.slice(0, 1).toUpperCase()}</>;
}

type HubIconName = "home" | "feed" | "creators" | "spaces" | "account" | "bell" | "search" | "heart" | "comment";

function HubIcon({ name }: { name: HubIconName }) {
  const paths: Record<HubIconName, ReactNode> = {
    home: <><path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V21h13V9.5M9.5 21v-7h5v7"/></>,
    feed: <><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M8 8h8M8 12h8M8 16h5"/></>,
    creators: <><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3.5 20c.4-4.4 2.1-6.5 5.5-6.5s5.1 2.1 5.5 6.5M14 14.5c3.8-.7 6.1 1.2 6.5 5.5"/></>,
    spaces: <><path d="m12 2 8.5 5v10L12 22l-8.5-5V7z"/><path d="m3.5 7 8.5 5 8.5-5M12 12v10"/></>,
    account: <><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21c.5-5.2 2.8-7.7 7.5-7.7s7 2.5 7.5 7.7"/></>,
    bell: <><path d="M6.5 9a5.5 5.5 0 0 1 11 0c0 6 2.5 6.5 2.5 6.5H4S6.5 15 6.5 9Z"/><path d="M9.5 19a3 3 0 0 0 5 0"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></>,
    heart: <path d="M20.7 5.8c-1.8-2.1-5.1-1.8-6.8.3L12 8.4l-1.9-2.3C8.4 4 5.1 3.7 3.3 5.8 1.4 8 1.7 11.3 3.8 13.3L12 21l8.2-7.7c2.1-2 2.4-5.3.5-7.5Z"/>,
    comment: <><path d="M20.5 11.5a8.5 8.5 0 0 1-9 8.5 9.2 9.2 0 0 1-3.7-.9L3 20.5l1.5-4.4A8.4 8.4 0 1 1 20.5 11.5Z"/></>,
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{paths[name]}</svg>;
}

function SpaceCover({ src, fallback = "Space preview preparing" }: { src?: string | null; fallback?: string }) {
  return <>
    <span className="creator-hub__cover-fallback" aria-hidden="true">{fallback}</span>
    {src ? <img
      src={src}
      alt=""
      loading="lazy"
      onError={(event) => { event.currentTarget.style.display = "none"; }}
    /> : null}
  </>;
}

export type CreatorHubView =
  | { kind: "home" }
  | { kind: "directory" }
  | { kind: "settings" }
  | { kind: "profile"; handle: string };

type CreatorHubPageProps = {
  view?: CreatorHubView;
  onNavigate?: (path: string) => void;
};

export default function CreatorHubPage({
  view = { kind: "home" },
  onNavigate,
}: CreatorHubPageProps) {
  const [session, setSession] = useState<AccountSession | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [spaces, setSpaces] = useState<GalleryRecord[]>([]);
  const [mySpaces, setMySpaces] = useState<GalleryRecord[]>([]);
  const [home, setHome] = useState<CreatorHomePayload>();
  const [myProfile, setMyProfile] = useState<CreatorProfile | null>();
  const [homeStatus, setHomeStatus] = useState<"loading" | "error">();
  const [mySpacesStatus, setMySpacesStatus] = useState<"loading" | "error">();
  const [profileStatus, setProfileStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [profileRefresh, setProfileRefresh] = useState(0);
  const [postBody, setPostBody] = useState("");
  const [postBusy, setPostBusy] = useState(false);
  const [postNotice, setPostNotice] = useState("");
  const [selected, setSelected] = useState<CreatorSpaceReference>();
  const [review, setReview] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [roomNotice, setRoomNotice] = useState("");
  const [older, setOlder] = useState<Record<string, string | undefined>>({});
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [reportComment, setReportComment] = useState<CreatorComment>();
  const sessionKey = useRef("");
  const latestLookup = useRef(0);
  const blocked = useRef(new Set<string>());
  const launch = hubLaunch(window.location.href);
  const returnPostId = launch.post;
  const openedSpace = useRef<string | undefined>(undefined);
  const openedPost = useRef<string | undefined>(undefined);
  const [profileNotice, setProfileNotice] = useState("");
  const [activePost, setActivePost] = useState<string>();
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [postActions, setPostActions] = useState<Record<string, string>>({});
  const [reportPost, setReportPost] = useState<CreatorPost>();
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CreatorComment[]>>({});
  const [commentStatus, setCommentStatus] = useState<Record<string, "loading" | "ready" | "error">>({});
  const [replyTargets, setReplyTargets] = useState<Record<string, CreatorComment | undefined>>({});
  const [notificationNotice, setNotificationNotice] = useState("");
  const postInput = useRef<HTMLTextAreaElement>(null);
  const commentInputs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const [anchorSection, setActiveSection] = useState<CreatorHubSection>(() => creatorHubSectionFromHash(window.location.hash));
  const activeSection = anchorSection === "home" ? "feed" : anchorSection;
  const dashboardView = view.kind === "home";
  const settingsView = view.kind === "settings";
  const creatorsView = view.kind === "directory" || view.kind === "profile";
  const sessionUid = session && !session.isAnonymous ? session.uid : "";
  const profileSettingsUrl = accountSectionUrl("creator", window.location.href);

  useEffect(() => {
    if (!settingsView) return;
    window.location.replace(profileSettingsUrl);
  }, [profileSettingsUrl, settingsView]);

  useEffect(() => {
    if (!dashboardView) return;
    let hashFrame = 0;
    let mountFrame = 0;
    let settleFrame = 0;
    let scrollFrame = 0;
    let hashNavigationPending = false;

    const cancelHashFrames = () => {
      window.cancelAnimationFrame(hashFrame);
      window.cancelAnimationFrame(mountFrame);
      window.cancelAnimationFrame(settleFrame);
    };
    const syncSectionFromScroll = () => {
      scrollFrame = 0;
      const root = document.querySelector<HTMLElement>(".creator-hub");
      const scrollOffset = Number.parseFloat(root ? getComputedStyle(root).getPropertyValue("--hub-scroll-offset") : "") || 84;
      const targets = CREATOR_HUB_TARGETS.flatMap(({ id, section }) => {
        const element = document.getElementById(id);
        return element ? [{ section, top: element.getBoundingClientRect().top }] : [];
      });
      const requested = creatorHubSectionFromHash(window.location.hash);
      const aligned = targets.some((item) => item.section === requested && Math.abs(item.top - scrollOffset) <= 6);
      const nextSection = aligned ? requested : creatorHubSectionAtViewportAnchor(targets, scrollOffset);
      setActiveSection((current) => current === nextSection ? current : nextSection);
    };
    const scheduleScrollSync = () => {
      if (hashNavigationPending || scrollFrame) return;
      scrollFrame = window.requestAnimationFrame(syncSectionFromScroll);
    };
    const scrollToHashTarget = () => {
      const target = creatorHubTargetFromHash(window.location.hash);
      if (!target) {
        hashNavigationPending = false;
        scheduleScrollSync();
        return;
      }

      cancelHashFrames();
      hashNavigationPending = true;
      setActiveSection(creatorHubSectionFromHash(window.location.hash));
      hashFrame = window.requestAnimationFrame(() => {
        mountFrame = window.requestAnimationFrame(() => {
          const element = document.getElementById(target);
          if (element && !(returnPostId && target === "creator-feed" && !openedPost.current)) {
            element.tabIndex = -1;
            element.focus({ preventScroll: true });
            element.scrollIntoView({ block: "start" });
          }
          settleFrame = window.requestAnimationFrame(() => {
            hashNavigationPending = false;
            scheduleScrollSync();
          });
        });
      });
    };

    window.addEventListener("hashchange", scrollToHashTarget);
    window.addEventListener("scroll", scheduleScrollSync, { passive: true });
    window.addEventListener("resize", scheduleScrollSync);
    scrollToHashTarget();
    return () => {
      cancelHashFrames();
      window.cancelAnimationFrame(scrollFrame);
      window.removeEventListener("hashchange", scrollToHashTarget);
      window.removeEventListener("scroll", scheduleScrollSync);
      window.removeEventListener("resize", scheduleScrollSync);
    };
  }, [dashboardView, returnPostId]);

  useEffect(() => {
    if (!dashboardView) return;
    void galleryRepository.discover().then(setSpaces).catch(() => setSpaces([]));
  }, [dashboardView]);

  useEffect(() => {
    if (!sessionUid) {
      setHome(undefined);
      setMySpaces([]);
      setHomeStatus(undefined);
      setMySpacesStatus(undefined);
      return;
    }
    let active = true;
    setProfileStatus("loading");
    setMyProfile(undefined);
    if (dashboardView) {
      setMySpacesStatus("loading");
      void galleryRepository.mine()
        .then((records) => {
          if (active) {
            setMySpaces(records.filter((record) => (
              record.lifecycleStatus !== "trashed"
              && (record.ownerId ? record.ownerId === sessionUid : record.effectiveRole === "owner")
            )));
            setMySpacesStatus(undefined);
            setRoomNotice((old) => old ? "Space settings saved." : "");
          }
        })
        .catch(() => { if (active) { setMySpaces([]); setRoomNotice(""); setMySpacesStatus("error"); } });
    }
    void loadMyCreatorProfile()
      .then((profile) => {
        if (!active) return;
        setMyProfile(profile);
        setProfileStatus("ready");
        setProfileNotice("");
      })
      .catch((error) => {
        if (!active) return;
        setMyProfile(undefined);
        setProfileStatus("error");
        setProfileNotice(creatorActionErrorMessage(error, "Profile refresh failed. Retry."));
      });
    return () => { active = false; };
  }, [dashboardView, profileRefresh, sessionUid]);

  useEffect(() => {
    if (!sessionUid || !dashboardView) return;
    let active = true;
    let inFlight = false;
    const refreshHome = async (initial = false) => {
      if (inFlight) return;
      inFlight = true;
      if (initial) setHomeStatus("loading");
      try {
        const nextHome = await loadCreatorHome(initial, returnPostId);
        if (active && sessionKey.current === sessionUid) {
          setHome((current) => mergeCreatorHomeViewerState(current, nextHome));
          setHomeStatus(undefined);
        }
      } catch {
        if (active && initial) setHomeStatus("error");
      } finally {
        inFlight = false;
      }
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshHome();
    };
    void refreshHome(true);
    const poll = window.setInterval(refreshWhenVisible, 60_000);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(poll);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [dashboardView, profileRefresh, sessionUid, returnPostId]);

  useEffect(() => {
    const syncProfile = (event: Event) => {
      const profile = (event as CustomEvent<CreatorProfile>).detail;
      if (profile && sessionKey.current) {
        setMyProfile(profile);
        setProfileStatus("ready");
        setProfileRefresh((n) => n + 1);
      }
    };
    window.addEventListener(CREATOR_PROFILE_UPDATED_EVENT, syncProfile);
    return () => window.removeEventListener(CREATOR_PROFILE_UPDATED_EVENT, syncProfile);
  }, []);

  // The initial anchor may be reached before the asynchronous feed pushes
  // My Spaces down. Restore the Studio handoff once, never on a background poll.
  useEffect(() => {
    if (!dashboardView || !launch.space || !sessionUid || openedSpace.current === launch.space
      || (!home && homeStatus !== "error") || mySpacesStatus === "loading"
      || !mySpaces.some((item) => item.id === launch.space)
      || window.location.hash !== "#creator-spaces") return;
    const frame = requestAnimationFrame(() => {
      if (window.location.hash !== "#creator-spaces") return;
      openedSpace.current = launch.space;
      document.getElementById("creator-spaces")?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [dashboardView, home, homeStatus, launch.space, mySpaces, mySpacesStatus, sessionUid]);

  const signedIn = Boolean(session && !session.isAnonymous);
  const profilePublic = myProfile?.profilePublic === true;
  const posts: CreatorPost[] = home?.posts ?? [];
  const notifications = useMemo(() => (home?.notifications ?? []).filter((notification) => (
    notification.kind === "follow"
    || notification.kind === "comment"
    || notification.kind === "reaction"
  )), [home?.notifications]);
  const notificationCount = unreadCreatorNotificationCount(notifications);
  const featuredSpaces = useMemo(() => {
    if (home?.updates?.length) return home.updates.map((space) => ({
      id: space.id,
      title: space.title,
      creator: space.creator,
      handle: space.handle,
      coverUrl: space.coverUrl,
      updatedAt: space.updatedAt,
    }));
    return spaces.slice(0, 6).map((space) => ({
      id: space.id,
      title: space.title,
      creator: space.artist,
      handle: "",
      coverUrl: discoverCoverSource(space) ?? "",
      updatedAt: space.updatedAt,
    }));
  }, [home?.updates, spaces]);
  const visibleMySpaces = selectedRoomFirst(mySpaces, launch.space ?? null, showAll);
  const shareable = mySpaces.filter((room) => spaceShareMode(room) === "hub");
  const attached = selected && spaceAttachment(mySpaces, sessionUid, selected);
  const prepareShare = (room: GalleryRecord | undefined) => {
    if (postBusy) return;
    const details = postInput.current?.closest("details");
    if (details) details.open = true;
    setSelected(room && { id: room.id, revision: room.revision });
    setPostNotice("");
    setReview(false);
    window.requestAnimationFrame(() => {
      postInput.current?.focus({ preventScroll: true });
      postInput.current?.closest("form")?.scrollIntoView({ block: "center" });
    });
  };
  const accountOverviewUrl = accountSectionUrl("rooms", window.location.href);
  const creatorHref = (handle: string) => creatorCanonicalUrl(handle, window.location.href);
  const dashboardHref = (target: string) => dashboardView ? `#${target}` : `/creator-hub#${target}`;

  const handleHubNavigation = (event: MouseEvent<HTMLElement>) => {
    if (!onNavigate || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (!anchor || anchor.target || anchor.hasAttribute("download")) return;
    const target = new URL(anchor.href, window.location.href);
    if (target.pathname === window.location.pathname && target.search === window.location.search && target.hash) return;
    const creatorPath = creatorExperienceNavigationPath(target.href, window.location.href);
    if (!creatorPath) return;
    event.preventDefault();
    onNavigate(creatorPath);
    if (view.kind === "directory" && target.pathname.startsWith("/creators/") && location.pathname === target.pathname) {
      history.replaceState({ ...history.state, fromCreatorDirectory: true }, "");
    }
  };

  const handleSessionChange = useCallback((next: AccountSession | null) => {
    const uid = next && !next.isAnonymous ? next.uid : "";
    if (sessionKey.current !== uid) {
      sessionKey.current = uid;
      latestLookup.current++;
      openedPost.current = undefined;
      openedSpace.current = undefined;
      blocked.current.clear();
      setMySpaces([]);
      setHome(undefined);
      setMyProfile(undefined);
      setPostBody("");
      setSelected(undefined);
      setReview(false);
      setPostBusy(false);
      setPostNotice("");
      setRoomNotice("");
      setActivePost(undefined);
      setCommentDrafts({});
      setCommentsByPost({});
      setCommentStatus({});
      setReplyTargets({});
      setSending({});
      setPostActions({});
      setOlder({});
      setNotificationNotice("");
      setReportPost(undefined);
      setReportComment(undefined);
      setReportBusy(false);
      setReportError("");
    }
    setSession(next);
    if (!next || next.isAnonymous) {
      setHome(undefined);
      setMyProfile(undefined);
      setMySpaces([]);
      setProfileStatus("idle");
    }
  }, []);

  const publishPost = () => {
    const body = postBody.trim();
    if (!body || postBusy || !sessionUid || !profilePublic) return;
    if (selected && !spaceAttachment(mySpaces, sessionUid, selected)) {
      setPostNotice("Review this Space again before posting. Its availability or revision changed.");
      setReview(false);
      return;
    }
    if (!review) {
      setReview(true);
      window.requestAnimationFrame(() => document.getElementById("hub-post-review")?.focus());
      return;
    }
    setPostBusy(true);
    setPostNotice("");
    void createCreatorPost(body, selected)
      .then((post) => {
        if (sessionKey.current !== sessionUid) return;
        setHome((current) => ({
          schemaVersion: 1,
          following: current?.following ?? [],
          updates: current?.updates ?? [],
          posts: [post, ...(current?.posts ?? [])],
          notifications: current?.notifications ?? [],
        }));
        setPostBody("");
        setReview(false);
        setSelected(undefined);
        setPostNotice("Posted to your Creator feed.");
        const details = postInput.current?.closest("details");
        if (details) details.open = false;
        window.requestAnimationFrame(() => {
          const item = document.getElementById(`creator-post-${post.id}`);
          item?.focus({ preventScroll: true });
          item?.scrollIntoView({ block: "start" });
        });
      })
      .catch((error: unknown) => {
        if (sessionKey.current !== sessionUid) return;
        setReview(false);
        setPostNotice(error instanceof Error ? error.message.replace(/^Firebase:\s*/i, "") : "The post could not be published.");
      })
      .finally(() => { if (sessionKey.current === sessionUid) setPostBusy(false); });
  };

  const updatePost = (postId: string, update: Partial<CreatorPost>) => setHome((current) => current ? ({
    ...current,
    posts: current.posts.map((post) => post.id === postId ? { ...post, ...update } : post),
  }) : current);

  const insertPostEmoji = (emoji: string) => {
    const input = postInput.current;
    const insertion = insertEmojiAtSelection(postBody, emoji, input?.selectionStart, input?.selectionEnd, 600);
    if (!insertion.inserted) return;
    setPostBody(insertion.value);
    window.requestAnimationFrame(() => {
      postInput.current?.focus();
      postInput.current?.setSelectionRange(insertion.cursor, insertion.cursor);
    });
  };

  const insertCommentEmoji = (postId: string, emoji: string) => {
    const input = commentInputs.current[postId];
    const draft = commentDrafts[postId] ?? "";
    const insertion = insertEmojiAtSelection(draft, emoji, input?.selectionStart, input?.selectionEnd, 280);
    if (!insertion.inserted) return;
    setCommentDrafts((current) => ({ ...current, [postId]: insertion.value }));
    window.requestAnimationFrame(() => {
      commentInputs.current[postId]?.focus();
      commentInputs.current[postId]?.setSelectionRange(insertion.cursor, insertion.cursor);
    });
  };

  const openDiscussion = async (post: CreatorPost, cursor?: string) => {
    setActivePost(post.id);
    if (commentStatus[post.id] === "loading") return;
    if (post.demo) {
      setCommentsByPost((current) => ({ ...current, [post.id]: [] }));
      setCommentStatus((current) => ({ ...current, [post.id]: "ready" }));
      return;
    }
    if (!cursor) setCommentsByPost((current) => ({ ...current, [post.id]: [] }));
    setCommentStatus((current) => ({ ...current, [post.id]: "loading" }));
    try {
      const page = await loadCreatorPostCommentsPage(post.handle, post.id, cursor);
      if (sessionKey.current !== sessionUid) return;
      setOlder((prev) => ({ ...prev, [post.id]: page.hasMore ? page.olderCursor : undefined }));
      setCommentsByPost((current) => {
        const previous = current[post.id] ?? [];
        const combined = cursor ? [...page.comments, ...previous.filter((c) => !page.comments.some((v) => v.id === c.id))] : page.comments;
        return { ...current, [post.id]: combined.filter((c) => !blocked.current.has(c.handle)) };
      });
      setCommentStatus((current) => ({ ...current, [post.id]: "ready" }));
    } catch {
      if (sessionKey.current !== sessionUid) return;
      setCommentStatus((current) => ({ ...current, [post.id]: "error" }));
    }
  };

  const toggleDiscussion = (post: CreatorPost) => {
    if (activePost === post.id) {
      setActivePost(undefined);
      return;
    }
    void openDiscussion(post);
  };

  const beginReply = (postId: string, comment: CreatorComment) => {
    setReplyTargets((current) => ({ ...current, [postId]: comment }));
    window.requestAnimationFrame(() => commentInputs.current[postId]?.focus());
  };

  const markNotificationsRead = async (selection: readonly string[] | "all") => {
    const ids = selection === "all"
      ? notifications.filter((notification) => !notification.read).map((notification) => notification.id)
      : selection.filter((id) => notifications.some((notification) => notification.id === id && !notification.read));
    if (!ids.length) return;
    setNotificationNotice("");
    setHome((current) => current ? ({
      ...current,
      notifications: current.notifications.map((notification) => ids.includes(notification.id)
        ? { ...notification, read: true }
        : notification),
    }) : current);
    try {
      await markCreatorNotificationsRead(ids);
    } catch {
      if (sessionKey.current !== sessionUid) return;
      setNotificationNotice("Alert state could not sync. It will retry when the Hub refreshes.");
      if (sessionKey.current === sessionUid) setProfileRefresh((n) => n + 1);
    }
  };

  const focusPost = (post: CreatorPost, notification?: CreatorNotification) => {
    const discussion = !notification || notification.kind === "comment";
    const ready = discussion ? openDiscussion(post) : Promise.resolve();
    void ready.then(() => window.requestAnimationFrame(() => {
      if (sessionKey.current !== sessionUid) return;
      const item = document.getElementById(`creator-post-${post.id}`);
      if (!item) return;
      const comment = notification?.commentId ? document.getElementById(`hub-comment-${post.id}-${notification.commentId}`) : null;
      const target = comment ?? item.querySelector<HTMLElement>(".creator-post__discussion") ?? item;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
      if (notification && (!discussion || !item.querySelector(".creator-post__discussion [role=alert]"))) void markNotificationsRead([notification.id]);
    }));
  };

  const openPostNotification = async (notification: CreatorNotification) => {
    const anchor = creatorNotificationPostAnchor(notification);
    if (!anchor || !notification.postId) return;
    const token = ++latestLookup.current;
    setNotificationNotice("Opening the conversation…");
    try {
      const current = await loadCreatorHome(true, notification.postId, notification.postHandle);
      if (sessionKey.current !== sessionUid || token !== latestLookup.current) return;
      const target = current.posts.find((post) => post.id === notification.postId);
      setHome(current);
      if (!target) {
        setNotificationNotice("This note is no longer available to you.");
        return;
      }
      setNotificationNotice("");
      focusPost(target, notification);
    } catch {
      if (token === latestLookup.current) setNotificationNotice("Could not open this note. Try again.");
    }
  };

  const returnToPost = useEffectEvent(() => {
    if (!returnPostId || openedPost.current === returnPostId) return;
    const target = posts.find((post) => post.id === returnPostId);
    openedPost.current = returnPostId;
    if (target) focusPost(target);
    else setPostNotice("This conversation is no longer available. Check access and the shared revision.");
  });

  useEffect(() => {
    if (!dashboardView || !home || !returnPostId || homeStatus) return;
    const frame = requestAnimationFrame(() => returnToPost());
    return () => cancelAnimationFrame(frame);
  }, [dashboardView, home, homeStatus, returnPostId]);

  const openFollowNotification = async (notification: CreatorNotification) => {
    try {
      const current = await loadPublicCreatorProfile(notification.actorHandle);
      if (sessionKey.current !== sessionUid) return;
      if (!current) {
        setNotificationNotice("This profile is no longer available.");
        return;
      }
    } catch {
      setNotificationNotice("This profile could not load. Try again.");
      return;
    }
    void markNotificationsRead([notification.id]);
    const href = creatorHref(notification.actorHandle);
    const path = creatorExperienceNavigationPath(href, window.location.href);
    if (onNavigate && path) onNavigate(path);
    else window.location.assign(href);
  };

  const engage = async (post: CreatorPost, action: "reaction" | "comment" | "block") => {
    if (!signedIn) { setPostActions((value) => ({ ...value, [post.id]: "Sign in to join the conversation." })); return; }
    if (post.demo) { setPostActions((value) => ({ ...value, [post.id]: "Demo profiles are read-only." })); return; }
    if (sending[post.id]) return;
    if (action === "block" && (post.handle === myProfile?.handle || !window.confirm(`Block @${post.handle}? This ends both follows and hides their posts and replies.`))) return;
    setSending((value) => ({ ...value, [post.id]: true }));
    setPostActions((value) => ({ ...value, [post.id]: "Working…" }));
    try {
      if (action === "reaction") {
        const result = await interactCreatorPost(post.handle, post.id, { action: post.viewerReacted ? "unreact" : "react" });
        if (sessionKey.current !== sessionUid) return;
        updatePost(post.id, { viewerReacted: result.reacted, reactionCount: result.reactionCount ?? post.reactionCount });
        setPostActions((value) => ({ ...value, [post.id]: result.reacted ? "Appreciated." : "Appreciation removed." }));
        if (result.reacted && post.handle === myProfile?.handle) {
          if (sessionKey.current === sessionUid) setProfileRefresh((n) => n + 1);
        }
      } else if (action === "comment") {
        const body = (commentDrafts[post.id] ?? "").trim();
        if (!body) return;
        const parentCommentId = replyTargets[post.id]?.id;
        const result = await interactCreatorPost(post.handle, post.id, { action: "comment", body, ...(parentCommentId ? { parentCommentId } : {}) });
        if (sessionKey.current !== sessionUid) return;
        if (result.comment) setCommentsByPost((value) => ({ ...value, [post.id]: [...(value[post.id] ?? []), result.comment!] }));
        updatePost(post.id, { commentCount: post.commentCount + 1 });
        setCommentDrafts((value) => value[post.id] === commentDrafts[post.id] ? { ...value, [post.id]: "" } : value);
        setReplyTargets((value) => ({ ...value, [post.id]: undefined }));
        setPostActions((value) => ({ ...value, [post.id]: "Comment posted." }));
        if (post.handle === myProfile?.handle) {
          if (sessionKey.current === sessionUid) setProfileRefresh((n) => n + 1);
        }
      } else {
        await manageCreatorBlock(post.handle, "block");
        if (sessionKey.current !== sessionUid) return;
        latestLookup.current++;
        blocked.current.add(post.handle);
        setCommentsByPost((current) => Object.fromEntries(Object.entries(current).map(([id, list]) => [id, list.filter((item) => item.handle !== post.handle)])));
        setReplyTargets((current) => Object.fromEntries(Object.entries(current).filter(([, target]) => target?.handle !== post.handle)));
        setProfileRefresh((value) => value + 1);
        setHome((current) => current ? ({
          ...current,
          posts: current.posts.filter((item) => item.handle !== post.handle),
          updates: current.updates.filter((item) => item.handle !== post.handle),
          notifications: current.notifications.filter((item) => item.actorHandle !== post.handle),
          following: current.following.filter((creator) => creator.handle !== post.handle),
        }) : current);
      }
    } catch (error) {
      if (sessionKey.current !== sessionUid) return;
      setPostActions((value) => ({ ...value, [post.id]: error instanceof Error ? error.message.replace(/^Firebase:\s*/i, "") : "Action failed." }));
    } finally {
      if (sessionKey.current === sessionUid) setSending((value) => ({ ...value, [post.id]: false }));
    }
  };

  const closeReport = useCallback(() => {
    if (!reportBusy) {
      setReportPost(undefined);
      setReportError("");
    }
  }, [reportBusy]);

  const openReport = (post: CreatorPost, comment?: CreatorComment) => {
    if (!signedIn) {
      setPostActions((value) => ({ ...value, [post.id]: "Sign in to report this post." }));
      return;
    }
    if (post.demo) {
      setPostActions((value) => ({ ...value, [post.id]: "Editorial previews are not member posts." }));
      return;
    }
    setReportError("");
    setReportComment(comment);
    setReportPost(post);
  };

  const submitReport = async (reason: CreatorReportReason) => {
    const post = reportPost;
    if (!post || reportBusy) return;
    setReportBusy(true);
    try {
      const result = await interactCreatorPost(post.handle, post.id, { action: "report", reason, ...(reportComment ? { commentId: reportComment.id } : {}) });
      if (sessionKey.current !== sessionUid) return;
      const receipt = result.receiptId ? ` Receipt ${result.receiptId}.` : "";
      setPostActions((value) => ({ ...value, [post.id]: `Report received for operator review.${receipt}` }));
      setReportPost(undefined);
      setReportError("");
    } catch (error) {
      if (sessionKey.current !== sessionUid) return;
      setReportError(error instanceof Error
        ? error.message.replace(/^Firebase:\s*/i, "")
        : "Report could not be sent. Please retry.");
    } finally {
      if (sessionKey.current === sessionUid) setReportBusy(false);
    }
  };

  return (
    <main className={`creator-hub creator-hub--${view.kind}`} onClickCapture={handleHubNavigation}>
      <header className="creator-hub__global-header">
        <Logo dark />
        <aside className="creator-hub__sidebar" aria-label="Creator Hub local navigation">
          <nav>
            <a className={dashboardView && anchorSection === "home" ? "is-active" : ""} aria-current={dashboardView && anchorSection === "home" ? "page" : undefined} href={dashboardHref("creator-home")}><HubIcon name="home" /> Hub Home</a>
            <a className={`creator-hub__feed-link ${dashboardView && activeSection === "feed" ? "is-active" : ""}`} aria-current={dashboardView && activeSection === "feed" ? "location" : undefined} href={dashboardHref("creator-feed")}><HubIcon name="feed" /> Feed</a>
            <a className={creatorsView ? "is-active" : ""} aria-current={creatorsView ? "page" : undefined} href="/creators"><HubIcon name="creators" /> Discover</a>
            <a className={`creator-hub__mobile-notifications ${dashboardView && activeSection === "notifications" ? "is-active" : ""}`} aria-current={dashboardView && activeSection === "notifications" ? "location" : undefined} href={dashboardHref("creator-activity")} aria-label={notificationCount ? `Activity (${notificationCount} unread)` : "Activity"}><HubIcon name="bell" /> Activity {notificationCount ? <b className="creator-hub__notification-badge">{notificationCount}</b> : null}</a>
            <a className={dashboardView && activeSection === "spaces" ? "is-active" : ""} aria-current={dashboardView && activeSection === "spaces" ? "location" : undefined} href={dashboardHref("creator-spaces")}><HubIcon name="spaces" /> My Spaces</a>
          </nav>
          <nav className="creator-hub__sidebar-utility">
            <a className={dashboardView && activeSection === "notifications" ? "is-active" : ""} aria-current={dashboardView && activeSection === "notifications" ? "location" : undefined} href={dashboardHref("creator-activity")}><HubIcon name="bell" /> Activity {notificationCount ? <b>{notificationCount}</b> : null}</a>
          </nav>
          <a className="creator-hub__sidebar-identity" href={signedIn ? profileSettingsUrl : "/#/account"}>
            <span>{myProfile ? <CreatorMark creator={myProfile} allowImage={profilePublic} /> : (session?.displayName || session?.nickname || "L").slice(0, 1).toUpperCase()}</span>
            <div><strong>{myProfile?.displayName || session?.displayName || session?.nickname || "Your profile"}</strong><small>{myProfile ? `@${myProfile.handle}` : signedIn ? "Complete your profile" : "Sign in"}</small></div>
            <b>···</b>
          </a>
        </aside>
        <nav className="creator-hub__global-actions" aria-label="Creator actions">
          <a className="creator-hub__create" href="/#/create">New Space</a>
          {signedIn && <a className="creator-hub__mobile-account" href={profileSettingsUrl} aria-label="Public profile settings">
            <span aria-hidden="true">{(myProfile?.displayName || session?.nickname || "P").slice(0, 1).toUpperCase()}</span> Profile
          </a>}
          <AccountButton light open={accountOpen} onOpenChange={setAccountOpen} onSessionChange={handleSessionChange} />
        </nav>
      </header>

      <div className="creator-hub__shell">
        <div className="creator-hub__content">
          {view.kind === "directory" ? (
            <CreatorDirectoryPage embedded hubSession={session} />
          ) : view.kind === "profile" ? (
            <CreatorProfilePage
              key={view.handle}
              embedded
              handle={view.handle}
              hubSession={session}
              onRequireAccount={() => setAccountOpen(true)}
            />
          ) : view.kind === "settings" ? (
            <section className="creator-hub__profile-settings" aria-labelledby="creator-profile-settings-title">
              <header>
                <p className="eyebrow">Account settings</p>
                <h1 id="creator-profile-settings-title">Profile settings moved.</h1>
                <p>Public profile editing now lives in one central Account section. Your identity, profile lifecycle and Space placement remain unchanged.</p>
              </header>
              <div className="creator-hub__profile-settings-gate" role="status">
                <h2>Opening Public profile…</h2>
                <p>If the Account page does not open automatically, continue below.</p>
                <a href={profileSettingsUrl}>Continue to Account settings →</a>
              </div>
            </section>
          ) : <>
          <section className="creator-hub__hero" id="creator-home">
            <div className="creator-hub__hero-visual">
              <div>
                <p className="eyebrow">Creator Hub</p>
                <h1>{signedIn ? "From your circle" : "Meet the artists"}</h1>
                <p>{signedIn ? "Share a Space, ask about a work or write a note." : "Discover exhibitions and follow the people who make them."}</p>
              </div>
            </div>
            {returnPostId && postNotice.startsWith("This conversation") && <p role="status">{postNotice}</p>}
            <details className="creator-hub__write">
              <summary>{postBody || selected ? "Continue writing" : "+ Write a note"}</summary>
            <form className="creator-hub__composer" onSubmit={(event) => { event.preventDefault(); publishPost(); }}>
              <div><p className="eyebrow">{selected ? selected.artworkId ? "Ask about a work" : "Share a Space" : "Write a note"}</p><span>{postBody.length}/600</span></div>
              {signedIn && (shareable.length > 0 || selected) && <label className="hub-attachment">
                <span>Attach a public Space</span>
                <select disabled={review || postBusy} value={selected?.id ?? ""} onChange={(event) => prepareShare(shareable.find((room) => room.id === event.target.value))}>
                  <option value="">Note only</option>
                  {selected && !shareable.some((room) => room.id === selected.id) && <option value={selected.id} disabled>Unavailable Space</option>}
                  {shareable.map((room) => <option key={room.id} value={room.id}>{room.title} · Revision {room.revision}</option>)}
                </select>
              </label>}
              {selected && !attached && <p role="alert">This Space or work has changed. Choose the current revision before posting.</p>}
              {attached && <label className="hub-attachment">
                <span>What is this about?</span>
                <select disabled={review || postBusy} value={selected?.artworkId ?? ""} onChange={(event) => setSelected({
                  id: attached.room.id, revision: attached.room.revision, ...(event.target.value ? { artworkId: event.target.value } : {}),
                })}>
                  <option value="">The whole Space</option>
                  {visibleWorks(attached.room).map((work, i) => <option key={work.id} value={work.id}>{work.title || `Work ${i + 1}`}</option>)}
                </select>
              </label>}
              <div className="creator-hub__composer-field">
                <textarea
                  ref={postInput}
                  aria-label="Studio note"
                  value={postBody}
                  onChange={(event) => setPostBody(event.target.value.slice(0, 600))}
                  placeholder={signedIn ? profilePublic ? selected?.artworkId ? "What would you like feedback on?" : "What are you working on?" : "Make your profile public to publish." : "Sign in to write a studio note."}
                  disabled={!profilePublic || postBusy || review}
                  maxLength={600}
                  rows={3}
                />
                <EmojiPicker label="Add emoji to studio note" disabled={!profilePublic || postBusy || review} onSelect={insertPostEmoji} />
              </div>
              {review && <section className="hub-preview" tabIndex={-1} id="hub-post-review" aria-label="Review your post">
                <strong>Post as @{myProfile?.handle}?</strong>
                {attached ? <small>{attached.room.title} · Revision {attached.room.revision}{attached.work ? ` · ${attached.work.title || "Untitled work"}` : ""}</small> : null}
                <p>{postBody.trim()}</p>
                <small>{attached
                  ? "Visible in your circle and on your public profile if this Space is listed and approved. A new revision or restricted access hides this post. Your Space settings stay unchanged."
                  : "This note will be public on your profile and visible to your followers."}</small>
                <div className="hub-space-tools">
                  <button type="button" disabled={postBusy} onClick={() => { setReview(false); requestAnimationFrame(() => postInput.current?.focus()); }}>Edit</button>
                  <button type="submit" disabled={!profilePublic || postBusy || Boolean(selected && !attached)}>{postBusy ? "Posting…" : "Post to feed"}</button>
                </div>
              </section>}
              <div className="creator-hub__composer-actions">
                <small aria-live="polite">{postNotice || (profilePublic ? selected ? "Public Space · review before posting" : "Public note" : signedIn ? "Make your profile public to publish" : "Sign in to write")}</small>
                {!review && (profilePublic
                  ? <button type="submit" disabled={!postBody.trim() || postBusy || Boolean(selected && !attached)}>Preview post</button>
                  : <a className="creator-hub__composer-action" href={signedIn ? profileSettingsUrl : "/#/account"}>{signedIn ? "Make profile public" : "Sign in to post"} <span aria-hidden="true">→</span></a>)}
              </div>
            </form>
            </details>
          </section>

          <dl className="creator-hub__pulse" aria-label="Your Creator Hub overview">
            <div><HubIcon name="creators" /><dt>Followers</dt><dd>{signedIn ? myProfile?.followerCount ?? 0 : "—"}</dd></div>
            <div><HubIcon name="feed" /><dt>Feed notes</dt><dd>{signedIn ? home?.posts?.length ?? 0 : "—"}</dd></div>
            <div><HubIcon name="spaces" /><dt>Your Spaces</dt><dd>{signedIn ? mySpaces.length : "—"}</dd></div>
            <div><HubIcon name="account" /><dt>Public profile</dt><dd>{profilePublic ? "Live" : profileStatus === "loading" ? "Syncing" : profileStatus === "error" ? "Retry" : signedIn ? "Private" : "Sign in"}</dd></div>
          </dl>

          <section className="creator-hub__social" id="creator-feed" aria-labelledby="creator-feed-title">
            <div className="creator-hub__section-heading"><div><p className="eyebrow">Feed</p><h2 id="creator-feed-title">Notes &amp; Spaces</h2></div><p>From you and the artists you follow, newest first.</p></div>
            <div className="creator-hub__social-grid">
              <div className="creator-hub__timeline">
                {posts.length ? posts.map((post) => {
                  const creator = post.handle === myProfile?.handle
                    ? myProfile
                    : home?.following.find((candidate) => candidate.handle === post.handle);
                  return (
                  <article className="creator-post" id={`creator-post-${post.id}`} tabIndex={-1} key={post.id}>
                    <header>
                      <a href={creatorHref(post.handle)} className="creator-post__identity" aria-label={`Visit ${post.displayName} profile`}>
                        <span className="creator-post__mark" aria-hidden="true">{creator?.imagePresent ? <img src={creatorImageUrl(post.handle)} alt="" loading="lazy" /> : post.displayName.slice(0, 1)}</span>
                        <span><strong>{post.displayName}</strong><small>@{post.handle}</small></span>
                      </a>
                      <time dateTime={post.createdAt}>{relativeDate(post.createdAt)}</time>
                    </header>
                    {post.space && <div className="hub-post-space">
                      <a href={spaceCanonicalUrl(post.space.id)}>
                        {post.space.coverUrl && <img src={post.space.coverUrl} loading="lazy" alt="" onError={(event) => { event.currentTarget.hidden = true; }} />}
                        <span className="hub-post-caption"><strong>{post.space.title} · Revision {post.space.revision}</strong><span>Visit Space ↗</span></span>
                        {post.space.artworkId && <small>Feedback requested · {post.space.artworkTitle || "Untitled work"}</small>}
                      </a>
                      {post.handle === myProfile?.handle && mySpaces.some((space) => space.id === post.space?.id) &&
                        <div className="hub-space-tools"><a href={accountSectionUrl("rooms", location.href, post.space.id, post.id)}>Review in Studio →</a></div>}
                    </div>}
                    <p>{post.body}</p>
                    <footer className="creator-post__actions">
                      <button
                        type="button"
                        className={`creator-post__action creator-post__action--appreciate${post.viewerReacted ? " is-active" : ""}`}
                        aria-label={post.viewerReacted ? "Remove appreciation" : "Appreciate this post"}
                        aria-pressed={Boolean(post.viewerReacted)}
                        disabled={sending[post.id]} onClick={() => void engage(post, "reaction")}
                      ><HubIcon name="heart" /><b>{post.reactionCount ?? 0}</b></button>
                      <button type="button" className="creator-post__action" aria-expanded={activePost === post.id} onClick={() => toggleDiscussion(post)}><HubIcon name="comment" /><b>{post.commentCount ?? 0}</b><span>Discuss</span></button>
                      {post.handle !== myProfile?.handle && <details className="creator-post__overflow"><summary aria-label="More post actions">•••</summary><div><small>Safety and reporting</small><button type="button" onClick={() => openReport(post)}>Report post</button><button type="button" onClick={() => void engage(post, "block")}>Block Creator</button></div></details>}
                    </footer>
                    {activePost === post.id && <div className="creator-post__discussion" tabIndex={-1}>
                      {replyTargets[post.id] ? <div className="creator-post__reply-context">
                        <span>Replying to <strong>@{replyTargets[post.id]!.handle}</strong></span>
                        <button type="button" onClick={() => setReplyTargets((current) => ({ ...current, [post.id]: undefined }))}>Cancel</button>
                      </div> : null}
                      <form onSubmit={(event) => { event.preventDefault(); void engage(post, "comment"); }}>
                        <label style={{ position: "relative" }}>
                          <span className="visually-hidden">Comment on this post</span>
                          <textarea
                            ref={(element) => { commentInputs.current[post.id] = element; }}
                            rows={2}
                            maxLength={280}
                            value={commentDrafts[post.id] ?? ""}
                            onChange={(event) => setCommentDrafts((value) => ({ ...value, [post.id]: event.target.value.slice(0, 280) }))}
                            placeholder={replyTargets[post.id] ? `Reply to @${replyTargets[post.id]!.handle}…` : "Add a considered comment…"}
                            disabled={!signedIn || Boolean(post.demo) || sending[post.id]}
                          />
                          <EmojiPicker label="Add emoji to comment" disabled={!signedIn || Boolean(post.demo) || sending[post.id]} onSelect={(emoji) => insertCommentEmoji(post.id, emoji)} />
                        </label>
                        <button type="submit" disabled={!(commentDrafts[post.id] ?? "").trim() || !signedIn || Boolean(post.demo) || sending[post.id]}>Post</button>
                      </form>
                      {commentStatus[post.id] === "loading" ? <p role="status">Loading discussion…</p> : null}
                      {commentStatus[post.id] === "error" ? <p role="alert">Discussion could not load. Close it and retry.</p> : null}
                      {commentStatus[post.id] === "ready" && !(commentsByPost[post.id]?.length) ? <p>Start the conversation.</p> : null}
                      {older[post.id] && <button className="hub-comment-more" type="button" disabled={commentStatus[post.id] === "loading"} onClick={() => void openDiscussion(post, older[post.id])}>Earlier replies</button>}
                      {(commentsByPost[post.id]?.length ?? 0) > 0 ? <ol className="creator-post__comments">
                        {commentsByPost[post.id]!.map((comment) => <li className={comment.parentCommentId ? "is-reply" : ""} key={comment.id} id={`hub-comment-${post.id}-${comment.id}`} tabIndex={-1}>
                          <div>
                            <a href={creatorHref(comment.handle)}><strong>{comment.displayName}</strong><small>@{comment.handle}</small></a>
                            <time dateTime={comment.createdAt}>{relativeDate(comment.createdAt)}</time>
                          </div>
                          {comment.replyToHandle ? <small>Replying to @{comment.replyToHandle}</small> : null}
                          <p>{comment.body}</p>
                          <div className="hub-comment-actions">
                            <button type="button" disabled={!signedIn || Boolean(post.demo) || sending[post.id]} aria-label={`Reply to @${comment.handle}`} onClick={() => beginReply(post.id, comment)}>Reply</button>
                            {comment.handle !== myProfile?.handle && !post.demo && <button type="button" aria-label={`Report comment by @${comment.handle}`} onClick={() => openReport(post, comment)}>Report comment</button>}
                          </div>
                        </li>)}
                      </ol> : null}
                    </div>}
                    {postActions[post.id] && <small className="creator-post__notice" aria-live="polite">{postActions[post.id]}</small>}
                  </article>
                  );
                }) : <div className="creator-hub__empty creator-hub__empty--feed"><HubIcon name="feed" /><h3>{homeStatus === "error" ? "Feed connection paused." : homeStatus === "loading" ? "Loading your circle…" : "Your feed starts with real work."}</h3><p>{homeStatus === "error" ? "Your work is safe. Retry the live community feed." : signedIn ? "Follow a public Creator or publish a studio note. New Spaces and notes will appear here." : "Sign in, follow a Creator and return when their work changes."}</p>{homeStatus === "error" ? <button type="button" onClick={() => setProfileRefresh((value) => value + 1)}>Retry feed →</button> : <a href="/creators">Find Creators →</a>}</div>}
              </div>
              <aside className="creator-hub__rail"><p className="eyebrow">Following</p><h3>{home?.following.length ? "Your circle" : "Build your circle"}</h3>{home?.following.length ? <div className="creator-hub__following" aria-label="Creators you follow">{home.following.map((creator) => <a key={creator.handle} href={creatorHref(creator.handle)}><span><CreatorMark creator={creator} /></span><div><strong>{creator.displayName}</strong><small>@{creator.handle}</small></div><b>→</b></a>)}</div> : <p>Follow a public Creator and their newest notes and Spaces will collect here.</p>}<a href="/creators">Find Creators <span>↗</span></a></aside>
            </div>
          </section>

          <section className="creator-hub__work" aria-labelledby="creator-spaces-title">
            <div className="creator-hub__work-main">
              <div className="creator-hub__compact-heading"><div><p className="eyebrow">{home?.updates.length ? "From your circle" : "Discover"}</p><h2 id="creator-spaces-title">{home?.updates.length ? "New from artists you follow" : "Public Spaces"}</h2></div></div>
              {featuredSpaces.length ? <div className="creator-hub__space-grid">{featuredSpaces.slice(0, 4).map((space) => (
                <a key={`${space.id}:${space.updatedAt ?? "space"}`} href={spaceCanonicalUrl(space.id)}>
                  <div><SpaceCover src={space.coverUrl} /></div>
                  <small>{space.handle ? `@${space.handle}` : space.creator}</small>
                  <h3>{space.title}</h3><span>Enter Space →</span>
                </a>
              ))}</div> : <div className="creator-hub__empty"><HubIcon name="spaces" /><h3>No public Space update yet.</h3><p>Create, publish and share the first place in this view.</p><a href="/#/create">Create a Space →</a></div>}
            </div>

            <aside className="creator-hub__dashboard-rail">
              <section id="creator-activity" className="creator-hub__notifications" aria-labelledby="creator-activity-title">
                <div><p className="eyebrow" id="creator-activity-title">Alerts</p><div><span>{notificationCount ? `${notificationCount} unread` : "Up to date"}</span>{notificationCount ? <button type="button" onClick={() => void markNotificationsRead("all")}>Mark visible read</button> : null}</div></div>
                {homeStatus === "loading" ? <p role="status">Checking your activity…</p>
                  : homeStatus === "error" ? <p>Alerts could not sync. Retry from the Feed.</p>
                    : !signedIn ? <p>Sign in to see follows, comments and appreciations.</p>
                      : notifications.length ? notifications.map((notification) => {
                        const action = notification.kind === "follow" ? " followed you" : notification.kind === "comment" ? notification.reply ? " replied to your comment" : " commented on your studio note" : " appreciated your studio note";
                        const actorLabel = notification.actorHandle === myProfile?.handle ? "You" : notification.actorDisplayName;
                        const content = <><strong>{actorLabel}</strong><span>{action}</span>{notification.bodyPreview ? <small>“{notification.bodyPreview}”</small> : null}<time dateTime={notification.createdAt}>{relativeDate(notification.createdAt)}</time></>;
                        return creatorNotificationPostAnchor(notification)
                          ? <button type="button" className={notification.read ? "" : "is-unread"} key={notification.id} onClick={() => void openPostNotification(notification)} aria-label={`${notification.read ? "" : "Unread, "}${actorLabel}${action}, open affected studio note, ${relativeDate(notification.createdAt)}`}>{content}</button>
                          : <button type="button" className={notification.read ? "" : "is-unread"} key={notification.id} onClick={() => void openFollowNotification(notification)} aria-label={`${notification.read ? "" : "Unread, "}${actorLabel}${action}, open Creator profile, ${relativeDate(notification.createdAt)}`}>{content}</button>;
                      })
                        : <p>No alerts yet. New follows, comments and appreciations will appear here.</p>}
                {notificationNotice ? <small className="creator-hub__notification-notice" role="status">{notificationNotice}</small> : null}
              </section>

              <section id="creator-spaces" aria-labelledby="my-spaces-title">
                <div><p className="eyebrow" id="my-spaces-title">My Spaces</p><a href={accountOverviewUrl}>View all →</a></div>
                {roomNotice && <p role="status">{roomNotice}</p>}
                {launch.space && !mySpacesStatus && signedIn && !mySpaces.some((item) => item.id === launch.space) && <p role="status">This Space is not available in your account.</p>}
                {visibleMySpaces.length ? <div className="creator-hub__my-spaces">{visibleMySpaces.map((space) => (
                  <HubRoom key={`${space.id}:${space.revision}:${space.visibility}:${space.creatorProfileListed}`} room={space}
                    profilePublic={profilePublic} uid={sessionUid}
                    onChange={() => { setRoomNotice("Space settings saved. Refreshing…"); setProfileRefresh((n) => n + 1); }}
                    onCompose={() => prepareShare(space)}
                  />
                ))}</div> : <p>{mySpacesStatus === "error" ? "Spaces could not sync. Retry from your Account." : mySpacesStatus === "loading" ? "Syncing your Spaces…" : signedIn ? "Published Spaces from this account appear here." : "Sign in to return to your published Spaces."}</p>}
                {mySpaces.length > 4 && <button className="hub-comment-more" type="button" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${mySpaces.length} Spaces`}</button>}
                {mySpacesStatus === "error" && <button className="hub-comment-more" type="button" onClick={() => setProfileRefresh((n) => n + 1)}>Retry Spaces</button>}
                {isVerifiedAccount(session) && (
                  <Suspense fallback={null}>
                    <PrivateRoomPlans key={sessionUid} uid={sessionUid} compact />
                  </Suspense>
                )}
              </section>

              <section className="creator-hub__profile-card" id="creator-profile" aria-labelledby="creator-profile-title">
                <div><p className="eyebrow" id="creator-profile-title">Creator identity</p><span className={profilePublic ? "is-live" : ""}>{profilePublic ? "✓ Live" : profileStatus === "loading" ? "Syncing" : profileStatus === "error" ? "Sync paused" : signedIn ? "Private" : "Signed out"}</span></div>
                {signedIn && profilePublic ? <>
                  <div className="creator-hub__my-identity"><span><CreatorMark creator={myProfile} /></span><div><h3>{myProfile.displayName}</h3><p>@{myProfile.handle}</p></div></div>
                  {myProfile.bio && <p>{myProfile.bio}</p>}
                  <nav><a href={creatorHref(myProfile.handle)}>Open public profile <b>↗</b></a><a href={profileSettingsUrl}>Edit profile <b>→</b></a></nav>
                </> : profileStatus === "loading" ? <p>Syncing the Creator identity attached to this account…</p> : profileStatus === "error" ? <><p>{profileNotice}</p><button className="creator-hub__primary-action" type="button" onClick={() => setProfileRefresh((value) => value + 1)}>Retry profile sync <span>→</span></button></> : signedIn ? <>
                  <h3>Introduce your practice.</h3><p>One public profile connects your Spaces, studio notes and follows.</p>
                  <a className="creator-hub__primary-action" href={profileSettingsUrl}>Review public profile →</a>
                  {profileNotice && <small className="creator-hub__profile-notice" aria-live="polite">{profileNotice}</small>}
                </> : <><h3>Bring your practice into the Hub.</h3><p>Sign in to publish notes, follow Creators and keep your work close.</p><a className="creator-hub__primary-action" href="/#/account">Sign in or create account <span>→</span></a></>}
              </section>
            </aside>
          </section>
          </>}
        </div>
      </div>
      {reportPost ? <CreatorReportDialog creator={reportComment?.handle ?? reportPost.handle} comment={reportComment?.body} busy={reportBusy} error={reportError} onClose={closeReport} onSubmit={(reason) => void submitReport(reason)} /> : null}
    </main>
  );
}
