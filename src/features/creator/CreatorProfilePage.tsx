import { useEffect, useMemo, useState } from "react";
import { useSavedSpaces } from "./savedSpaces";
import { Logo } from "../../components/Logo";
import { SpaceShareMenu } from "../../components/SpaceShareMenu";
import { AccountButton } from "../account/AccountDialog";
import { accountSectionUrl } from "../account/accountPresentation";
import {
  creatorProfileUrl,
  creatorCoverUrl,
  creatorImageUrl,
  loadPublicCreatorProfile,
  manageCreatorFollow,
  type CreatorFollowState,
  type PublicCreatorPayload,
} from "../../services/creatorProfile";
import type { AccountSession } from "../../services/accountTypes";
import { spaceCanonicalUrl } from "../../services/spaceRoutes";
import { trackTelemetry } from "../../services/telemetry";
import {
  applyPageMetadata,
  publicCreatorMetadataPolicy,
  unavailableCreatorMetadataPolicy,
} from "../../services/pageMetadata";
import { demoCreatorPayload } from "./demoCreators";
import "./creatorProfile.css";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; payload: PublicCreatorPayload }
  | { status: "not-found" }
  | { status: "error" };

type CreatorProfilePageProps = {
  handle: string;
  embedded?: boolean;
  hubSession?: AccountSession | null;
  onRequireAccount?: () => void;
};

export default function CreatorProfilePage({
  handle,
  embedded = false,
  hubSession,
  onRequireAccount,
}: CreatorProfilePageProps) {
  const [deliveredState] = useState(() => {
    const deliveredCanonical = document
      .querySelector<HTMLLinkElement>('link[rel="canonical"]')
      ?.href;
    return {
      handle,
      value: deliveredCanonical
      && new URL(deliveredCanonical, window.location.href).pathname === new URL(creatorProfileUrl(handle)).pathname
        ? document.querySelector('meta[name="lieuva:creator-state"]')?.getAttribute("content")
        : undefined,
    };
  });
  const serverState = deliveredState.handle === handle ? deliveredState.value : undefined;
  const demoPayload = useMemo(() => demoCreatorPayload(handle), [handle]);
  const [remoteState, setRemoteState] = useState<{ handle: string; value: LoadState }>(() => ({
    handle,
    value: serverState === "unavailable" ? { status: "not-found" } : { status: "loading" },
  }));
  const state = useMemo<LoadState>(() => demoPayload
    ? { status: "ready", payload: demoPayload }
    : remoteState.handle === handle
      ? remoteState.value
      : { status: "loading" }, [demoPayload, handle, remoteState]);
  const [attempt, setAttempt] = useState(0);
  const [accountOpen, setAccountOpen] = useState(false);
  const [localSession, setLocalSession] = useState<AccountSession | null>(null);
  const [follow, setFollow] = useState<{ key: string; state?: CreatorFollowState; error?: string }>();
  const [followAttempt, setFollowAttempt] = useState(0);
  const [followBusy, setFollowBusy] = useState(false);
  const session = embedded ? hubSession ?? null : localSession;
  const viewer = session && !session.isAnonymous ? session.uid : "";
  const saved = useSavedSpaces(viewer);
  const followKey = `${viewer}/${handle}`;
  const followState = follow?.key === followKey ? follow.state : undefined;
  const followError = follow?.key === followKey ? follow.error : undefined;
  const fromSearch = window.history.state?.fromCreatorDirectory === true;

  useEffect(() => {
    if (serverState === "unavailable" || demoPayload) return;
    const controller = new AbortController();
    void loadPublicCreatorProfile(handle, controller.signal)
      .then((payload) => !controller.signal.aborted && setRemoteState({
        handle,
        value: payload ? { status: "ready", payload } : { status: "not-found" },
      }))
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setRemoteState({ handle, value: { status: "error" } });
      });
    return () => controller.abort();
  }, [attempt, demoPayload, handle, serverState]);

  const profile = state.status === "ready" ? state.payload.profile : null;
  const spaces = state.status === "ready" ? [...state.payload.spaces].sort((a, b) =>
    (Date.parse(b.updatedAt ?? "") || 0) - (Date.parse(a.updatedAt ?? "") || 0)) : [];
  const posts = state.status === "ready" ? state.payload.posts ?? [] : [];
  const featuredSpace = spaces[0];
  useEffect(() => {
    if (!profile || profile.demo || !viewer) return;
    let active = true;
    void manageCreatorFollow(profile.handle, "status")
      .then((result) => { if (active) setFollow({ key: followKey, state: result }); })
      .catch(() => { if (active) setFollow({ key: followKey, error: "Couldn’t load your follow status." }); });
    return () => { active = false; };
  }, [profile, viewer, followAttempt, followKey]);
  useEffect(() => {
    if (state.status === "ready") {
      trackTelemetry("creator_profile_viewed", { outcome: "ready" });
      applyPageMetadata(publicCreatorMetadataPolicy(
        state.payload.profile,
        state.payload.spaces[0]?.coverUrl,
        state.payload.indexEligible,
      ));
      return;
    }
    // Preserve matching server metadata while its payload loads or a transient
    // request fails. Client navigation and a confirmed 404 still fail closed.
    if (serverState === "public" && state.status !== "not-found") return;
    applyPageMetadata(unavailableCreatorMetadataPolicy());
  }, [serverState, state]);
  const initials = useMemo(() => profile?.displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() ?? "L", [profile?.displayName]);

  const StateRoot = embedded ? "section" : "main";
  if (state.status === "loading") return <StateRoot className={`creator-profile-state${embedded ? " creator-profile-state--embedded" : ""}`} role="status">Preparing Creator profile…</StateRoot>;
  if (state.status === "error") return (
    <StateRoot className={`creator-profile-state creator-profile-state--error${embedded ? " creator-profile-state--embedded" : ""}`}>
      {!embedded ? <Logo dark /> : null}
      <p className="eyebrow">Connection interrupted</p>
      <h1>Profile unavailable.</h1>
      <p>The public profile may still be live. Try again.</p>
      <button type="button" onClick={() => {
        setRemoteState({ handle, value: { status: "loading" } });
        setAttempt((value) => value + 1);
      }}>Try again</button>
    </StateRoot>
  );
  if (state.status === "not-found" || !profile) return (
    <StateRoot className={`creator-profile-state${embedded ? " creator-profile-state--embedded" : ""}`}>
      {!embedded ? <Logo dark /> : null}
      <p className="eyebrow">Private or unavailable</p>
      <h1>This Creator profile isn’t public.</h1>
      <p>Nothing private is shown here.</p>
      {fromSearch ? <button type="button" onClick={() => window.history.back()}>Back to results</button>
        : <a href="/creators">Return to Creator directory</a>}
    </StateRoot>
  );

  const Root = embedded ? "section" : "main";
  return (
    <Root className={`creator-profile creator-profile--${profile.profileTone}${embedded ? " creator-profile--embedded" : ""}`}>
      {!embedded ? <header className="creator-profile__nav">
        <Logo dark />
        <nav aria-label="LIEUVA navigation">
          <a href="/">LIEUVA home</a>
          <a className="is-active" href="/creator-hub">Creator Hub</a>
          <a href="/?explore=spaces">Explore Spaces</a>
        </nav>
        <div className="creator-profile__nav-actions">
          <SpaceShareMenu
            compact
            url={creatorProfileUrl(profile.handle)}
            title={profile.displayName}
            creator={profile.displayName}
            visibility="public"
            source="creator_profile"
            subject="Creator profile"
          />
          <AccountButton light open={accountOpen} onOpenChange={setAccountOpen} onSessionChange={(next) => { setLocalSession(next); if (!next || next.isAnonymous) setFollow(undefined); }} />
        </div>
      </header> : (
        <header className="creator-profile__embedded-toolbar">
          {fromSearch
            ? <button type="button" onClick={() => window.history.back()}><span aria-hidden="true">←</span> Back to results</button>
            : <a href="/creators"><span aria-hidden="true">←</span> All Creators</a>}
          <SpaceShareMenu
            compact
            url={creatorProfileUrl(profile.handle)}
            title={profile.displayName}
            creator={profile.displayName}
            visibility="public"
            source="creator_profile"
            subject="Creator profile"
          />
        </header>
      )}
      <section className="creator-profile__hero" aria-labelledby="creator-profile-title">
        {profile.coverPresent && (
          <div className="creator-profile__title-cover">
            <img src={creatorCoverUrl(profile.handle, profile.updatedAt)} alt="" decoding="async" fetchPriority="high" />
            <span aria-hidden="true">@{profile.handle}</span>
          </div>
        )}
        <div className="creator-profile__identity">
          <div className="creator-profile__mark" aria-hidden="true">
            {profile.imagePresent
              ? <img src={creatorImageUrl(profile.handle)} alt="" />
              : initials}
          </div>
          <p className="eyebrow"><span aria-hidden="true" /> LIEUVA Creator</p>
          <h1 id="creator-profile-title">{profile.displayName}</h1>
          <p className="creator-profile__handle">@{profile.handle}</p>
          {profile.bio && <p className={`creator-profile__bio creator-profile__bio--${profile.bioFont}`}>{profile.bio}</p>}
          <div className="creator-profile__social">
            {!profile.demo && !followState?.isSelf && (
              <button
                type="button"
                className={followState?.following ? "is-following" : ""}
                aria-pressed={Boolean(followState?.following)}
                disabled={followBusy || (Boolean(viewer) && !followState?.canFollow)}
                onClick={() => {
                  if (!session || session.isAnonymous) {
                    if (embedded) onRequireAccount?.();
                    else setAccountOpen(true);
                    return;
                  }
                  if (!followState?.canFollow) return;
                  setFollowBusy(true);
                  void manageCreatorFollow(profile.handle, followState.following ? "unfollow" : "follow")
                    .then((result) => setFollow({ key: followKey, state: result }))
                    .catch(() => setFollow({ key: followKey, error: "Change not confirmed. Check your follow status." }))
                    .finally(() => setFollowBusy(false));
                }}
              >
                {followBusy ? "Updating…" : viewer && !followState && !followError ? "Checking…" : followState?.following ? "Unfollow" : "Follow"}
              </button>
            )}
            {!profile.demo && session && !session.isAnonymous && followState?.canFollow === false && !followState.isSelf && (
              followState.blocked ? <small>This connection is unavailable.</small>
                : <a href={accountSectionUrl("creator", window.location.href)}>Review your public profile to follow</a>
            )}
            {viewer && featuredSpace && !profile.demo && <button type="button"
              aria-pressed={saved.ids.includes(featuredSpace.id)}
              onClick={() => saved.change(featuredSpace.id, !saved.ids.includes(featuredSpace.id))}>
              {saved.ids.includes(featuredSpace.id) ? "Remove saved link" : "Save featured Space"}
            </button>}
            {saved.error && <small role="alert">{saved.error}</small>}
            {followError && <><small role="alert">{followError}</small>
              <button type="button" onClick={() => { setFollow(undefined); setFollowAttempt((value) => value + 1); }}>Check again</button></>}
            {followState?.isSelf && <a href={accountSectionUrl("creator", window.location.href)}>Edit my profile</a>}
            {profile.demo && <small>Demo profile · editorial preview</small>}
          </div>
          {profile.links.length > 0 && (
            <nav className="creator-profile__links" aria-label={`${profile.displayName} links`}>
              {profile.links.map((link) => (
                <a key={`${link.label}:${link.url}`} href={link.url} target="_blank" rel="noopener noreferrer ugc nofollow">
                  {link.label} <span aria-hidden="true">↗</span>
                </a>
              ))}
            </nav>
          )}
          <dl className="creator-profile__facts" aria-label={`${profile.displayName} profile overview`}>
            <div><dt>Public Spaces</dt><dd>{spaces.length}</dd></div>
            <div><dt>Hub notes</dt><dd>{posts.length}</dd></div>
            <div><dt>Followers</dt><dd>{followState?.followerCount ?? profile.followerCount ?? 0}</dd></div>
          </dl>
        </div>
        {featuredSpace ? (
          <a className="creator-profile__featured-space" href={spaceCanonicalUrl(featuredSpace.id)}>
            <div className="creator-profile__featured-media">
              {featuredSpace.coverUrl
                ? <img src={featuredSpace.coverUrl} alt="" decoding="async" fetchPriority="high" />
                : <span aria-hidden="true">01</span>}
            </div>
            <div className="creator-profile__featured-copy">
              <p><span>Featured Space</span><small>01 / {String(spaces.length).padStart(2, "0")}</small></p>
              <h2>{featuredSpace.title}</h2>
              <span>Enter immersive Space <b aria-hidden="true">↗</b></span>
            </div>
          </a>
        ) : (
          <div className="creator-profile__featured-space creator-profile__featured-space--empty">
            <div className="creator-profile__featured-media" aria-hidden="true"><span>00</span></div>
            <div className="creator-profile__featured-copy"><p><span>Public portfolio</span></p><h2>Space in progress.</h2><span>No active public Spaces yet</span></div>
          </div>
        )}
      </section>
      <section className="creator-profile__portfolio" aria-labelledby="creator-spaces-title">
        <div className="creator-profile__section-heading">
          <div><p className="eyebrow">Public portfolio</p><h2 id="creator-spaces-title">Spaces on this profile.</h2></div>
          <p>Immersive work published by {profile.displayName}. Enter each Space directly in your browser.</p>
          <span>{String(spaces.length).padStart(2, "0")}</span>
        </div>
        {spaces.length ? (
          <div className="creator-profile__grid">
            {spaces.map((space, index) => (
              <article key={space.id} className="creator-space-card">
              <a href={spaceCanonicalUrl(space.id)}>
                <div className="creator-space-card__cover">
                  {space.coverUrl
                    ? <img src={space.coverUrl} alt="" loading={index > 0 ? "lazy" : "eager"} decoding="async" />
                    : <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>}
                </div>
                <div><small>{String(index + 1).padStart(2, "0")} · Immersive Space</small><h3>{space.title}</h3><span>Enter <b aria-hidden="true">↗</b></span></div>
              </a>
              {viewer && !profile.demo && <button type="button" className="creator-space-card__save"
                aria-pressed={saved.ids.includes(space.id)}
                aria-label={`Save ${space.title} on this device`}
                onClick={() => saved.change(space.id, !saved.ids.includes(space.id))}>
                {saved.ids.includes(space.id) ? "Saved on this device" : "Save on this device"}
              </button>}
              </article>
            ))}
          </div>
        ) : (
          <p className="creator-profile__empty">No active public Spaces yet.</p>
        )}
      </section>
      {posts.length ? (
        <section className="creator-profile__posts" aria-labelledby="creator-posts-title">
          <div className="creator-profile__section-heading">
            <div><p className="eyebrow">From the practice</p><h2 id="creator-posts-title">Hub notes.</h2></div>
            <p>Process, changes and ideas shared with the LIEUVA Creator community.</p>
            <span>{String(posts.length).padStart(2, "0")}</span>
          </div>
          <div className="creator-profile__post-list">
            {posts.map((post) => (
              <article key={post.id}>
                <div><span>@{post.handle}</span><time dateTime={post.createdAt}>{new Date(post.createdAt).toLocaleDateString("en", { day: "2-digit", month: "short", year: "numeric" })}</time></div>
                <p>{post.body}</p>
                {post.space && (
                  <a className="creator-profile__post-space" href={spaceCanonicalUrl(post.space.id)}>
                    {post.space.coverUrl && <img src={post.space.coverUrl} loading="lazy" decoding="async" alt="" />}
                    <span><strong>{post.space.artworkTitle ?? post.space.title}</strong>
                      <small>{post.space.artworkTitle ? `${post.space.title} · ` : ""}Revision {post.space.revision} · Visit Space ↗</small>
                    </span>
                  </a>
                )}
                <small>{post.demo ? "Demo profile · editorial preview" : "Hub note"}</small>
              </article>
            ))}
          </div>
        </section>
      ) : null}
      {!embedded ? <footer className="creator-profile__footer"><div><Logo /><p>Immersive Spaces, published in the browser.</p></div><nav aria-label="Creator profile footer"><a href="/creator-hub">Creator Hub →</a><a href="/creators">Creator directory →</a><a href="/?explore=spaces">Explore Spaces →</a><a href="/#/create">Create a Space →</a></nav></footer> : null}
    </Root>
  );
}
