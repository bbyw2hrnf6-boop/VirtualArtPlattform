import { SpaceLoading } from "./components/SpaceLoading";
import { StoryPoster } from "./features/landing/StoryPoster";
import { ShowcaseCollection, ThreeWorldsButton } from "./features/landing/ShowcaseCollection";
import { consumeStudioHandoff } from './services/studioHandoff';
import { MobileStudioTools } from './features/gallery/editor/MobileStudioTools';
import { STUDIO_TOOL_LABELS, type StudioTool } from './features/gallery/editor/mobileStudioToolsModel';
import { FinishPalette } from "./features/gallery/editor/FinishPalette";
import { catalogObject, CEILING_OPTIONS, DECOR_CATALOG, FLOOR_OPTIONS, LIGHTING_OPTIONS, WALL_OPTIONS } from "./features/gallery/designCatalog";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { Logo } from "./components/Logo";
import { SpaceShareMenu } from "./components/SpaceShareMenu";
import { FullscreenButton } from "./components/FullscreenButton";
import { PRODUCT_BRAND } from "./config/brand";
import { TEMPLATES, getTemplate } from "./features/gallery/templates";
import type { CurationStyle, CurationScope, CurationReport } from "./features/gallery/autoCurator";
import {
  type Artwork,
  type DecorId,
  type DecorPlacement,
  type GalleryDraft,
  type TemplateId,
  type WallId,
  isShortGalleryWall,
} from "./features/gallery/types";
import {
  ARTWORK_FRAME_OPTIONS,
  ARTWORK_MAT_OPTIONS,
  artworkPresentationMetrics,
} from "./features/gallery/artworkPresentation";
import { createGalleryDraft } from "./features/gallery/editor/draftDefaults";
import { galleryDraftSignature } from "./features/account/projectWorkspace";
import { createDemoCollectionDraft } from "./features/gallery/editor/demoCollection";
import type { GallerySceneCapture } from "./features/gallery/GalleryScene";
import {
  DEFAULT_ARTWORK_EYE_LINE_METRES,
  PLACEMENT_GRID_STEP_METRES,
  artworkHorizontalBounds,
  artworkSize,
  distributeArtworksOnWall,
  findAvailableArtworkPlacement,
  findAvailableDecorPlacement,
  galleryWalls,
  updateArtworkPlacement,
  updateDecorPlacement,
  validateArtworkPlacement,
} from "./features/gallery/editor/placementValidation";
import {
  reviewGalleryForPublish,
  type PublishReviewIssue,
} from "./features/gallery/editor/publishReview";
import {
  publishStatusReducer,
  type PublishStatus,
} from "./features/gallery/editor/publishState";
import { useDraftHistory } from "./features/gallery/editor/useDraftHistory";
import {
  createGalleryProjectId,
  deleteGalleryDraft,
  listGalleryDrafts,
  loadGalleryDraft,
  saveGalleryDraft,
  type StoredGalleryDraft,
} from "./services/draftStorage";
import {
  GalleryAccessDeniedError,
  galleryRepository,
  type GalleryRecord,
} from "./services/galleryRepository";
import { galleryShareUrl } from "./services/galleryShareUrl";
import { firebaseActionErrorMessage } from "./services/firebaseActionError";
import {
  applicationRootUrl,
  creatorCanonicalUrl,
  creatorExperienceNavigationPath,
  hashApplicationUrl,
  legacyCreatorHubRedirectPath,
  matchCreatorRoute,
  matchSpaceRoute,
  exploreSpacesUrl,
  spaceCanonicalUrl,
} from "./services/spaceRoutes";
import { useDialogFocus } from "./hooks/useDialogFocus";
import { accountSectionUrl } from "./features/account/accountPresentation";
import { AccountButton, AccountPage } from "./features/account/AccountDialog";
import { CreatorAttributionLink } from "./features/creator/CreatorAttributionLink";
import {
  creatorImageUrl,
  loadPublicCreatorDirectory,
  type PublicCreatorDirectoryEntry,
} from "./services/creatorProfile";
import { searchPublicDirectory } from "./services/publicDirectorySearch";
import {
  duplicateArtwork,
  initialPublicationOptions,
  previousArtworkStates,
  reviewStillCurrent,
  saveStudioCopy,
  studioHubNavigation,
  studioProjectRoute,
} from "./features/gallery/editor/studioWorkflow";
import "./features/gallery/editor/studioWorkflow.css";
import type { AccountSession } from "./services/accountTypes";
import { usesCompactInteractionLayout } from "./utils/mobileLayout";
import { isVerifiedAccount } from "./services/accountTypes";
import { imageFromFile } from "./services/imagePreparation";
import {
  visibilityLabel,
  type GalleryEditTarget,
  type GalleryVisibility,
} from "./services/galleryAccess";
import {
  classifyTelemetryError,
  getTelemetryConsent,
  setTelemetryConsent,
  trackTelemetry,
  type TelemetryConsent,
} from "./services/telemetry";
import {
  applyPageMetadata,
  pageMetadataPolicy,
  publishedSpaceMetadataPolicy,
} from "./services/pageMetadata";
import { guestExploreDeadline, isDiscoverEligible, isPublicSpaceIndexEligible } from "./services/discoverEligibility";
import { adminNavigationPath, matchAdminRoute, type AdminView } from "./services/adminRoutes";
import {
  ArtworkDirectory,
  ArtworkInfoCard,
  MovementHint,
  VisitorEntryChoice,
  type ArtworkFocus,
  type DirectoryArtwork,
  type ViewMode,
} from "./features/gallery/ViewerExperience";
import { useViewerSceneUnavailable } from "./features/gallery/useViewerSceneUnavailable";

const GalleryScene = lazy(() =>
  import("./features/gallery/GalleryScene").then((module) => ({
    default: module.GalleryScene,
  })),
);
const ScannedRoomTools = lazy(() => import("./features/gallery/editor/ScannedRoomTools"));
const ForestPage = lazy(() => import("./features/showcase/ForestPage"));
const ObsidianPage = lazy(() => import("./features/showcase/ObsidianPage"));
const DannyDemoPage = lazy(() => import("./features/demo/DannyDemoPage"));
const ScrollGalleryStory = lazy(() =>
  import("./features/landing/ScrollGalleryStory").then((module) => ({
    default: module.ScrollGalleryStory,
  })),
);
const PitchSections = lazy(() =>
  import("./features/landing/ImmediateLandingSections").then((module) => ({
    default: module.PitchSections,
  })),
);
const ExploreSpacesMenu = lazy(() =>
  import("./features/landing/ImmediateLandingSections").then((module) => ({
    default: module.ExploreSpacesMenu,
  })),
);
const AuthActionPage = lazy(() => import("./features/account/AuthActionPage"));
const CreatorHubPage = lazy(() => import("./features/creator/CreatorHubPage"));
const AdminConsole = lazy(() => import("./features/admin/AdminConsole"));

type Route = {
  page: "home" | "forest-fold-house" | "sculpture-pavilion" | "obsidian" | "create" | "demo" | "gallery" | "creator" | "creators" | "creator-hub" | "data" | "auth-action" | "account" | "admin" | "space-not-found";
  id?: string;
  handle?: string;
  template?: TemplateId;
  demoArt?: boolean;
  projectId?: string;
  legacySpace?: boolean;
  hubView?: "home" | "settings";
  adminView?: AdminView;
};
type GalleryLoadState =
  | { status: "loading" }
  | { status: "ready"; gallery: GalleryRecord }
  | { status: "not-found" }
  | { status: "access-denied" }
  | { status: "error" };
const MAX_DECOR_OBJECTS = 8;
const decorName = (id: DecorId) =>
  DECOR_CATALOG.find((item) => item.id === id)?.name ?? id.replaceAll("-", " ");

const routeFromLocation = (): Route => {
  const adminRoute = matchAdminRoute(location.pathname);
  if (adminRoute) return "view" in adminRoute
    ? { page: "admin", adminView: adminRoute.view }
    : { page: "space-not-found" };
  const actionMode = new URLSearchParams(location.search).get("mode");
  if (actionMode) return { page: "auth-action" };
  const spaceRoute = matchSpaceRoute(location.pathname, location.hash);
  if (spaceRoute?.kind === "malformed") return { page: "space-not-found" };
  if (spaceRoute?.kind === "space")
    return {
      page: "gallery",
      id: spaceRoute.id,
      legacySpace: spaceRoute.legacy,
    };
  const creatorRoute = matchCreatorRoute(location.pathname);
  if (creatorRoute?.kind === "malformed") return { page: "space-not-found" };
  if (creatorRoute?.kind === "creator")
    return { page: "creator", handle: creatorRoute.handle };
  if (creatorRoute?.kind === "directory") {
    return legacyCreatorHubRedirectPath(location.pathname, location.hash)
      ? { page: "creator-hub" }
      : { page: "creators" };
  }
  if (creatorRoute?.kind === "hub") return { page: "creator-hub", hubView: "home" };
  if (creatorRoute?.kind === "settings") return { page: "creator-hub", hubView: "settings" };
  const hash = location.hash.replace(/^#/, "");
  if (hash === "/create") return { page: "create" };
  const project = studioProjectRoute(hash);
  if (project) return { page: "create", ...project };
  if (hash === "/showcase/forest-fold-house") return { page: "forest-fold-house" };
  if (hash === "/showcase/sculpture-pavilion") return { page: "sculpture-pavilion" };
  if (hash === "/showcase/obsidian") return { page: "obsidian" };
  if (hash === "/demo") return { page: "demo" };
  if (hash === "/data") return { page: "data" };
  if (hash === "/account") return { page: "account" };
  return { page: "home" };
};
const navigate = (path: string) => {
  const adminTarget = adminNavigationPath(path, location.href);
  const creatorTarget = creatorExperienceNavigationPath(path, location.href);
  if (path.startsWith("/spaces/")) {
    const id = path.slice("/spaces/".length);
    const target = spaceCanonicalUrl(id, location.href);
    location.assign(target);
    return;
  } else if (adminTarget) {
    history.pushState(null, "", adminTarget);
  } else if (creatorTarget) {
    history.pushState(null, "", creatorTarget);
  } else {
    const target = hashApplicationUrl(path, location.href);
    if (location.pathname !== new URL(applicationRootUrl(location.href)).pathname) {
      location.assign(target);
      return;
    }
    history.pushState(null, "", target);
  }
  dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
};

const landingNavigate = (
  path: string,
  event: "landing_create_cta_clicked" | "landing_example_entered",
  source: string,
) => {
  trackTelemetry(event, { source });
  navigate(path);
};
const openStudioOverview = () => landingNavigate("/create", "landing_create_cta_clicked", "overview");

function Header({ light = false, choosing = false, onSearch }: { light?: boolean; choosing?: boolean; onSearch?: () => void }) {
  return (
    <header className={`site-header ${light ? "site-header--light" : ""}`}>
      <Logo dark={light} />
      <nav>
        {!onSearch && <span className="preview-status">{PRODUCT_BRAND.previewLabel}</span>}
        {onSearch && <ThreeWorldsButton header />}
        {onSearch && <button className="site-header__search" onClick={onSearch} aria-label="Search public Spaces and Creators" aria-haspopup="dialog">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></svg>
          <span>Search</span>
        </button>}
        <a className="site-header__creators" href="/creator-hub">Creator Hub</a>
        <button className="site-header__demo" onClick={() => landingNavigate("/demo", "landing_example_entered", "header")}>{PRODUCT_BRAND.secondaryCta}</button>
        <AccountButton light={light} />
        {!choosing && <button className="site-header__create" onClick={() => landingNavigate("/create", "landing_create_cta_clicked", "header")}>
          <span className="site-header__create-wide">{PRODUCT_BRAND.primaryCta}</span>
          <span className="site-header__create-compact">Create</span>
          <i>↗</i>
        </button>}
      </nav>
    </header>
  );
}

function BrandHero({ onExplore }: { onExplore: () => void }) {
  return (
    <section className="follow-work" aria-labelledby="brand-hero-title">
      <div className="follow-work__intro">
        <p className="eyebrow">Discover LIEUVA</p>
        <h2 id="brand-hero-title">Follow<br />the work.</h2>
        <p>Visit a show, meet the artist and follow their next exhibition.</p>
        <div className="follow-work__actions">
          <button className="button button--light" type="button" onClick={onExplore} aria-haspopup="dialog">Explore Spaces <span>↗</span></button>
          <a className="text-link" href="/creators">Meet Creators ↗</a>
        </div>
      </div>
      <article className="follow-work__exhibition">
        <a className="follow-work__cover" href="#/demo">
          <img src="./assets/demo/threshold-front-v3.webp" width="1920" height="1080" alt="Enter Threshold" loading="lazy" />
          <span>Featured exhibition</span>
        </a>
        <div className="follow-work__credit">
          <h3>Threshold</h3>
          <a className="text-link" href="#/demo">Enter Space ↗</a>
          <a className="follow-work__artist" href="https://www.dannyhirscharts.com/" target="_blank" rel="noreferrer">Danny Hirsch Arts · Artist ↗</a>
        </div>
      </article>
    </section>
  );
}

function GlobalDirectorySearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [spaces, setSpaces] = useState<GalleryRecord[]>([]);
  const [creators, setCreators] = useState<PublicCreatorDirectoryEntry[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "partial" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const close = useCallback(() => {
    setQuery("");
    setStatus("loading");
    onClose();
  }, [onClose]);
  useDialogFocus(dialog, close, undefined, open, search);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void Promise.allSettled([galleryRepository.discover(), loadPublicCreatorDirectory()])
      .then(([spaceResult, creatorResult]) => {
        if (!active) return;
        setSpaces(spaceResult.status === "fulfilled" ? spaceResult.value : []);
        setCreators(creatorResult.status === "fulfilled" ? creatorResult.value.creators : []);
        setStatus(spaceResult.status === "rejected" && creatorResult.status === "rejected"
          ? "error"
          : spaceResult.status === "rejected" || creatorResult.status === "rejected"
            ? "partial"
            : "ready");
      });
    return () => { active = false; };
  }, [open, attempt]);
  const results = useMemo(() => searchPublicDirectory(spaces, creators, query), [creators, query, spaces]);
  if (!open) return null;
  const searching = query.trim().length > 0;
  return (
    <div className="directory-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div ref={dialog} className="directory-dialog" role="dialog" aria-modal="true" aria-labelledby="directory-dialog-title" tabIndex={-1}>
        <header><div><p className="eyebrow">Public LIEUVA directory</p><h2 id="directory-dialog-title">Find a Space.<br /><em>Meet a Creator.</em></h2></div><button onClick={close} aria-label="Close search">×</button></header>
        <label className="directory-dialog__field">
          <span>Search by title, name or @handle</span>
          <input ref={search} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Start typing…" autoComplete="off" />
        </label>
        <p className="directory-dialog__status" role="status">{status === "loading" ? "Opening public directory…" : status === "error" ? "Directory temporarily unavailable." : status === "partial" ? "Some public results are temporarily unavailable." : searching ? `${results.spaces.length} Spaces · ${results.creators.length} Creators` : "Search all public Spaces and Creator profiles."}</p>
        {(status === "error" || status === "partial") && <button className="directory-dialog__retry" onClick={() => {
          search.current?.focus();
          setStatus("loading");
          setAttempt(n => n + 1);
        }}>Try again</button>}
        {searching && (status === "ready" || status === "partial") && <div className="directory-dialog__results">
          <section aria-labelledby="directory-creators-title"><h3 id="directory-creators-title">Creators</h3>{results.creators.map((creator) => <a key={creator.handle} href={creatorCanonicalUrl(creator.handle, location.href)}><span>{creator.imagePresent ? <img src={creatorImageUrl(creator.handle)} alt="" /> : creator.displayName[0]}</span><div><strong>{creator.displayName}</strong><small>@{creator.handle} · {creator.followerCount ?? 0} followers</small></div><b>→</b></a>)}</section>
          <section aria-labelledby="directory-spaces-title"><h3 id="directory-spaces-title">Spaces</h3>{results.spaces.map((space) => <a key={space.id} href={spaceCanonicalUrl(space.id, location.href)}><span>{space.title[0]}</span><div><strong>{space.title}</strong><small>{space.artist}</small></div><b>→</b></a>)}</section>
          {status === "ready" && !results.spaces.length && !results.creators.length && <p className="directory-dialog__empty">No public result. Try another title, Creator or @handle.</p>}
        </div>}
      </div>
    </div>
  );
}

function LandingProductProof() {
  const sectionRef = useRef<HTMLElement>(null);
  const tracked = useRef(false);
  useEffect(() => {
    const section = sectionRef.current;
    if (!section || tracked.current) return undefined;
    const record = () => {
      if (tracked.current) return;
      tracked.current = true;
      trackTelemetry("landing_product_proof_engaged", { source: "workflow" });
    };
    if (!("IntersectionObserver" in window)) {
      record();
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.35)) return;
        observer.disconnect();
        record();
      },
      { threshold: 0.35 },
    );
    // The full collection can be more than three screens tall on mobile.
    observer.observe(section.querySelector(".showcase-collection__intro") ?? section);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={sectionRef} className="landing-proof">
      <ShowcaseCollection />
    </section>
  );
}

function DeferredScrollStory() {
  const [ready, setReady] = useState(false);
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  useEffect(() => {
    if (saveData) return;
    const compact = window.matchMedia("(max-width: 900px), (pointer: coarse)").matches;
    const idleWindow = window as Window & {
      requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const reveal = () => setReady(true);
    if (compact) {
      // Give mobile navigation and the exhibition cover the first frame
      // before Three.js parsing and GLB decoding enter the main thread.
      const handle = window.setTimeout(reveal, 900);
      return () => window.clearTimeout(handle);
    }
    if (idleWindow.requestIdleCallback) {
      const handle = idleWindow.requestIdleCallback(reveal, { timeout: 900 });
      return () => idleWindow.cancelIdleCallback?.(handle);
    }
    const handle = window.setTimeout(reveal, 350);
    return () => window.clearTimeout(handle);
  }, [saveData]);
  if (saveData) return <StoryPoster onOpenStudio={openStudioOverview} />;
  const cover = <StoryPoster pending onOpenStudio={openStudioOverview} />;
  return <div className="story-deferred">
    {ready ? <Suspense fallback={cover}><ScrollGalleryStory onOpenStudio={openStudioOverview} /></Suspense> : cover}
  </div>;
}

function Landing() {
  const landingQuery = new URLSearchParams(location.search);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const closeDirectory = useCallback(() => setDirectoryOpen(false), []);
  const [spacesOpen, setSpacesOpen] = useState(
    () => landingQuery.get("explore") === "spaces",
  );
  const focusedSpaceId = landingQuery.get("space") ?? undefined;
  const openSpaces = () => {
    trackTelemetry("discover_viewed", { source: "landing_menu" });
    setSpacesOpen(true);
  };
  return (
    <main className="landing">
      <Header onSearch={() => setDirectoryOpen(true)} />
      <DeferredScrollStory />
      <GlobalDirectorySearch open={directoryOpen} onClose={closeDirectory} />
      <Suspense fallback={null}>
        <ExploreSpacesMenu
          open={spacesOpen}
          onClose={() => setSpacesOpen(false)}
          focusSpaceId={focusedSpaceId}
        />
      </Suspense>
      <LandingProductProof />
      <BrandHero onExplore={openSpaces} />
      <PitchSections />
      <section className="closing">
        <h2>What would you <em>show?</em></h2>
        <button
          className="button button--dark"
          onClick={() => landingNavigate("/create", "landing_create_cta_clicked", "closing")}
        >
          {PRODUCT_BRAND.primaryCta} <span>↗</span>
        </button>
      </section>
      <Footer />
    </main>
  );
}

function Footer() {
  return (
    <footer>
      <Logo />
      <nav aria-label="Product information">
        <a href="/creator-hub">Creator Hub</a>
        <a href="#/data">Data &amp; rights</a>
        <a href="./licenses/FONT-LICENSES.txt">Font licenses</a>
        <a href="#pilot-faq">FAQ</a>
      </nav>
      <span>© 2026 {PRODUCT_BRAND.name}</span>
    </footer>
  );
}

function MvpDataNotice() {
  const [telemetryConsent, setConsent] = useState<TelemetryConsent>(getTelemetryConsent);
  const updateConsent = (consent: TelemetryConsent) => {
    setTelemetryConsent(consent);
    setConsent(consent);
  };
  return (
    <main className="info-page">
      <Header light />
      <article>
        <p className="eyebrow">{PRODUCT_BRAND.name} preview · Data and rights notice</p>
        <h1>
          Know before
          <br />
          <em>you upload.</em>
        </h1>
        <p className="info-lead">
          {PRODUCT_BRAND.name} is an early-access publishing product. Core creation,
          publishing and account controls are operational, while complete contractual
          terms, named controller details and service guarantees remain in progress.
          This notice does not replace a complete privacy policy or pilot agreement.
        </p>
        <section>
          <h2>What happens to a draft?</h2>
          <p>
            Drafts are autosaved in this browser using IndexedDB so work can
            recover after a refresh. Uploaded images are resized and compressed
            locally before publication. Discarding the draft or clearing site
            data removes that local recovery copy.
          </p>
        </section>
        <section>
          <h2>What happens when you publish?</h2>
          <p>
            Space metadata and access roles are stored in Cloud Firestore;
            compressed artwork and covers are stored in Firebase Storage.
            You can publish a public Space as a guest using a browser-bound
            Firebase anonymous identity. No public profile is created. Guest
            Spaces may request seven days in Explore, subject to review;
            the direct link remains available until the displayed hosting expiry
            (currently a 365-day preview). Create and verify an account in the same
            browser to keep control before signing out or clearing site data.
            Verified accounts can also choose unlisted or private access.
          </p>
        </section>
        <section>
          <h2>Rights and confidentiality</h2>
          <p>
            Only upload artwork and text you are allowed to share. Private
            access reduces discoverability but is not yet a contractual
            confidential-data service. Eligible public Spaces can appear in
            Explore after publication checks, subject to your placement choices
            and the guest time limit. Public profile visibility is a separate
            account choice. Safety moderation can remove content from discovery.
            Community reporting creates a
            private receipt and auditable case record; blocking is also available.
            Named moderation ownership and guaranteed response times still require
            the pilot operator agreement.
          </p>
        </section>
        <section>
          <h2>Infrastructure and pilots</h2>
          <p>
            Publishing uses Firebase Authentication, Cloud Firestore, and
            Firebase Storage. Google
            documents the service's processing, storage locations, and security
            controls on its{" "}
            <a
              href="https://firebase.google.com/support/privacy/"
              target="_blank"
              rel="noreferrer"
            >
              Firebase privacy and security page
            </a>
            . A production artist, institution, or brand pilot needs named
            controller details, retention choices, rights terms, support, and a
            signed scope before confidential use.
          </p>
        </section>
        <section>
          <h2>Optional product measurement</h2>
          <p>
            LIEUVA can collect anonymous funnel timing, Web Vitals, and 3D readiness signals.
            It never sends Project IDs, titles, creator names, email addresses, artwork text,
            image URLs, or Storage paths. Operational errors remain available without this choice.
          </p>
          <div className="info-actions" role="group" aria-label="Product measurement preference">
            <button className="button button--light" onClick={() => updateConsent("granted")} aria-pressed={telemetryConsent === "granted"}>Allow anonymous measurement</button>
            <button className="text-link" onClick={() => updateConsent("denied")} aria-pressed={telemetryConsent === "denied"}>Keep optional measurement off</button>
          </div>
        </section>
        <section>
          <h2>Optional {PRODUCT_BRAND.name} letters</h2>
          <p>
            Newsletter consent is separate, optional, and unchecked by
            default. If selected, {PRODUCT_BRAND.name} stores the account ID, email address,
            consent time, source, and subscription status in Firestore. One
            welcome edition is queued once per account; later product letters
            require the subscription to remain active. Every letter includes
            an unsubscribe link, and the preference can also be changed under
            Profile &amp; settings without affecting Spaces or account access.
          </p>
        </section>
        <section>
          <h2>Export and account deletion</h2>
          <p>
            Signed-in accounts can download an account-wide JSON record under
            Account → Data &amp; rights. It includes profile and preference data,
            owned-Space manifests, revision and media references, access-role
            summaries, invitations, Creator profile and feed posts, and
            reports submitted from the account, plus
            account-linked drafts on the current browser. The existing single-Space .aura.json export remains a
            separate tool.
          </p>
          <p>
            Permanent account deletion requires a fresh Google or password
            confirmation. It deletes Spaces owned by the account, their
            published Storage files and revisions, profile/avatar, Creator posts,
            submitted report records, invitations, newsletter state, and authentication. Memberships in Spaces owned
            by other people are removed without deleting those Spaces. Local
            drafts linked to the deleted account are cleared only after the
            server confirms completion; unrelated anonymous browser drafts stay.
          </p>
        </section>
        <section>
          <h2>Retention and contact still to be named</h2>
          <p>
            Account deletion is immediate and irreversible in the current
            preview; it does not promise an account-level grace period. Firebase
            or infrastructure backups may follow provider-level retention that
            is not yet stated as a {PRODUCT_BRAND.name} production policy. A named controller,
            postal address, rights-request inbox, backup-retention decision, and
            formal privacy policy are still required before production use.
          </p>
        </section>
        <div className="info-actions">
          <button
            className="button button--dark"
            onClick={() => location.assign(accountSectionUrl("data", location.href))}
          >
            Open account data controls
          </button>
          <button
            className="button button--dark"
            onClick={() => navigate("/create")}
          >
            Return to Studio
          </button>
          <a
            className="text-link"
            href="https://github.com/bbyw2hrnf6-boop/VirtualArtPlattform/blob/main/ASSET_LICENSES.md"
            target="_blank"
            rel="noreferrer"
          >
            Asset provenance
          </a>
        </div>
      </article>
      <Footer />
    </main>
  );
}

// A scan creates a measured Studio draft, never a fourth gallery template ID.
const scanChoice = {
  id: "scan",
  index: "04",
  name: "Scan your room",
  label: "Guided · From photos",
  bestFor: "Capture four walls and the ceiling, then check your 3D model.",
} as const;

function TemplatePicker({
  onChoose,
}: {
  onChoose: (id: TemplateId, projectId: string) => void;
}) {
  const [savedProjects, setSavedProjects] = useState<StoredGalleryDraft[]>([]);
  useEffect(() => {
    let active = true;
    void listGalleryDrafts()
      .then((records) => {
        if (active) setSavedProjects(records);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return (
    <main className="picker">
      <Header light choosing />
      <div className="picker-heading">
        <p className="eyebrow">{PRODUCT_BRAND.previewLabel} · Free now · Step 1 of 3</p>
        <h1>
          Choose your <em>space.</em>
        </h1>
        <p>
          Start with a template or scan your own room. Add your art in Studio.
        </p>
        <button
          type="button"
          className="picker-demo-button"
          onClick={() => navigate("/create/white-cube/demo")}
        >
          <span>Studio demo</span>
          <strong>Try the White Cube with 3 sample works</strong>
          <b>↗</b>
        </button>
      </div>
      <div className="template-grid">
        {[...TEMPLATES, scanChoice].map((template) => {
          const scan = template.id === "scan";
          const projects = savedProjects.filter(
            (project) => (project.draft.scan ? "scan" : project.templateId) === template.id,
          );
          const facts = scan
            ? [["Shape", "Rectangle"], ["Photos", "5 guided"], ["Input", "Camera or files"]]
            : [
                ["Scale", `${template.dimensions[0]} × ${template.dimensions[1]} m`],
                ["Light", template.defaultLighting],
                ["Material", template.materialIdentity.wall],
              ];
          const preview = (
            <>
              <span className="template-number">{template.index}</span>
              <span className="template-preview">
                <img
                  src={scan ? "/assets/templates/scan-room.svg" : `./assets/templates/${template.id}-preview.webp?v=studio-4`}
                  width="1440"
                  height="1000"
                  decoding="async"
                  alt=""
                />
                {projects.length > 0 && (
                  <b className="template-draft-badge">
                    {projects.length} local project{projects.length === 1 ? "" : "s"}
                  </b>
                )}
                <span>{scan ? "Start scan" : "Start project"} ↗</span>
              </span>
            </>
          );
          return (
            <article
              className={`template-card template-card--${template.id}`}
              key={template.id}
            >
              {scan ? (
                <a className="template-card-main" href="/room-lab/?from=create" aria-label="Start scan · Scan your room">
                  {preview}
                </a>
              ) : (
                <button
                  type="button"
                  className="template-card-main"
                  aria-label={`Start project in ${template.name}`}
                  onClick={() => onChoose(template.id, createGalleryProjectId(template.id))}
                >
                  {preview}
                </button>
              )}
              <p>{template.label}</p>
              <h2>{template.name}</h2>
              <small>{template.bestFor}</small>
              <dl className="template-environment-facts">
                {facts.map(([label, value]) => (
                  <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                ))}
              </dl>
              {projects.length > 0 && (
                <div className="template-project-list" aria-label={`${template.name} saved projects`}>
                  <p>Saved projects</p>
                  {projects.map((project) => (
                    <button
                      key={project.projectId}
                      type="button"
                      onClick={() => onChoose(project.templateId, project.projectId)}
                    >
                      <span>{project.publication ? "Live · " : ""}{project.draft.title}</span>
                      <time dateTime={project.savedAt}>
                        {new Date(project.savedAt).toLocaleDateString()}
                      </time>
                    </button>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
      <p className="picker-footnote">
        Room photos stay on this device. You can review your scan before opening Studio.
      </p>
    </main>
  );
}

function initialArtworkPlacement(
  templateId: TemplateId,
  slot: number,
): Pick<Artwork, "wall" | "x" | "y" | "scale"> {
  if (templateId === "pavilion") {
    const placements: Array<[WallId, number, number]> = [
      ["divider-front", -3.99, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["divider-front", 0, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["divider-front", 3.99, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["divider-back", -3.99, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["divider-back", 0, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["divider-back", 3.99, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["north", -12.99, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["north", 0, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["north", 12.99, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["south", -12.99, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["south", 0, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["south", 12.99, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["west", -18, DEFAULT_ARTWORK_EYE_LINE_METRES],
      ["east", 18, DEFAULT_ARTWORK_EYE_LINE_METRES],
    ];
    const [wall, x, y] = placements[slot % placements.length];
    return { wall, x, y, scale: 0.9 };
  }
  const placements: Array<[WallId, number]> = [
    ["north", -2.79],
    ["north", 0],
    ["north", 2.79],
    ["west", -2.19],
    ["west", 2.19],
    ["east", -2.19],
    ["east", 2.19],
    ["south", 0],
  ];
  const [wall, x] = placements[slot % placements.length];
  return { wall, x, y: DEFAULT_ARTWORK_EYE_LINE_METRES, scale: 0.9 };
}

type WallFocusRequest = { wall: WallId; token: number };

const WALL_LABELS: Record<WallId, string> = {
  north: "Back wall",
  south: "Entrance wall",
  west: "Left wall",
  east: "Right wall",
  "divider-front": "Feature wall A",
  "divider-back": "Feature wall B",
  "north-cross-west": "North-west · Cross gallery",
  "north-room-west": "North-west · Room side",
  "north-cross-east": "North-east · Cross gallery",
  "north-room-east": "North-east · Room side",
  "south-cross-west": "South-west · Cross gallery",
  "south-room-west": "South-west · Room side",
  "south-cross-east": "South-east · Cross gallery",
  "south-room-east": "South-east · Room side",
};
const PAVILION_WALL_LABELS: Record<WallId, string> = {
  ...WALL_LABELS,
  north: "North gallery",
  south: "Entrance gallery",
  west: "West wing",
  east: "East wing",
};
const wallLabel = (templateId: TemplateId, wall: WallId) =>
  templateId === "pavilion" ? PAVILION_WALL_LABELS[wall] : WALL_LABELS[wall];

function availableWalls(templateId: TemplateId): WallId[] {
  return galleryWalls(templateId);
}

function Studio({
  initialTemplate,
  initialProjectId,
  initialDemoArt = false,
}: {
  initialTemplate: TemplateId;
  initialProjectId: string;
  initialDemoArt?: boolean;
}) {
  const starterDraft = useMemo(
    () =>
      initialDemoArt
        ? createDemoCollectionDraft(initialTemplate)
        : createGalleryDraft(initialTemplate),
    [initialDemoArt, initialTemplate],
  );
  const {
    value: draft,
    current: draftRef,
    commit: setDraft,
    reset: resetDraft,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useDraftHistory(starterDraft);
  const [selectedId, setSelectedId] = useState<string>();
  const [selectedDecorId, setSelectedDecorId] = useState<string>();
  const [published, setPublished] = useState<GalleryRecord>();
  const [localReceipt, setLocalReceipt] = useState<"saving" | "saved" | "error">();
  const [leaving, setLeaving] = useState(false);
  const [navigationError, setNavigationError] = useState<string>();
  const [editTarget, setEditTarget] = useState<GalleryEditTarget>();
  const [publishedDraftSignature, setPublishedDraftSignature] = useState<string>();
  const previousWorks = useMemo(() => previousArtworkStates(publishedDraftSignature), [publishedDraftSignature]);
  const { hub, post } = studioHubNavigation(window.location.href);
  const mySpaces = accountSectionUrl("rooms", window.location.href, editTarget?.id, post);
  const [visibleEditorMode, setVisibleEditorMode] = useState<"arrange" | "walk">("arrange");
  const [publishStatus, transitionPublish] = useReducer(
    publishStatusReducer,
    "idle",
  );
  const [publishError, setPublishError] = useState<string>();
  const [publishReviewOpen, setPublishReviewOpen] = useState(false);
  const [publishCover, setPublishCover] = useState<string>();
  const [captureUnavailable, setCaptureUnavailable] = useState(false);
  const reviewRequest = useRef(0);
  const [identityReady, setIdentityReady] = useState(false);
  const [publishVisibility, setPublishVisibility] =
    useState<GalleryVisibility>("public");
  const [publishExploreListed, setPublishExploreListed] = useState(true);
  const [publishCreatorProfileListed, setPublishCreatorProfileListed] = useState(false);
  const [accountSession, setAccountSession] =
    useState<AccountSession | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
  }>();
  const [uploadError, setUploadError] = useState<string>();
  const [uploadReadyCount, setUploadReadyCount] = useState(0);
  const [curating, setCurating] = useState(false);
  const [curationReport, setCurationReport] = useState<CurationReport>();
  const [curationAppliedDraft, setCurationAppliedDraft] = useState<GalleryDraft>();
  const [curationStyle, setCurationStyle] = useState<CurationStyle>("auto");
  const [curationScope, setCurationScope] = useState<CurationScope>("room");
  const curationRecent = useRef<string[]>([]);
  const [objectSearch, setObjectSearch] = useState("");
  const matchingObjects = DECOR_CATALOG.filter(item =>
    `${item.name} ${item.size}`.toLowerCase().includes(objectSearch.trim().toLowerCase()));
  const [curationError, setCurationError] = useState<string>();
  const [wallFocus, setWallFocus] = useState<WallFocusRequest>();
  const [placementNotice, setPlacementNotice] = useState<string>();
  const [placementError, setPlacementError] = useState<string>();
  const [recoveryDraft, setRecoveryDraft] = useState<StoredGalleryDraft>();
  const [storageReady, setStorageReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState<
    "checking" | "ready" | "saving" | "saved" | "error"
  >("checking");
  const [requestedSheet, setToolSheet] = useState<"peek" | "half" | "full">("peek");
  const toolSheetHandle = useRef<HTMLButtonElement>(null);
  const [mobileTool, setMobileTool] = useState<StudioTool | null>(null);
  // A desktop Arrange/Walk session can resize into compact mode without a selected tool.
  const toolSheet = mobileTool ? requestedSheet : "peek";
  const toolDockButtons = useRef<Partial<Record<StudioTool, HTMLButtonElement | null>>>({});
  const lastTool = useRef<StudioTool>('artwork');
  const toolPanel = useRef<HTMLElement>(null);
  const finishMaterialEditing = () => {
    setToolSheet("peek");
    setMobileTool(null);
    toolDockButtons.current[lastTool.current]?.focus();
  };
  const chooseMobileTool = (tool: StudioTool) => {
    if (mobileTool === tool && toolSheet !== 'peek') { finishMaterialEditing(); return; }
    lastTool.current = tool === 'objects' || tool === 'ceiling' ? 'more' : tool;
    setMobileTool(tool);
    setToolSheet('half');
    toolPanel.current?.scrollTo({ top: 0 });
  };
  const [editorDirectoryOpen, setEditorDirectoryOpen] = useState(false);
  const wallFocusToken = useRef(0);
  const decorInsertion = useRef({ x: 0, z: 1 });
  const saveRevision = useRef(0);
  const latestSaveRequest = useRef(0);
  const publishAttemptInFlight = useRef(false);
  const resumePublishAfterAccount = useRef(false);
  const publishButton = useRef<HTMLButtonElement>(null);
  const editorDirectoryButton = useRef<HTMLButtonElement>(null);
  const previousToolSheet = useRef<"peek" | "half" | "full">("peek");
  const editorMode = useRef<"arrange" | "walk">("arrange");
  const sceneCapture = useRef<GallerySceneCapture | null>(null);
  // Inspectors follow long lists. Reveal the controls once per selection,
  // never during a transform or while typing in an inspector field.
  useLayoutEffect(() => {
    if (!mobileTool) return;
    const inspecting = mobileTool === 'objects' && selectedDecorId || mobileTool === 'artwork' && selectedId;
    const done = inspecting ? toolPanel.current?.querySelector<HTMLButtonElement>(".placement .inspector-done") : null;
    done?.scrollIntoView({ block: "start", behavior: "instant" });
    if (document.activeElement?.matches("button:focus-visible")) (done ?? toolSheetHandle.current)?.focus({ preventScroll: true });
  }, [selectedId, selectedDecorId, mobileTool]);
  const selected = draft.artworks.find((item) => item.id === selectedId);
  const previousWork = selected && previousWorks.get(selected.id);
  const selectedDecor = draft.decor.find((item) => item.id === selectedDecorId);
  const roomTemplate = getTemplate(draft.templateId, draft.scan);
  const roomDimensions = roomTemplate.dimensions;
  const maxArtworks = roomTemplate.maxArtworks;
  const decorLimitX = roomDimensions[0] / 2 - 0.5;
  const decorLimitZ = roomDimensions[1] / 2 - 0.5;
  const selectedSize = selected ? artworkSize(selected) : undefined;
  const selectedPresentation = selected
    ? artworkPresentationMetrics(selected)
    : undefined;
  const selectedBounds = selected && artworkHorizontalBounds(draft, selected);
  const publishIssues = reviewGalleryForPublish(draft);
  const publishBlockers = publishIssues.filter(
    (issue) => issue.severity === "error",
  );
  const publishing =
    publishStatus === "preparing" || publishStatus === "publishing";
  const editorDirectoryArtworks = useMemo<DirectoryArtwork[]>(
    () =>
      draft.artworks
        .filter((artwork) => !artwork.hidden)
        .map((artwork) => ({
          id: artwork.id,
          title: artwork.title,
          artist: draft.artist,
          description: artwork.description,
          year: artwork.year,
          image: artwork.src,
          medium: artwork.medium,
          dimensions: artwork.dimensions,
          imageAlt: `${artwork.title} by ${draft.artist}`,
        })),
    [draft.artist, draft.artworks],
  );
  const handleEditorModeChange = useCallback((mode: "arrange" | "walk") => {
    if (editorMode.current === mode) return;
    const previousMode = editorMode.current;
    editorMode.current = mode;
    setVisibleEditorMode(mode);
    if (mode === "walk")
      trackTelemetry("walk_preview_entered", { template: initialTemplate });
    else if (previousMode === "walk")
      trackTelemetry("walk_preview_exited", { template: initialTemplate });
    if (!usesCompactInteractionLayout()) return;
    if (mode === "walk") {
      setToolSheet((current) => {
        previousToolSheet.current = current;
        return "peek";
      });
    } else {
      setToolSheet((current) =>
        current === "peek" ? previousToolSheet.current : current,
      );
    }
  }, [initialTemplate]);

  useEffect(() => {
    let active = true;
    void loadGalleryDraft(initialProjectId)
      .then((stored) => {
        if (!active) return;
        if (stored) {
          saveRevision.current = stored.revision;
          if (stored.publication) {
            setEditTarget(stored.publication);
            setPublishedDraftSignature(stored.publishedDraftSignature);
            setPublishVisibility(stored.publication.visibility);
            setPublishExploreListed(stored.publication.exploreListed ?? true);
            setPublishCreatorProfileListed(stored.publication.creatorProfileListed ?? true);
            resetDraft(stored.draft);
            setStorageReady(true);
            setSaveStatus("saved");
          } else if (consumeStudioHandoff(initialProjectId, !!stored.draft.scan)) {
            resetDraft(stored.draft);
            setStorageReady(true);
            setSaveStatus("saved");
          } else setRecoveryDraft(stored);
        } else {
          setStorageReady(true);
          setSaveStatus("ready");
        }
      })
      .catch(() => {
        if (active) {
          setStorageReady(true);
          setSaveStatus("error");
        }
      });
    return () => {
      active = false;
    };
  }, [initialProjectId, resetDraft]);

  useLayoutEffect(() => {
    if (!storageReady || published || (!canUndo && !canRedo)) return;
    // Invalidate Saved before painting a changed draft, including Undo/Redo.
    // The actual storage write remains debounced; only its status is synchronous.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaveStatus("saving");
    const requestId = ++latestSaveRequest.current;
    const revision = ++saveRevision.current;
    const timeout = window.setTimeout(() => {
      void saveGalleryDraft(initialProjectId, draft, revision, editTarget, publishedDraftSignature)
        .then(() => {
          if (latestSaveRequest.current === requestId) setSaveStatus("saved");
        })
        .catch(() => {
          if (latestSaveRequest.current === requestId) setSaveStatus("error");
        });
    }, 450);
    return () => {
      window.clearTimeout(timeout);
    };
  }, [draft, storageReady, canUndo, canRedo, initialProjectId, editTarget, publishedDraftSignature, published]);

  useEffect(() => {
    if (!storageReady || published || (!canUndo && !canRedo)) return;
    const flush = () => {
      void saveGalleryDraft(
        initialProjectId,
        draftRef.current,
        ++saveRevision.current,
        editTarget,
        publishedDraftSignature,
      ).catch(() => setSaveStatus("error"));
    };
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flushWhenHidden);
    };
  }, [storageReady, canUndo, canRedo, draftRef, initialProjectId, editTarget, publishedDraftSignature, published]);

  const moveHistory = useCallback((forward: boolean) => {
    if (!(forward ? redo() : undo())) return false;
    const restored = draftRef.current;
    setSelectedId(id => restored.artworks.find(item => item.id === id)?.id);
    setSelectedDecorId(id => restored.decor.find(item => item.id === id)?.id);
    setPlacementError(undefined);
    setPlacementNotice(undefined);
    setCurationReport(undefined);
    return true;
  }, [draftRef, redo, undo]);
  const undoDraft = () => moveHistory(false);
  const redoDraft = () => moveHistory(true);
  useEffect(() => {
    if (published || publishReviewOpen || accountOpen || editorDirectoryOpen || recoveryDraft) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && !(event.ctrlKey && key === "y")) return;
      const target = event.target as HTMLElement | null;
      if (target?.matches('input:not([type=range]), textarea, select, [contenteditable="true"]')) return;
      if (moveHistory(event.shiftKey || key === "y")) event.preventDefault();
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [moveHistory, published, publishReviewOpen, accountOpen, editorDirectoryOpen, recoveryDraft]);

  const requestWallFocus = useCallback(
    (wall: WallId) => setWallFocus({ wall, token: ++wallFocusToken.current }),
    [],
  );
  const selectArtwork = useCallback((id: string) => {
    setSelectedId(id);
    setSelectedDecorId(undefined);
    setPlacementNotice(undefined);
    setToolSheet("half");
    setMobileTool('artwork'); lastTool.current = 'artwork';
  }, []);
  const openArtwork = (id: string) => {
    const artwork = draft.artworks.find((item) => item.id === id);
    selectArtwork(id);
    setPlacementNotice(undefined);
    if (artwork) requestWallFocus(artwork.wall);
  };
  const selectDecor = useCallback((id: string) => {
    setSelectedDecorId(id);
    setSelectedId(undefined);
    setPlacementNotice(undefined);
    setToolSheet("half");
    setMobileTool('objects'); lastTool.current = 'more';
  }, []);
  const closeSelectionInspector = useCallback(() => {
    setSelectedId(undefined);
    setSelectedDecorId(undefined);
    setPlacementNotice(undefined);
    setPlacementError(undefined);
    if (usesCompactInteractionLayout()) {
      setToolSheet("peek");
      toolDockButtons.current[lastTool.current]?.focus();
    } else {
      toolPanel.current?.querySelector<HTMLElement>(".artwork-list .active, [data-studio-tool=objects] summary")?.focus();
    }
    setMobileTool(null);
  }, []);
  const update = <K extends keyof GalleryDraft>(
    key: K,
    value: GalleryDraft[K],
  ) =>
    setDraft(
      (current) => ({ ...current, [key]: value }),
      key === "artworks" || key === "decor" ? undefined : `draft:${key}`,
    );
  const updateArtwork = (value: Partial<Artwork>) => {
    if (!selectedId) return;
    if ("frame" in value || "mat" in value) {
      const artwork = draftRef.current.artworks.find(
        (item) => item.id === selectedId,
      );
      if (!artwork) return;
      const candidate = { ...artwork, ...value };
      const issue = validateArtworkPlacement(draftRef.current, candidate);
      if (issue) {
        setPlacementError(
          `${issue.message} Move the artwork or choose a narrower presentation.`,
        );
        return;
      }
      setDraft(
        (current) => ({
          ...current,
          artworks: current.artworks.map((item) =>
            item.id === selectedId ? candidate : item,
          ),
        }),
        `artwork:${selectedId}:presentation`,
      );
      setPlacementError(undefined);
      return;
    }
    if ("wall" in value || "x" in value || "y" in value || "scale" in value) {
      const result = updateArtworkPlacement(
        draftRef.current,
        selectedId,
        value,
      );
      if (!result.ok) {
        setPlacementError(result.issue.message);
        return;
      }
      setDraft(
        result.draft,
        `artwork:${selectedId}:${Object.keys(value)[0] ?? "placement"}`,
      );
      setPlacementError(undefined);
      return;
    }
    setDraft(
      (current) => ({
        ...current,
        artworks: current.artworks.map((item) =>
          item.id === selectedId ? { ...item, ...value } : item,
        ),
      }),
      `artwork:${selectedId}:${Object.keys(value)[0] ?? "details"}`,
    );
  };
  const changeArtworkWall = (wall: WallId) => {
    if (!selected) return;
    if (selected.wall === wall) {
      setPlacementNotice(
        `Viewing ${wallLabel(draft.templateId, wall)}. Click an empty point to place, then drag to refine.`,
      );
      requestWallFocus(wall);
      return;
    }
    const placement = findAvailableArtworkPlacement(
      draft,
      selected.id,
      wall,
      0,
      selected.y,
    );
    if (!placement) {
      const message = `${wallLabel(draft.templateId, wall)} has no valid free position. Choose another wall or reduce the artwork size.`;
      setPlacementNotice(message);
      setPlacementError(message);
      return;
    }
    const result = updateArtworkPlacement(draft, selected.id, placement);
    if (!result.ok) {
      setPlacementError(result.issue.message);
      return;
    }
    setDraft(result.draft);
    setPlacementError(undefined);
    setPlacementNotice(
      `Placed on ${wallLabel(draft.templateId, wall)}. Click the wall for an exact position, then drag to refine.`,
    );
    requestWallFocus(wall);
  };
  const updateDecor = (value: Partial<DecorPlacement>) => {
    if (!selectedDecorId) return;
    const result = updateDecorPlacement(
      draftRef.current,
      selectedDecorId,
      value,
    );
    if (!result.ok) {
      setPlacementError(result.issue.message);
      return;
    }
    setDraft(
      result.draft,
      `decor:${selectedDecorId}:${Object.keys(value)[0] ?? "placement"}`,
    );
    setPlacementError(undefined);
  };
  const placeDecor = useCallback(
    (id: string, x: number, z: number) => {
      const result = updateDecorPlacement(draftRef.current, id, { x, z });
      if (!result.ok) {
        setPlacementError(
          `${result.issue.message} The object returned to its last valid position.`,
        );
        return;
      }
      setDraft(result.draft);
      setPlacementError(undefined);
    },
    [draftRef, setDraft],
  );
  const placeArtwork = useCallback(
    (id: string, wall: WallId, x: number, y: number) => {
      const result = updateArtworkPlacement(draftRef.current, id, {
        wall,
        x,
        y,
      });
      if (!result.ok) {
        setPlacementError(
          `${result.issue.message} The artwork returned to its last valid position.`,
        );
        return;
      }
      setDraft(result.draft);
      setPlacementError(undefined);
    },
    [draftRef, setDraft],
  );
  const alignSelectedArtwork = (edge: "left" | "center" | "right") => {
    if (!selected || !selectedBounds) return;
    const targetX =
      edge === "left"
        ? selectedBounds.min
        : edge === "right"
          ? selectedBounds.max
          : 0;
    const result = updateArtworkPlacement(draftRef.current, selected.id, {
      x: targetX,
    });
    if (!result.ok) {
      setPlacementError(result.issue.message);
      return;
    }
    setDraft(result.draft);
    setPlacementError(undefined);
    setPlacementNotice(
      `${edge === "center" ? "Centered" : `Aligned ${edge}`} on ${wallLabel(draft.templateId, selected.wall)}.`,
    );
  };
  const distributeSelectedWall = () => {
    if (!selected) return;
    const result = distributeArtworksOnWall(draftRef.current, selected.wall);
    if (!result.ok) {
      setPlacementError(result.issue.message);
      return;
    }
    setDraft(result.draft);
    setPlacementError(undefined);
    setPlacementNotice(
      `Visible artworks distributed safely on ${wallLabel(draft.templateId, selected.wall)}.`,
    );
  };
  const rememberDecorInsertion = useCallback((x: number, z: number) => {
    decorInsertion.current = { x, z };
  }, []);
  const addDecor = (type: DecorId) => {
    const existing = catalogObject(draft.decor, type);
    if (existing) { selectDecor(existing.id); return; }
    if (draft.decor.length >= MAX_DECOR_OBJECTS) return;
    const item: DecorPlacement = {
      id: crypto.randomUUID(),
      type,
      x: decorInsertion.current.x,
      z: decorInsertion.current.z,
      rotation: 0,
      scale: 1,
    };
    const candidate = { ...draft, decor: [...draft.decor, item] };
    const placement = findAvailableDecorPlacement(candidate, item);
    if (!placement) {
      setPlacementError(
        "No safe floor position is available for this object. Move or remove another object first.",
      );
      return;
    }
    setDraft({ ...draft, decor: [...draft.decor, placement] });
    setPlacementError(undefined);
    selectDecor(item.id);
  };
  const runAutoArrange = async () => {
    if (curating || uploading) return;
    const source = draftRef.current;
    setCurationAppliedDraft(undefined);
    setCurationReport(undefined);
    setCurationError(undefined);
    setSelectedId(undefined);
    setSelectedDecorId(undefined);
    setCurating(true);
    if (usesCompactInteractionLayout()) setToolSheet("peek");
    try {
      const { autoCurateGallery } = await import("./features/gallery/autoCurator");
      const result = await autoCurateGallery(
        source,
        roomTemplate,
        { style: curationStyle, scope: curationScope, recent: curationRecent.current },
      );
      if (draftRef.current !== source) {
        setCurationError("Your draft changed during curation. Your edits were kept; try another variation.");
        return;
      }
      const curatedDraft = {
        ...result.draft,
        decor: result.draft.decor.slice(0, MAX_DECOR_OBJECTS),
      };
      setDraft(curatedDraft);
      setCurationAppliedDraft(curatedDraft);
      curationRecent.current = [...curationRecent.current, result.report.signature].slice(-12);
      setPlacementError(undefined);
      setCurationReport({
        ...result.report,
        decorCount: curatedDraft.decor.length,
      });
    } catch (error) {
      setCurationError(
        error instanceof Error
          ? error.message
          : "Auto-arrange could not prepare this exhibition.",
      );
    } finally {
      setCurating(false);
    }
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const remaining = Math.max(0, maxArtworks - draft.artworks.length);
    const supported = Array.from(files)
      .filter(
        (item) =>
          item.type.startsWith("image/") ||
          /\.(jpe?g|png|webp|heic|heif)$/i.test(item.name),
      )
      .slice(0, remaining);
    const prepared: Artwork[] = [];
    const failures: string[] = [];
    setUploading(true);
    setUploadReadyCount(0);
    setUploadProgress({ current: 0, total: supported.length });
    trackTelemetry("artwork_upload_started", { template: draft.templateId, count: supported.length });
    setUploadError(undefined);
    try {
      for (const [index, file] of supported.entries()) {
        try {
          const image = await imageFromFile(file);
          const slot = draft.artworks.length + prepared.length;
          prepared.push({
            id: crypto.randomUUID(),
            title: file.name.replace(/\.[^.]+$/, "").slice(0, 80),
            ...image,
            ...initialArtworkPlacement(draft.templateId, slot),
          });
        } catch (error) {
          failures.push(
            error instanceof Error
              ? error.message
              : `${file.name} could not be prepared.`,
          );
        }
        setUploadProgress({ current: index + 1, total: supported.length });
      }
      if (!remaining)
        failures.push(
          `This Project already contains the maximum of ${maxArtworks} works.`,
        );
      else if (!supported.length)
        failures.push(
          "This file is not recognized as an image. Please choose JPG, PNG, WebP, HEIC, or HEIF.",
        );
      let working = draftRef.current;
      const placed: Artwork[] = [];
      for (const artwork of prepared) {
        if (working.artworks.length >= maxArtworks) {
          failures.push(
            `${artwork.title} was not added because the room is full.`,
          );
          continue;
        }
        const preferredWalls = [artwork.wall, ...availableWalls(working.templateId)
          .filter(wall => wall !== artwork.wall)];
        // Real homes have shorter walls and furniture. Try a smaller, valid
        // hanging before declining a work that won't fit at gallery scale.
        const sizes = working.scan ? [artwork.scale, .7, .55, .45] : [artwork.scale];
        let placement;
        for (const scale of sizes) {
          const withArtwork = { ...working, artworks: [...working.artworks, { ...artwork, scale }] };
          for (const wall of preferredWalls) {
            placement = findAvailableArtworkPlacement(withArtwork, artwork.id, wall,
              !working.scan && wall === artwork.wall ? artwork.x : 0, DEFAULT_ARTWORK_EYE_LINE_METRES);
            if (placement) break;
          }
          if (placement) break;
        }
        if (!placement) {
          failures.push(
            `${artwork.title} is too large for every available wall at a safe scale.`,
          );
          continue;
        }
        const positioned = { ...artwork, ...placement };
        working = { ...working, artworks: [...working.artworks, positioned] };
        placed.push(positioned);
      }
      setUploadReadyCount(placed.length);
      if (placed.length) {
        setDraft(working);
        setPlacementError(undefined);
        setCurationReport(undefined);
        setCurationAppliedDraft(undefined);
        selectArtwork(placed[0].id);
        requestWallFocus(placed[0].wall);
        trackTelemetry("artwork_placed", {
          template: draft.templateId,
          count: placed.length,
          source: "upload",
        });
      }
      if (failures.length) setUploadError(failures.join(" "));
      if (placed.length)
        trackTelemetry("artwork_upload_completed", {
          template: draft.templateId,
          count: placed.length,
          outcome: failures.length ? "partial" : "success",
        });
      else
        trackTelemetry("artwork_upload_failed", {
          template: draft.templateId,
          reason: !remaining
            ? "capacity"
            : !supported.length
              ? "unsupported"
              : "processing",
        });
    } catch {
      setUploadError(
        "The artwork could not be prepared. Your existing Project is unchanged.",
      );
      trackTelemetry("artwork_upload_failed", {
        template: draft.templateId,
        reason: "unexpected",
      });
    } finally {
      setUploading(false);
      setUploadProgress(undefined);
    }
  };
  const handleAccountSessionChange = useCallback(
    (session: AccountSession | null) => {
      setAccountSession(session);
      if (!isVerifiedAccount(session)) {
        setPublishVisibility("public");
        setPublishCreatorProfileListed(false);
      }
      if (isVerifiedAccount(session) && resumePublishAfterAccount.current) {
        resumePublishAfterAccount.current = false;
        setAccountOpen(false);
        setIdentityReady(true);
        setPublishReviewOpen(true);
      }
    },
    [],
  );
  const goToWorkspace = async (target: string) => {
    if (leaving || !storageReady || publishing || uploading || curating) return;
    if (!canUndo && !canRedo && saveStatus !== "error") {
      window.location.assign(target);
      return;
    }
    const current = draftRef.current;
    setLeaving(true);
    setNavigationError(undefined);
    try {
      await saveStudioCopy(initialProjectId, current, ++saveRevision.current, editTarget, publishedDraftSignature);
      if (current !== draftRef.current) {
        setNavigationError("Your draft changed while saving. Review your edits and try again.");
        return;
      }
      window.location.assign(target);
    } catch {
      setSaveStatus("error");
      setNavigationError("Your changes could not be saved on this device. The editor will stay open. Check storage and retry.");
    } finally {
      setLeaving(false);
    }
  };
  const saveConfirmedReceipt = async (confirmed: GalleryDraft, target: GalleryEditTarget, signature: string) => {
    // The local save and its retry are independent of the successful cloud write.
    ++latestSaveRequest.current;
    setLocalReceipt("saving");
    try {
      await saveStudioCopy(initialProjectId, confirmed, ++saveRevision.current, target, signature);
      setLocalReceipt("saved");
      setSaveStatus("saved");
    } catch {
      setLocalReceipt("error");
      setSaveStatus("error");
    }
  };
  const openPublishReview = () => {
    trackTelemetry("publish_review_opened", { template: draft.templateId, is_update: Boolean(editTarget) });
    setPublishError(undefined);
    transitionPublish({ type: "RESET" });
    setPublishCover(undefined);
    setPublishReviewOpen(true);
    const request = ++reviewRequest.current;
    setCaptureUnavailable(false);
    setIdentityReady(false);
    void galleryRepository.currentSession().then((session) => {
      if (request !== reviewRequest.current) return;
      handleAccountSessionChange(session);
      setIdentityReady(true);
    }).catch(() => {
      if (request === reviewRequest.current) setPublishError("We could not confirm your account. Reopen this review to try again.");
    });
    const capture = sceneCapture.current;
    if (!capture) setCaptureUnavailable(true);
    else void capture({ maxWidth: 1280, maxHeight: 960, quality: 0.84 })
      .then((preview) => {
        if (request === reviewRequest.current) setPublishCover(preview.dataUrl);
      })
      .catch(() => {
        if (request === reviewRequest.current) setCaptureUnavailable(true);
      });
  };
  const publish = async () => {
    if (publishAttemptInFlight.current || !identityReady) return;
    const guestPublishing = !editTarget && (!accountSession || accountSession.isAnonymous);
    if (!isVerifiedAccount(accountSession) && !guestPublishing) {
      trackTelemetry("account_gate_opened", { source: "publish" });
      resumePublishAfterAccount.current = true;
      setPublishReviewOpen(false);
      setAccountOpen(true);
      return;
    }
    const latestIssues = reviewGalleryForPublish(draftRef.current);
    const blocker = latestIssues.find((issue) => issue.severity === "error");
    if (blocker) {
      setPublishError(`${blocker.title}: ${blocker.detail}`);
      return;
    }
    const title = draftRef.current.title.trim();
    const artist = draftRef.current.artist.trim();
    publishAttemptInFlight.current = true;
    trackTelemetry(editTarget ? "published_update_started" : "publish_started", {
      template: draftRef.current.templateId,
      visibility: publishVisibility,
      is_update: Boolean(editTarget),
    });
    setPublishError(undefined);
    transitionPublish({ type: "PREPARE" });
    try {
      const currentSession = await galleryRepository.currentSession();
      if (accountSession?.uid !== currentSession?.uid ||
          isVerifiedAccount(accountSession) !== isVerifiedAccount(currentSession) ||
          (!!editTarget?.accountUid && editTarget.accountUid !== currentSession?.uid)) {
        setPublishError("The signed-in account changed. Reopen this review with the account linked to the Space.");
        setIdentityReady(false);
        transitionPublish({ type: "FAIL" });
        return;
      }
      if (editTarget && !reviewStillCurrent(editTarget, await galleryRepository.findManifest(editTarget.id))) {
        setPublishError("The live revision or sharing settings changed. Reopen this Space from My Spaces and check who can visit before updating.");
        setIdentityReady(false);
        transitionPublish({ type: "FAIL" });
        return;
      }
      let roomCoverSource = publishCover;
      try {
        roomCoverSource ??= (
          await sceneCapture.current?.({
            maxWidth: 1280,
            maxHeight: 960,
            quality: 0.84,
          })
        )?.dataUrl;
      } catch (captureError) {
        console.warn(
          "Space preview image capture unavailable; using work fallback.",
          captureError,
        );
      }
      transitionPublish({ type: "WRITE" });
      const finalDraft = { ...draftRef.current, title, artist };
      const publishedGallery = editTarget
        ? await galleryRepository.updatePublished(
            editTarget,
            finalDraft,
            roomCoverSource,
          )
        : await galleryRepository.publish(
            finalDraft,
            roomCoverSource,
            initialPublicationOptions(publishVisibility, publishExploreListed, publishCreatorProfileListed, guestPublishing),
          );
      // The repository has confirmed this revision. A second account lookup
      // or a device storage failure must never turn it into a failed publish.
      const editingAccountUid = publishedGallery.effectiveRole === "editor"
        ? accountSession?.uid ?? editTarget?.accountUid
        : publishedGallery.ownerId;
      const nextTarget: GalleryEditTarget = {
        id: publishedGallery.id,
        ownerId: publishedGallery.ownerId!,
        ...(editingAccountUid ? { accountUid: editingAccountUid } : {}),
        publishedAt: publishedGallery.publishedAt,
        expiresAt: publishedGallery.expiresAt,
        guestPublication: publishedGallery.guestPublication,
        visibility: publishedGallery.visibility,
        retention: publishedGallery.retention,
        accessVersion: publishedGallery.accessVersion,
        revision: publishedGallery.revision,
        exploreListed: publishedGallery.exploreListed,
        creatorProfileListed: publishedGallery.creatorProfileListed,
        role: publishedGallery.effectiveRole === "editor"
          ? "editor"
          : editTarget?.role ?? "owner",
      };
      setEditTarget(nextTarget);
      setPublishVisibility(nextTarget.visibility);
      setPublishExploreListed(publishedGallery.exploreListed);
      setPublishCreatorProfileListed(publishedGallery.creatorProfileListed);
      const signature = galleryDraftSignature(finalDraft);
      setPublishedDraftSignature(signature);
      void saveConfirmedReceipt(finalDraft, nextTarget, signature);
      setPublishCover(roomCoverSource);
      setPublished(publishedGallery);
      trackTelemetry(editTarget ? "published_update_succeeded" : "publish_succeeded", {
        template: finalDraft.templateId,
        visibility: publishedGallery.visibility,
        is_update: Boolean(editTarget),
      });
      transitionPublish({ type: "SUCCEED" });
      setPublishReviewOpen(false);
    } catch (error) {
      console.error(error);
      trackTelemetry(editTarget ? "published_update_failed" : "publish_failed", {
        template: draftRef.current.templateId,
        visibility: publishVisibility,
        error_class: classifyTelemetryError(error),
        is_update: Boolean(editTarget),
      });
      setPublishError(
        firebaseActionErrorMessage(
          error,
          "Publishing could not connect to Firebase. Check My Spaces for the latest revision before you retry.",
        ),
      );
      transitionPublish({ type: "FAIL" });
    } finally {
      publishAttemptInFlight.current = false;
    }
  };
  const recoverSavedDraft = useCallback(() => {
    if (!recoveryDraft) return;
    resetDraft(recoveryDraft.draft);
    saveRevision.current = recoveryDraft.revision;
    setRecoveryDraft(undefined);
    setStorageReady(true);
    setSaveStatus("saved");
  }, [recoveryDraft, resetDraft]);
  const startFreshDraft = useCallback(() => {
    resetDraft(
      initialDemoArt
        ? createDemoCollectionDraft(initialTemplate)
        : createGalleryDraft(initialTemplate),
    );
    setRecoveryDraft(undefined);
    setStorageReady(false);
    setSaveStatus("checking");
    void deleteGalleryDraft(initialProjectId)
      .then(() => {
        setStorageReady(true);
        setSaveStatus("ready");
      })
      .catch(() => {
        setStorageReady(true);
        setSaveStatus("error");
      });
  }, [initialDemoArt, initialProjectId, initialTemplate, resetDraft]);
  const closePublishReview = useCallback(() => {
    if (publishAttemptInFlight.current) return;
    ++reviewRequest.current;
    setPublishReviewOpen(false);
  }, []);
  const rememberSceneCapture = useCallback(
    (capture: GallerySceneCapture | null) => {
      sceneCapture.current = capture;
    },
    [],
  );
  const duplicateSelectedArtwork = () => {
    const source = draftRef.current.artworks.find(
      (item) => item.id === selectedId,
    );
    if (!source) return;
    if (draftRef.current.artworks.length >= maxArtworks) {
      setPlacementError(
        `This Project already contains its maximum of ${maxArtworks} works.`,
      );
      return;
    }
    const copy = duplicateArtwork(draftRef.current, source, crypto.randomUUID());
    if (!copy) {
      setPlacementError(
        "No safe wall position is available for a duplicate. Reduce another work or choose a larger room.",
      );
      return;
    }
    setDraft({ ...draftRef.current, artworks: [...draftRef.current.artworks, copy] });
    setSelectedId(copy.id);
    setSelectedDecorId(undefined);
    setPlacementError(undefined);
    setPlacementNotice(copy.hidden ? "The copy is hidden. Show it explicitly to include it in the visitor view." : undefined);
    requestWallFocus(copy.wall);
  };
  const focusReviewIssue = (issue: PublishReviewIssue) => {
    if (publishing) return;
    if (!issue.targetId) {
      const mobile = usesCompactInteractionLayout();
      const works = issue.id === "artworks";
      if (mobile) {
        lastTool.current = works ? "artwork" : "more";
        setMobileTool(lastTool.current);
        setToolSheet("half");
      }
      if (works) setSelectedId(undefined);
      closePublishReview();
      const selector = works
        ? ".studio .artwork-list button, .studio .upload input"
        : mobile
          ? `.mobile-exhibition label:nth-of-type(${issue.id === "title" ? 1 : 2}) input`
          : `.studio-title input[aria-label="${issue.id === "title" ? "Project title" : "Creator name"}"]`;
      requestAnimationFrame(() => {
        const input = document.querySelector<HTMLElement>(selector);
        if (works) toolPanel.current?.scrollTo({ top: 0 });
        input?.focus({ preventScroll: works });
        if (input instanceof HTMLInputElement && !works) input.select();
      });
      return;
    }
    const artwork = draft.artworks.find((item) => item.id === issue.targetId);
    if (artwork) {
      selectArtwork(artwork.id);
      requestWallFocus(artwork.wall);
    } else if (draft.decor.some((item) => item.id === issue.targetId))
      selectDecor(issue.targetId);
    setPublishReviewOpen(false);
  };
  useEffect(() => {
    if (published) document.getElementById("publish-success-title")?.focus();
  }, [published]);

  if (published) {
    const wasUpdate = published.revision > 1;
    const url = galleryShareUrl(published.id, window.location.href);
    const expiry = new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(published.expiresAt));
    const listingStatus = published.discoverEligible === true
      ? "approved"
      : "pending quality/safety review";
    const coverSrc = publishCover ?? published.coverSrc;
    const owner = isVerifiedAccount(accountSession) && editTarget?.role === "owner"
      && accountSession?.uid === published.ownerId;
    return (
      <main className="publish-success">
        <header className="publish-success__header">
          <Logo /><span>Publication complete</span>
          <a href={mySpaces}>My Spaces ↗</a>
        </header>
        <section
          className="publish-success__panel"
          aria-labelledby="publish-success-title"
        >
          <div className="publish-success__copy">
            <p className="eyebrow">{wasUpdate ? "Space updated" : "Published successfully"}</p>
            <h1 id="publish-success-title" tabIndex={-1}>
              {wasUpdate ? "Your changes are" : "Your space is"}
              <br />
              <em>{wasUpdate ? "now live." : "published."}</em>
            </h1>
            <p>
              {published.visibility === "private"
                ? `Owner and invited accounts only. Live until ${expiry}.`
                : published.visibility === "unlisted"
                  ? `Direct link only. Live until ${expiry}.`
                  : published.guestPublication
                    ? `Guest Space; no profile. ${published.exploreListed
                      ? `Explore ${listingStatus}; eligible until ${new Date(guestExploreDeadline(published.publishedAt)).toLocaleString()}.`
                      : "Explore not requested."} Link live until ${expiry}.`
                    : published.exploreListed || published.creatorProfileListed
                      ? `Link live until ${expiry}. Listings ${listingStatus}.`
                      : `Public link live until ${expiry}; no listings requested.`}
            </p>
            <div className="studio-publication-summary">
              <strong>{visibilityLabel[published.visibility]} · Revision {published.revision}</strong>
              {!published.guestPublication && published.visibility === "public" && (
                <span>Explore {published.exploreListed ? listingStatus : "off"} · Hub profile {published.creatorProfileListed ? "requested" : "off"}</span>
              )}
              {published.creatorProfileListed && published.visibility === "public" && !published.guestPublication && (
                <span>Hub placement also requires a public Creator profile and approval.</span>
              )}
              <span>Publishing did not create a Hub post.</span>
            </div>
            {localReceipt === "saving" && <p role="status">Saving a copy on this device…</p>}
            {localReceipt === "error" && editTarget && publishedDraftSignature && (
              <div role="alert" className="studio-receipt-error">
                <strong>Your Space is online. The local copy could not be saved.</strong>
                <span>Keep the link below. Retry only the device save to keep this draft linked to revision {published.revision}.</span>
                <button type="button" onClick={() => void saveConfirmedReceipt(
                  { ...draft, title: draft.title.trim(), artist: draft.artist.trim() }, editTarget, publishedDraftSignature,
                )}>Retry local save</button>
              </div>
            )}
            <p className="publish-success__identity">{published.title}<small>by {published.artist} · {roomTemplate.name}</small></p>
            <SpaceShareMenu
              url={url}
              title={published.title}
              creator={published.artist}
              visibility={published.visibility}
              source="publish_success"
            />
            <p className="publish-access-label">
              {PRODUCT_BRAND.previewLabel} · {visibilityLabel[published.visibility]} · {published.guestPublication ? "Guest publication" : "Account preview"}
            </p>
            {published.guestPublication && !isVerifiedAccount(accountSession) && <p>
              Keep this browser’s site data. Create and verify an account here before signing out to keep control and update this Space. Signing into an existing account does not transfer guest Spaces.
            </p>}
            <div className="success-actions">
              {owner && !published.guestPublication && (
                <a className="studio-hub-share" href={`/creator-hub?space=${encodeURIComponent(published.id)}#creator-spaces`}>
                  {published.visibility === "public" ? "Share in Creator Hub" : "Manage sharing in Hub"}
                </a>
              )}
              {owner && <a className="text-link" href={mySpaces}>Manage access</a>}
              {post && <a className="text-link" href={hub}>Back to discussion</a>}
              <a className="button button--light" href={url}>
                Open Space <span aria-hidden="true">↗</span>
              </a>
              {isDiscoverEligible(published) && (
                <a
                  className="text-link"
                  href={exploreSpacesUrl(published.id, window.location.href)}
                >
                  View in Explore Spaces
                </a>
              )}
              <button
                className="text-link"
                onClick={() => {
                  setPublished(undefined);
                  transitionPublish({ type: "RESET" });
                }}
              >
                Back to editor
              </button>
            </div>
          </div>
        </section>
        <section
          className="publish-success__preview"
          aria-label="Space cover"
        >
          {coverSrc ? (
              <img src={coverSrc} alt={`${publishCover ? "Studio capture" : "Space cover"} for ${published.title}`} />
          ) : (
            <div className="publish-success__preview-empty" aria-hidden="true" />
          )}
          <span className="publish-success__preview-shade" aria-hidden="true" />
          <div className="publish-success__preview-caption">
            <p className="eyebrow">{visibilityLabel[published.visibility]} · Revision {published.revision}</p>
            <strong>{published.title}</strong>
            <span>by {published.artist}</span>
          </div>
        </section>
      </main>
    );
  }

  const editorAlert = navigationError ?? publishError ?? placementError;
  const cycleToolSheet = () =>
    toolSheet === "full" ? finishMaterialEditing() : setToolSheet(toolSheet === "peek" ? "half" : "full");
  return (
    <main className="studio" data-mobile-tool={toolSheet === 'peek' ? '' : mobileTool ?? ''}>
      <h1 className="visually-hidden">LIEUVA Studio — {draft.title || "Untitled Project"}</h1>
      <header className="studio-header">
        <Logo />
        <div className="studio-title">
          <input
            aria-label="Project title"
            maxLength={100}
            value={draft.title}
            onChange={(event) => update("title", event.target.value)}
          />
          <span>by</span>
          <input
            aria-label="Creator name"
            maxLength={100}
            value={draft.artist}
            onChange={(event) => update("artist", event.target.value)}
          />
        </div>
        <div className="studio-actions">
          <span
            className={`draft-save-status draft-save-status--${saveStatus}`}
            role="status"
            aria-live="polite"
          >
            <strong className="draft-save-status__scope">
              {!editTarget
                ? "Draft · Not live"
                : !publishedDraftSignature
                  ? "Published Space · Local draft"
                  : galleryDraftSignature(draft) !== publishedDraftSignature
                    ? "Changes · Not live"
                    : `Published · r${editTarget.revision}`}
            </strong>
            <span className="draft-save-status__state">
              {saveStatus === "checking"
                ? "Checking…"
                : saveStatus === "saving"
                  ? "Saving…"
                  : saveStatus === "saved"
                    ? "Saved"
                    : saveStatus === "error"
                      ? "Save issue"
                      : "Ready"}
            </span>
          </span>
          <AccountButton
            open={accountOpen}
            onOpenChange={(open) => {
              setAccountOpen(open);
              if (!open && !isVerifiedAccount(accountSession))
                resumePublishAfterAccount.current = false;
            }}
            onSessionChange={handleAccountSessionChange}
          />
          <div
            className="history-controls"
            role="group"
            aria-label="Draft history"
          >
            <button
              type="button"
              onClick={undoDraft}
              disabled={!canUndo}
              aria-label="Undo last change"
              title="Undo (Ctrl/Command Z)"
            >
              ↶
            </button>
            <button
              type="button"
              onClick={redoDraft}
              disabled={!canRedo}
              aria-label="Redo last change"
              title="Redo (Ctrl/Command Shift Z)"
            >
              ↷
            </button>
          </div>
          <button
            className="ai-curate-button"
            onClick={() => void runAutoArrange()}
            disabled={curating || uploading}
            title="Create a local room variation; adjust its direction in the tools"
          >
            <span aria-hidden="true">✦</span>
            {curating ? "Arranging…" : "Auto-arrange"}
          </button>
          <button
            ref={publishButton}
            className="publish-button"
            onClick={openPublishReview}
            disabled={
              publishing
              || uploading
              || curating
            }
          >
            {publishStatus === "preparing"
              ? "Preparing…"
              : publishStatus === "publishing"
                ? "Publishing…"
                : editTarget
                  ? "Review & update"
                  : "Review & publish"}{" "}
            <span>↗</span>
          </button>
        </div>
      </header>
      {editorAlert && (
        <div className="studio-alert" role="alert">
          <span>
            {navigationError ? "Save required" : publishError ? "Before publishing" : "Placement not changed"}
          </span>
          {editorAlert}
          <button
            onClick={() => {
              setPublishError(undefined);
              setNavigationError(undefined);
              setPlacementError(undefined);
            }}
            aria-label="Dismiss message"
          >
            ×
          </button>
        </div>
      )}
      <div className="studio-body">
        <aside ref={toolPanel} id="studio-tool-panel" className={`tool-panel tool-panel--${toolSheet}`} data-mobile-tool={mobileTool ?? ''}
          onKeyDown={event => { if (event.key === 'Escape' && usesCompactInteractionLayout()) { event.preventDefault(); finishMaterialEditing(); } }}>
          <div className="mobile-tool-heading">
          <button
            ref={toolSheetHandle}
            className="tool-sheet-handle"
            type="button"
            onClick={cycleToolSheet}
            aria-label={`Editor tools are ${toolSheet}. Change panel size`}
            aria-expanded={toolSheet !== "peek"}
          >
            <i aria-hidden="true" />
            <span>
              {mobileTool ? STUDIO_TOOL_LABELS[mobileTool] : selected
                ? `Artwork · ${selected.title}`
                : selectedDecor
                  ? `Object · ${decorName(selectedDecor.type)}`
                  : "Add & customize"}
            </span>
            <b>
              {toolSheet === "peek"
                ? "Open"
                : toolSheet === "half"
                  ? "Expand"
                  : "Minimize"}
            </b>
          </button>
          <button type="button" className="mobile-tool-close" aria-label="Close tools" onClick={finishMaterialEditing}>×</button>
          </div>
          <nav className="studio-workspace" data-studio-tool="more" aria-label="Studio destinations">
            <button type="button" disabled={!storageReady || leaving || publishing || uploading || curating}
              onClick={() => void goToWorkspace(hub)}>{post ? "Back to discussion" : "Creator Hub"} ↗</button>
            <button type="button" disabled={!storageReady || leaving || publishing || uploading || curating}
              onClick={() => void goToWorkspace(mySpaces)}>My Spaces ↗</button>
            <button type="button" disabled={!storageReady || leaving || publishing || uploading || curating}
              onClick={() => void goToWorkspace('./room-lab/')}>Scan your room ↗</button>
          </nav>
          {draft.scan && (
            <Suspense fallback={null}>
              <ScannedRoomTools draft={draft} onChange={setDraft} onError={setPlacementError} />
            </Suspense>
          )}
          <section className="mobile-tool-more" data-studio-tool="more" aria-label="More Studio tools">
            <button type="button" onClick={() => chooseMobileTool('ceiling')}>Ceiling <span aria-hidden="true">↗</span></button>
            <button type="button" onClick={() => chooseMobileTool('objects')}>Objects <span aria-hidden="true">↗</span></button>
          </section>
          <section className="mobile-exhibition" data-studio-tool="more">
            <p className="tool-label">Project details</p>
            <label>
              Project title
              <input
                maxLength={100}
                value={draft.title}
                onChange={(event) => update("title", event.target.value)}
              />
            </label>
            <label>
              Creator name
              <input
                maxLength={100}
                value={draft.artist}
                onChange={(event) => update("artist", event.target.value)}
              />
            </label>
          </section>
          <section className="studio-mobile-actions" data-studio-tool="more" aria-label="Studio actions">
            <div className="studio-mobile-actions__history" role="group" aria-label="Draft history">
              <button type="button" onClick={undoDraft} disabled={!canUndo}>
                Undo
              </button>
              <button type="button" onClick={redoDraft} disabled={!canRedo}>
                Redo
              </button>
            </div>
          </section>
          <Accordion title="Design direction" tool="more" mobileActive={mobileTool === 'more'}>
            <div className="placement">
              <label>Style
                <select aria-label="Curation style" value={curationStyle} onChange={(event) => setCurationStyle(event.target.value as CurationStyle)}>
                  <option value="auto">Surprise me</option>
                  <option value="quiet">Quiet & light</option>
                  <option value="warm">Earth & timber</option>
                  <option value="bold">Sculptural contrast</option>
                </select>
              </label>
              <label>Change
                <select aria-label="Curation scope" value={curationScope} onChange={(event) => setCurationScope(event.target.value as CurationScope)}>
                  <option value="room">Surfaces & objects</option>
                  <option value="all">Include artwork layout</option>
                  <option value="objects">Objects only</option>
                </select>
              </label>
            </div>
            <p className="object-help">Uses local color sampling and placement rules. No artwork is sent to an AI service. Locked artworks stay in place; Undo restores the previous design.</p>
            <button className="catalog-control" onClick={() => void runAutoArrange()} disabled={curating || uploading}>
              {curating ? "Arranging…" : "Generate local variation"}
            </button>
          </Accordion>
          <section data-studio-tool="artwork">
            <p className="tool-label">01 · Artwork</p>
            <label
              className={`upload ${uploading ? "is-uploading" : ""}`}
              aria-busy={uploading}
            >
              <input
                className="visually-hidden"
                type="file"
                aria-label="Upload artwork images"
                accept="image/*,.heic,.heif"
                multiple
                disabled={uploading}
                onChange={(event) => {
                  const input = event.currentTarget;
                  void upload(input.files).finally(() => {
                    input.value = "";
                  });
                }}
              />
              <span aria-hidden="true">{uploading ? "◌" : "＋"}</span>
              <strong>
                {uploading ? "Preparing artwork…" : "Upload artwork"}
              </strong>
              <small>
                {uploading
                  ? `Preparing ${uploadProgress?.current ?? 0} of ${uploadProgress?.total ?? 0}`
                  : `JPG, PNG, WebP or HEIC · up to ${maxArtworks}`}
              </small>
              {uploading && uploadProgress && uploadProgress.total > 0 && (
                <progress
                  value={uploadProgress.current}
                  max={uploadProgress.total}
                  aria-label={`Preparing artwork ${uploadProgress.current} of ${uploadProgress.total}`}
                />
              )}
            </label>
            {uploadError && (
              <p className="upload-error" role="alert">
                {uploadError}
              </p>
            )}
            {!uploading && uploadReadyCount > 0 && (
              <p className="upload-ready" role="status">
                {uploadReadyCount} {uploadReadyCount === 1 ? "artwork is" : "artworks are"} ready to place.
              </p>
            )}
            <div className="artwork-list">
              {draft.artworks.map((artwork, index) => (
                <button
                  key={artwork.id}
                  className={`${selectedId === artwork.id ? "active" : ""} ${artwork.hidden ? "is-hidden" : ""}`}
                  aria-pressed={selectedId === artwork.id}
                  onClick={() => openArtwork(artwork.id)}
                >
                  <img src={artwork.src} alt="" />
                  <span>
                    {String(index + 1).padStart(2, "0")} · {artwork.title}
                    {(artwork.locked || artwork.hidden) && (
                      <small>
                        {artwork.locked ? "Locked" : ""}
                        {artwork.locked && artwork.hidden ? " · " : ""}
                        {artwork.hidden ? "Hidden" : ""}
                      </small>
                    )}
                  </span>
                </button>
              ))}
            </div>
            {selected && selectedBounds && (
              <div className="placement">
                <button
                  type="button"
                  className="inspector-done"
                  onClick={closeSelectionInspector}
                >
                  Done editing artwork
                </button>
                <WallPicker
                  key={selected.id + selected.wall}
                  onPreview={requestWallFocus}
                  templateId={draft.templateId}
                  artworks={draft.artworks}
                  activeWall={selected.wall}
                  locked={selected.locked}
                  onChoose={changeArtworkWall}
                />
                <p className="placement-guide">
                  <span>
                    <strong>
                      Preview a wall, then move your artwork.
                    </strong>
                    <br />
                    {placementNotice ??
                      "Move here finds free space. You can also click a point on the wall or drag the work."}
                  </span>
                </p>
                <label>
                  Title
                  <input
                    type="text"
                    value={selected.title}
                    maxLength={80}
                    onChange={(event) =>
                      updateArtwork({ title: event.target.value })
                    }
                  />
                </label>
                <label>
                  Year
                  <input
                    type="text"
                    value={selected.year ?? ""}
                    maxLength={12}
                    placeholder="2026"
                    onChange={(event) =>
                      updateArtwork({ year: event.target.value })
                    }
                  />
                </label>
                <label>
                  Medium
                  <input
                    type="text"
                    value={selected.medium ?? ""}
                    maxLength={80}
                    placeholder="Oil on canvas"
                    onChange={(event) =>
                      updateArtwork({ medium: event.target.value })
                    }
                  />
                </label>
                <label>
                  Original dimensions
                  <input
                    type="text"
                    value={selected.dimensions ?? ""}
                    maxLength={80}
                    placeholder="120 × 90 cm"
                    onChange={(event) =>
                      updateArtwork({ dimensions: event.target.value })
                    }
                  />
                </label>
                <label className="placement-note">
                  Artwork note
                  <textarea
                    value={selected.description ?? ""}
                    maxLength={240}
                    placeholder="A short note visitors can read…"
                    onChange={(event) =>
                      updateArtwork({ description: event.target.value })
                    }
                  />
                </label>
                <div
                  className="artwork-state-actions"
                  role="group"
                  aria-label="Artwork state"
                >
                  <button
                    type="button"
                    className={selected.locked ? "active" : ""}
                    aria-pressed={Boolean(selected.locked)}
                    onClick={() => updateArtwork({ locked: !selected.locked })}
                  >
                    {selected.locked ? "Unlock placement" : "Lock placement"}
                  </button>
                  <button
                    type="button"
                    className={selected.hidden ? "active" : ""}
                    aria-pressed={Boolean(selected.hidden)}
                    onClick={() => updateArtwork({ hidden: !selected.hidden })}
                  >
                    {selected.hidden ? "Show in gallery" : "Hide in gallery"}
                  </button>
                </div>
                <p className="inspector-subhead">Frame</p>
                <FinishPalette
                  options={ARTWORK_FRAME_OPTIONS}
                  value={selected.frame ?? "black"}
                  onChange={(frame) => updateArtwork({ frame })}
                />
                <p className="inspector-subhead">Mat</p>
                <FinishPalette
                  options={ARTWORK_MAT_OPTIONS}
                  value={selected.mat ?? "none"}
                  onChange={(mat) => updateArtwork({ mat })}
                />
                <label>
                  Move to wall
                  <select
                    value={selected.wall}
                    disabled={selected.locked}
                    onChange={(event) =>
                      changeArtworkWall(event.target.value as WallId)
                    }
                  >
                    {availableWalls(draft.templateId).map(wall => (
                      <option key={wall} value={wall}>{wallLabel(draft.templateId, wall)}</option>
                    ))}
                  </select>
                </label>
                {previousWork && editTarget && (
                  <div className="studio-height-review">
                    <span>Centre height · r{editTarget.revision} {previousWork.y.toFixed(2)} m</span>
                    <strong>Draft {selected.y.toFixed(2)} m</strong>
                    <button type="button" disabled={selected.locked || selected.y === previousWork.y}
                      onClick={() => placeArtwork(selected.id, selected.wall, selected.x, previousWork.y)}>
                      Restore height
                    </button>
                  </div>
                )}
                <Range
                  label="Horizontal"
                  unit="m"
                  min={selectedBounds.min}
                  max={selectedBounds.max}
                  step={PLACEMENT_GRID_STEP_METRES}
                  value={selected.x}
                  disabled={selected.locked}
                  onChange={(x) => updateArtwork({ x })}
                />
                <Range
                  label="Centre height"
                  unit="m"
                  min={1}
                  max={Math.max(
                    3.6,
                    roomTemplate.height -
                      (isShortGalleryWall(selected.wall) ? 1.25 : 0.75),
                  )}
                  step={PLACEMENT_GRID_STEP_METRES}
                  value={selected.y}
                  disabled={selected.locked}
                  onChange={(y) => updateArtwork({ y })}
                />
                <Range
                  label="Artwork height"
                  unit="m"
                  min={0.69}
                  max={2.46}
                  step={PLACEMENT_GRID_STEP_METRES}
                  value={selectedSize?.height ?? 1.5}
                  disabled={selected.locked}
                  onChange={(height) => updateArtwork({ scale: height / 1.5 })}
                />
                <p className="artwork-dimensions" aria-live="polite">
                  <span>Displayed size</span>
                  <strong>
                    {Math.round((selectedSize?.width ?? 0) * 100)} ×{" "}
                    {Math.round((selectedSize?.height ?? 0) * 100)} cm
                  </strong>
                  <small>
                    Aspect ratio stays locked to the uploaded image.
                  </small>
                  {selectedPresentation && (
                    <small>
                      Mounted size: {Math.round(selectedPresentation.outerWidth * 100)} ×{" "}
                      {Math.round(selectedPresentation.outerHeight * 100)} cm.
                    </small>
                  )}
                </p>
                <div
                  className="placement-actions"
                  role="group"
                  aria-label="Artwork placement shortcuts"
                >
                  <button
                    type="button"
                    onClick={() => requestWallFocus(selected.wall)}
                  >
                    Focus selected
                  </button>
                  <button
                    type="button"
                    disabled={selected.locked}
                    onClick={() => alignSelectedArtwork("left")}
                  >
                    Align left
                  </button>
                  <button
                    type="button"
                    disabled={selected.locked}
                    onClick={() => alignSelectedArtwork("center")}
                  >
                    Center on wall
                  </button>
                  <button
                    type="button"
                    disabled={selected.locked}
                    onClick={() => alignSelectedArtwork("right")}
                  >
                    Align right
                  </button>
                  <button
                    type="button"
                    disabled={selected.locked}
                    onClick={() =>
                      placeArtwork(
                        selected.id,
                        selected.wall,
                        selected.x,
                        DEFAULT_ARTWORK_EYE_LINE_METRES,
                      )
                    }
                  >
                    Eye line 1.75 m
                  </button>
                  <button
                    type="button"
                    disabled={selected.locked}
                    onClick={distributeSelectedWall}
                  >
                    Space this wall
                  </button>
                  <button
                    type="button"
                    disabled={selected.locked}
                    onClick={() => {
                      const placement = findAvailableArtworkPlacement(
                        draftRef.current,
                        selected.id,
                        selected.wall,
                        0,
                        DEFAULT_ARTWORK_EYE_LINE_METRES,
                      );
                      if (!placement) {
                        setPlacementError(
                          "No safe reset position is available on this wall.",
                        );
                        return;
                      }
                      placeArtwork(
                        selected.id,
                        placement.wall,
                        placement.x,
                        placement.y,
                      );
                    }}
                  >
                    Reset placement
                  </button>
                  <button
                    type="button"
                    onClick={duplicateSelectedArtwork}
                    disabled={draft.artworks.length >= maxArtworks}
                  >
                    Duplicate
                  </button>
                </div>
                <button
                  className="remove"
                  onClick={() => {
                    update(
                      "artworks",
                      draft.artworks.filter((item) => item.id !== selectedId),
                    );
                    setSelectedId(undefined);
                  }}
                >
                  Remove artwork
                </button>
              </div>
            )}
          </section>
          <Accordion title="02 · Walls" tool="walls" mobileActive={mobileTool === 'walls'}>
            <p className="object-help">Choose a finish to see it on the walls.</p>
            <FinishPalette
              options={WALL_OPTIONS}
              value={draft.wall}
              onChange={(value) => update("wall", value)}
              onDone={finishMaterialEditing}
            />
          </Accordion>
          <Accordion title="03 · Floor" tool="floor" mobileActive={mobileTool === 'floor'}>
            <p className="object-help">Compare finishes in the room. Undo restores the previous floor.</p>
            <FinishPalette
              options={FLOOR_OPTIONS}
              value={draft.floor}
              onChange={(value) => update("floor", value)}
              onDone={finishMaterialEditing}
            />
          </Accordion>
          <Accordion title="04 · Ceiling design" tool="ceiling" mobileActive={mobileTool === 'ceiling'}>
            <p className="object-help">Look up in Walk preview to see the ceiling.</p>
            <FinishPalette
              options={CEILING_OPTIONS}
              value={draft.ceiling ?? "gallery"}
              onChange={(value) => update("ceiling", value)}
              onDone={finishMaterialEditing}
            />
          </Accordion>
          <Accordion title="05 · Lighting" tool="lighting" mobileActive={mobileTool === 'lighting'}>
            <p className="object-help">Each spotlight follows its artwork as you move it.</p>
            <FinishPalette
              options={LIGHTING_OPTIONS}
              value={draft.lighting}
              onChange={(value) => update("lighting", value)}
              onDone={finishMaterialEditing}
            />
          </Accordion>
          <Accordion title="06 · Objects" tool="objects" mobileActive={mobileTool === 'objects'}>
            <p className="object-help">
              Choose an object to add or edit it. Drag it in the room or click the floor to place it.
            </p>
            <p
              className={`object-limit ${draft.decor.length >= MAX_DECOR_OBJECTS ? "is-full" : ""}`}
              aria-live="polite"
            >
              {draft.decor.length} / {MAX_DECOR_OBJECTS} objects
              {draft.decor.length >= MAX_DECOR_OBJECTS
                ? " · Remove one to add another."
                : ""}
            </p>
            <input type="search" className="catalog-control" aria-label="Find an object" placeholder="Find an object…" value={objectSearch} onChange={(event) => setObjectSearch(event.target.value)} />
            {!matchingObjects.length && (
              <button type="button" className="catalog-control" onClick={() => setObjectSearch("")}>No matches · Show all objects</button>
            )}
            <div className="object-grid">
              {matchingObjects.map((item) => (
                <button
                  key={item.id}
                  disabled={draft.decor.length >= MAX_DECOR_OBJECTS && !catalogObject(draft.decor, item.id)}
                  aria-pressed={Boolean(catalogObject(draft.decor, item.id))}
                  onClick={() => addDecor(item.id)}
                >
                  <span
                    className={`object-thumbnail object-thumbnail--${item.id}`}
                    aria-hidden="true"
                  />
                  <span>
                    <strong>{item.name}</strong>
                    <small>{catalogObject(draft.decor, item.id) ? "In room · Select to edit" : item.size}</small>
                  </span>
                </button>
              ))}
            </div>
            <div className="decor-list">
              {draft.decor.map((item, index) => (
                <button
                  key={item.id}
                  className={selectedDecorId === item.id ? "active" : ""}
                  aria-pressed={selectedDecorId === item.id}
                  onClick={() => selectDecor(item.id)}
                >
                  {String(index + 1).padStart(2, "0")} · {decorName(item.type)}
                </button>
              ))}
            </div>
            {selectedDecor && (
              <div className="placement">
                <button
                  type="button"
                  className="inspector-done"
                  onClick={closeSelectionInspector}
                >
                  Done editing object
                </button>
                <p className="direct-place-note">
                  <span>Direct placement active</span>
                  {placementNotice ??
                    "Drag the selected object in the room or click the floor."}
                </p>
                <Range
                  label="Left / right"
                  unit="m"
                  min={-decorLimitX}
                  max={decorLimitX}
                  step={PLACEMENT_GRID_STEP_METRES}
                  value={selectedDecor.x}
                  onChange={(x) => updateDecor({ x })}
                />
                <Range
                  label="Forward / back"
                  unit="m"
                  min={-decorLimitZ}
                  max={decorLimitZ}
                  step={PLACEMENT_GRID_STEP_METRES}
                  value={selectedDecor.z}
                  onChange={(z) => updateDecor({ z })}
                />
                <Range
                  label="Rotation"
                  unit="°"
                  displayMultiplier={180 / Math.PI}
                  min={0}
                  max={Math.PI * 2}
                  step={Math.PI / 36}
                  value={selectedDecor.rotation}
                  onChange={(rotation) => updateDecor({ rotation })}
                />
                <Range
                  label="Size"
                  unit="×"
                  min={0.5}
                  max={1.8}
                  step={0.05}
                  value={selectedDecor.scale}
                  onChange={(scale) => updateDecor({ scale })}
                />
                {[
                  "olive",
                  "monstera",
                  "ficus",
                  "snake-plant",
                ].includes(selectedDecor.type) && (
                  <>
                    <p className="inspector-subhead">Plant pot</p>
                    <div className="choices pot-finish-choices">
                      <button
                        className={(selectedDecor.potColor ?? "light") === "light" ? "active" : ""}
                        aria-pressed={(selectedDecor.potColor ?? "light") === "light"}
                        onClick={() => updateDecor({ potColor: "light" })}
                      >
                        Light stone
                      </button>
                      <button
                        className={selectedDecor.potColor === "black" ? "active" : ""}
                        aria-pressed={selectedDecor.potColor === "black"}
                        onClick={() => updateDecor({ potColor: "black" })}
                      >
                        Matte black
                      </button>
                    </div>
                  </>
                )}
                <button
                  className="remove"
                  onClick={() => {
                    update(
                      "decor",
                      draft.decor.filter((item) => item.id !== selectedDecorId),
                    );
                    setSelectedDecorId(undefined);
                  }}
                >
                  Remove object
                </button>
              </div>
            )}
          </Accordion>
        </aside>
        <MobileStudioTools active={toolSheet === 'peek' ? null : mobileTool} onChoose={chooseMobileTool} buttons={toolDockButtons} />
        <section className="canvas-wrap">
          {/* Keep the template preview during recovery. Never mount a fixed template over a scan. */}
          {(storageReady || (recoveryDraft && !recoveryDraft.draft.scan)) && <GalleryScene
            draft={draft}
            selectedId={selectedId}
            selectedDecorId={selectedDecorId}
            focusWall={wallFocus}
            onSelect={selectArtwork}
            onSelectDecor={selectDecor}
            onMoveDecor={placeDecor}
            onMoveArtwork={placeArtwork}
            onViewPlacementChange={rememberDecorInsertion}
            onCaptureReady={rememberSceneCapture}
            onEditorModeChange={handleEditorModeChange}
            artworkCount={editorDirectoryArtworks.length}
            artworkDirectoryExpanded={editorDirectoryOpen}
            artworkButtonRef={editorDirectoryButton}
            onOpenArtworkDirectory={() => setEditorDirectoryOpen(true)}
          />}
          {visibleEditorMode === "walk" && !draft.scan && (
            <div className="draft-preview-status" role="status">
              <strong>Draft preview</strong>
              <span>Changes are not live</span>
            </div>
          )}
          <div className="canvas-badge">
            <span>{visibleEditorMode === "walk" ? "Draft preview" : "Editing"}</span>
            {roomTemplate.name}
          </div>
          {curating && (
            <div
              className="ai-curation-overlay"
              role="status"
              aria-live="polite"
            >
              <p>Auto-arrange</p>
              <h2>Creating a local variation</h2>
              <small>Local rules · No AI service.</small>
            </div>
          )}
          {(curationReport || curationError) && !curating && (
            <div
              className={`ai-curation-result ${curationError ? "is-error" : ""}`}
              role="status"
            >
              <button
                className="ai-result-close"
                onClick={() => {
                  setCurationReport(undefined);
                  setCurationError(undefined);
                }}
                aria-label="Close auto-arrange result"
              >
                ×
              </button>
              <span>
                {curationError ? "Auto-arrange" : "Arranged locally ✦"}
              </span>
              {curationError ? (
                <p>{curationError}</p>
              ) : (
                <>
                  <h3>{curationReport?.mood}</h3>
                  <p>
                    {curationReport?.placementCount ? `${curationReport.placementCount} artworks composed · ` : ""}
                    {curationReport?.decorCount} objects placed
                    <br />
                    {curationReport?.palette}
                  </p>
                  <p>{curationReport?.rationale}</p>
                  <button className="ai-undo" onClick={() => void runAutoArrange()}>Another variation</button>
                </>
              )}
              {curationAppliedDraft === draft && !curationError && (
                <button className="ai-undo" onClick={() => draftRef.current === curationAppliedDraft && undoDraft()}>
                  Undo auto-arrange
                </button>
              )}
            </div>
          )}
        </section>
      </div>
      {editorDirectoryOpen && (
        <ArtworkDirectory
          exhibitionTitle={draft.title}
          artist={draft.artist}
          artworks={editorDirectoryArtworks}
          sourceNote="Preview the same artwork information visitors receive after publishing."
          unavailable={false}
          returnFocus={editorDirectoryButton}
          onClose={() => setEditorDirectoryOpen(false)}
        />
      )}
      {recoveryDraft && (
        <RecoveryDialog
          stored={recoveryDraft}
          onRecover={recoverSavedDraft}
          onDiscard={startFreshDraft}
        />
      )}
      {publishReviewOpen && (
        <PublishReviewDialog
          scan={draft.scan}
          issues={publishIssues}
          blockers={publishBlockers.length}
          publishing={publishing}
          publishStatus={publishStatus}
          publishError={publishError}
          coverSrc={publishCover}
          captureUnavailable={captureUnavailable}
          identityReady={identityReady}
          artworks={draft.artworks}
          previousWorks={previousWorks}
          visibility={publishVisibility}
          exploreListed={publishExploreListed}
          creatorProfileListed={publishCreatorProfileListed}
          editing={editTarget}
          accountEligible={isVerifiedAccount(accountSession)}
          guestEligible={!editTarget && (!accountSession || accountSession.isAnonymous)}
          onVisibilityChange={(visibility) => {
            setPublishVisibility(visibility);
            if (visibility !== "public") {
              setPublishExploreListed(false);
              setPublishCreatorProfileListed(false);
            }
          }}
          onExploreListedChange={setPublishExploreListed}
          onCreatorProfileListedChange={setPublishCreatorProfileListed}
          onOpenAccount={() => {
            resumePublishAfterAccount.current = true;
            setPublishReviewOpen(false);
            setAccountOpen(true);
          }}
          returnFocus={publishButton}
          onClose={closePublishReview}
          onPublish={() => void publish()}
          onFocusIssue={focusReviewIssue}
        />
      )}
    </main>
  );
}

function RecoveryDialog({
  stored,
  onRecover,
  onDiscard,
}: {
  stored: StoredGalleryDraft;
  onRecover: () => void;
  onDiscard: () => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  useDialogFocus(dialog, onRecover);
  const savedAt = new Date(stored.savedAt);
  return (
    <div className="editor-modal-backdrop">
      <section
        ref={dialog}
        className="editor-modal recovery-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="recovery-title"
        tabIndex={-1}
      >
        <p className="eyebrow">Local draft found</p>
        <h2 id="recovery-title">Continue where you left off?</h2>
        <p>
          Your {stored.draft.artworks.length}-artwork draft was saved on{" "}
          {savedAt.toLocaleDateString(undefined, {
            day: "numeric",
            month: "short",
          })}{" "}
          at{" "}
          {savedAt.toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
          })}
          .
        </p>
        <div className="editor-modal-actions">
          <button className="button button--dark" onClick={onRecover}>
            Recover draft
          </button>
          <button className="text-link" onClick={onDiscard}>
            Start fresh
          </button>
        </div>
      </section>
    </div>
  );
}

function PublishReviewDialog({
  scan,
  issues,
  blockers,
  publishing,
  publishStatus,
  publishError,
  coverSrc,
  captureUnavailable,
  identityReady,
  artworks,
  previousWorks,
  visibility,
  exploreListed,
  creatorProfileListed,
  editing,
  accountEligible,
  guestEligible,
  returnFocus,
  onClose,
  onPublish,
  onFocusIssue,
  onVisibilityChange,
  onExploreListedChange,
  onCreatorProfileListedChange,
  onOpenAccount,
}: {
  scan?: GalleryDraft["scan"];
  issues: PublishReviewIssue[];
  blockers: number;
  publishing: boolean;
  publishStatus: PublishStatus;
  publishError?: string;
  coverSrc?: string;
  captureUnavailable: boolean;
  identityReady: boolean;
  artworks: Artwork[];
  previousWorks: ReturnType<typeof previousArtworkStates>;
  visibility: GalleryVisibility;
  exploreListed: boolean;
  creatorProfileListed: boolean;
  editing?: GalleryEditTarget;
  accountEligible: boolean;
  guestEligible: boolean;
  returnFocus: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  onPublish: () => void;
  onFocusIssue: (issue: PublishReviewIssue) => void;
  onVisibilityChange: (visibility: GalleryVisibility) => void;
  onExploreListedChange: (listed: boolean) => void;
  onCreatorProfileListedChange: (listed: boolean) => void;
  onOpenAccount: () => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  useDialogFocus(dialog, onClose, returnFocus);
  const warnings = issues.filter(
    (issue) => issue.severity === "warning",
  ).length;
  const removedWorks = Array.from(previousWorks).filter(
    ([id, work]) => !work.hidden && !artworks.some((art) => art.id === id),
  );
  const publicReviewCopy = editing?.visibility === "public"
    ? "This update requires a new review for search and listings."
    : "";
  return (
    <div className="editor-modal-backdrop">
      <section
        ref={dialog}
        className={`editor-modal publish-review${guestEligible ? " publish-review--guest" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="publish-review-title"
        aria-describedby="publish-review-summary"
        tabIndex={-1}
      >
        <button
          className="editor-modal-close"
          onClick={onClose}
          disabled={publishing}
          aria-label="Close publish review"
        >
          ×
        </button>
        <p className="eyebrow">{editing ? "Live update review" : "Pre-publish review"}</p>
        <h2 id="publish-review-title">Check the visitor experience.</h2>
        <p id="publish-review-summary">
          {blockers
            ? `${blockers} issue${blockers === 1 ? "" : "s"} must be fixed before publishing.`
            : warnings
              ? `Geometry passed. ${warnings} optional metadata improvement${warnings === 1 ? "" : "s"} remain.`
              : "Everything is ready for visitors."}
        </p>
        <div className="publish-review-status" aria-live="polite">
          <span className={blockers ? "is-error" : "is-ready"}>
            {blockers ? `${blockers} blocked` : "Geometry valid ✓"}
          </span>
          <span>
            {warnings} warning{warnings === 1 ? "" : "s"}
          </span>
        </div>
        {scan && <p className="studio-review-note">Visitors receive the room dimensions ({scan.width} × {scan.depth} × {scan.height} m), colours, openings and visible furniture. Hidden furniture and scan photos stay on this device.</p>}
        <div className="publish-cover-review">
          {coverSrc ? (
            <img
              src={coverSrc}
              alt="Space preview image captured from the current Studio view"
            />
          ) : (
            <span aria-live="polite">{captureUnavailable ? "Preview unavailable" : "Rendering Space preview image…"}</span>
          )}
          <p>
            <strong>Space preview image</strong>
            {captureUnavailable
              ? "The first visible artwork can be used if the Studio view is unavailable."
              : "Captured from this Studio view."}
            {guestEligible || editing?.guestPublication
              ? " Direct-link preview and, if approved, Explore. No Creator profile."
              : " Direct-link preview and, if approved, requested listings."}
          </p>
        </div>
        {artworks.length > 0 && (
          <details className="studio-review-works">
            <summary>{artworks.filter(art => !art.hidden).length} visible · {artworks.filter(art => art.hidden).length} hidden
              {removedWorks.length > 0 ? ` · ${removedWorks.length} removed` : ""} · Review works</summary>
            <ul>
              {artworks.map(art => {
                const previous = previousWorks.get(art.id);
                return (
                  <li key={art.id}>
                    <span>{art.title || "Untitled artwork"}</span>
                    <strong>
                      {art.hidden ? "Hidden" : previous?.hidden ? "Shown again" :
                        editing && previousWorks.size && !previous ? "New" : "Visible"}
                    </strong>
                  </li>
                );
              })}
              {removedWorks.map(([id, art]) => (
                <li key={id}><span>{art.title || "Untitled artwork"}</span><strong>Removed</strong></li>
              ))}
            </ul>
          </details>
        )}
        {issues.length > 0 && (
          <ul className="publish-review-list">
            {issues.map((issue) => (
              <li key={issue.id} className={`is-${issue.severity}`}>
                <span>{issue.severity === "error" ? "!" : "i"}</span>
                <div>
                  <strong>{issue.title}</strong>
                  <p>{issue.detail}</p>
                </div>
                <button disabled={publishing} aria-label={`Fix ${issue.title}`} onClick={() => onFocusIssue(issue)}>Fix</button>
              </li>
            ))}
          </ul>
        )}
        {!identityReady ? null : guestEligible ? (
          <div className="publish-account-gate">
            <span aria-hidden="true">7</span>
            <div>
              <strong>Publish as a guest. No signup needed.</strong>
              <p>No profile. Request up to 7 days in Explore; listing starts only if approved. The link stays live during the 365-day hosting preview.</p>
              <p>Create an account in this browser to keep control and make updates. Signing into an existing account does not transfer this Space.</p>
              <button type="button" className="text-link" disabled={publishing} onClick={onOpenAccount}>Create an account instead →</button>
            </div>
          </div>
        ) : !accountEligible ? (
          <div className="publish-account-gate">
            <span aria-hidden="true">L</span>
            <div>
              <strong>{editing ? "Create an account to update this Space." : "Verify your account to publish."}</strong>
              <p>Keep your existing Project and identity. Use Google or verify your {PRODUCT_BRAND.name} account to continue.</p>
            </div>
          </div>
        ) : editing ? (
          <div className="publish-edit-target">
            <strong>Same Space. Same share URL.</strong>
            <span>
              {visibilityLabel[editing.visibility]} · Revision {editing.revision + 1} · Visibility, placements and expiry stay unchanged.
              {publicReviewCopy ? ` ${publicReviewCopy}` : ""}
            </span>
            <span>
              {editing.visibility === "public"
                ? `Explore ${editing.exploreListed === false ? "off" : "requested"} · Hub profile ${editing.creatorProfileListed === false || editing.guestPublication ? "off" : "requested"}`
                : "This Space stays off Explore and public profiles."}
            </span>
          </div>
        ) : <fieldset className="publish-visibility" disabled={publishing}>
          <legend>Visibility and duration</legend>
          {(["public", "unlisted", "private"] as GalleryVisibility[]).map(
            (option) => {
              const description =
                option === "public"
                  ? "Anyone can open this Space · Account preview"
                  : option === "unlisted"
                    ? "Anyone with the link · Account preview"
                    : "Owner and invited accounts · Account preview";
              return (
                <label key={option}>
                  <input
                    type="radio"
                    name="visibility"
                    value={option}
                    checked={visibility === option}
                    onChange={() => onVisibilityChange(option)}
                  />
                  <span><strong>{visibilityLabel[option]}</strong>{description}</span>
                </label>
              );
            },
          )}
          <small>Billing is not active. Account Spaces use an extended preview period for now.</small>
        </fieldset>}
        {identityReady && !editing && (
          <fieldset className="publish-visibility publish-placement" disabled={publishing || (!guestEligible && visibility !== "public")}>
            <legend>Where this Space appears</legend>
            <label>
              <input
                type="checkbox"
                checked={exploreListed}
                onChange={(event) => onExploreListedChange(event.target.checked)}
              />
              <span>
                <strong>Request Explore placement</strong>
                {guestEligible ? "Up to 7 days from first publication, if approved." : "Homepage Explore request; visible only if approved."}
              </span>
            </label>
            {!guestEligible && <label>
              <input
                type="checkbox"
                checked={creatorProfileListed}
                onChange={(event) => onCreatorProfileListedChange(event.target.checked)}
              />
              <span>
                <strong>Request Creator Hub placement</strong>
                Requires an approved Space and a public Creator profile.
              </span>
            </label>}
            {!guestEligible && visibility !== "public" && (
              <small>Placements were cleared. If you switch back to Public, choose them again.</small>
            )}
            {visibility === "public" && (
              <small>Placement choices save with publication; listings start only if approved.</small>
            )}
          </fieldset>
        )}
        <p className="studio-review-note">Publishing creates no Hub post. Share from My Spaces when you are ready.</p>
        {publishError && (
          <p className="publish-review-error" role="alert">
            {publishError}
          </p>
        )}
        <div className="editor-modal-actions">
          <button
            className="publish-button"
            onClick={accountEligible || guestEligible ? onPublish : onOpenAccount}
            disabled={
              publishing
              || !identityReady
              || ((accountEligible || guestEligible) && blockers > 0)
            }
          >
            {!identityReady
              ? publishError ? "Review required" : "Checking account…"
              : publishStatus === "preparing"
              ? "Preparing Space preview image…"
              : publishStatus === "publishing"
                ? "Publishing…"
                : !accountEligible && !guestEligible
                  ? "Sign in to publish"
                  : publishStatus === "error"
                  ? "Retry publishing"
                  : editing
                    ? editing.visibility === "public" ? "Update & send for review" : "Update live Space"
                    : guestEligible ? "Publish as guest"
                    : `Publish ${visibilityLabel[visibility].toLowerCase()} Space`}
          </button>
          <button className="text-link" onClick={onClose} disabled={publishing}>
            Back to editor
          </button>
        </div>
      </section>
    </div>
  );
}

function WallPicker({
  templateId,
  artworks,
  activeWall,
  locked,
  onPreview,
  onChoose,
}: {
  templateId: TemplateId;
  artworks: Artwork[];
  activeWall: WallId;
  locked?: boolean;
  onPreview: (wall: WallId) => void;
  onChoose: (wall: WallId) => void;
}) {
  const walls = availableWalls(templateId);
  const [viewedWall, setViewedWall] = useState(activeWall);
  return (
    <div className="wall-picker">
      <div className="wall-picker__intro">
        <div>
          <strong>Preview a wall</strong>
          <p>Hanging on {wallLabel(templateId, activeWall)}.</p>
        </div>
        <span className="wall-picker__count">{artworks.length}</span>
      </div>
      <div
        className="wall-picker__grid"
        role="group"
        aria-label="Choose artwork wall"
      >
        {walls.map((wall) => {
          const count = artworks.filter((item) => item.wall === wall).length;
          return (
            <button
              type="button"
              key={wall}
              className={viewedWall === wall ? "active" : ""}
              aria-pressed={viewedWall === wall}
              onClick={() => {
                setViewedWall(wall);
                onPreview(wall);
              }}
            >
              {wallLabel(templateId, wall)} · {count}
            </button>
          );
        })}
      </div>
      {viewedWall !== activeWall && (
        <button type="button" disabled={locked} className="studio-wall-confirm" onClick={() => onChoose(viewedWall)}>
          {locked ? "Unlock placement to move" : `Move here · ${wallLabel(templateId, viewedWall)}`}
        </button>
      )}
    </div>
  );
}

function Range({
  label,
  unit,
  min,
  max,
  step,
  value,
  disabled = false,
  displayMultiplier = 1,
  onChange,
}: {
  label: string;
  unit: "m" | "°" | "×";
  min: number;
  max: number;
  step: number;
  value: number;
  disabled?: boolean;
  displayMultiplier?: number;
  onChange: (value: number) => void;
}) {
  // Keep the draft unchanged until a numeric edit is complete. A leading
  // minus sign or decimal point must survive the next keystroke.
  const [entry, setEntry] = useState<string>();
  const displayed = value * displayMultiplier;
  const displayStep = step * displayMultiplier;
  const precision = unit === "°" ? 0 : 2;
  const valueText =
    unit === "×"
      ? `${displayed.toFixed(precision)}×`
      : `${displayed.toFixed(precision)} ${unit}`;
  return (
    <div className="range-field">
      <span className="range-caption">
        <span>{label}</span>
        <output>{valueText}</output>
      </span>
      <span className="range-controls">
        <input
          aria-label={label}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-valuetext={valueText}
          onChange={(event) => onChange(+event.target.value)}
        />
        <span className="range-number">
          <input
            type="number"
            aria-label={`${label} numeric value in ${unit === "×" ? "scale" : unit === "°" ? "degrees" : "metres"}`}
            min={min * displayMultiplier}
            max={max * displayMultiplier}
            step={displayStep}
            value={entry ?? displayed.toFixed(precision)}
            disabled={disabled}
            onFocus={event => event.currentTarget.select()}
            onChange={event => setEntry(event.currentTarget.value)}
            onKeyDown={event => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape" && entry !== undefined) {
                event.stopPropagation();
                setEntry(undefined);
              }
            }}
            onBlur={event => {
              const next = event.currentTarget.valueAsNumber / displayMultiplier;
              if (entry && Number.isFinite(next) && next !== value)
                onChange(Math.max(min, Math.min(max, next)));
              setEntry(undefined);
            }}
          />
          <span aria-hidden="true">{unit}</span>
        </span>
      </span>
    </div>
  );
}
function Accordion({
  title,
  children,
  tool,
  mobileActive,
}: {
  title: string;
  children: React.ReactNode;
  tool?: StudioTool;
  mobileActive?: boolean;
}) {
  return (
    <details data-studio-tool={tool} open={mobileActive || undefined}
      onToggle={({ currentTarget: panel }) => {
        if (mobileActive || !panel.open || usesCompactInteractionLayout()) return;
        panel.scrollIntoView({ block: "nearest", behavior: "instant" });
      }}>
      <summary>
        {title}
        <span aria-hidden="true" />
      </summary>
      <div className="detail-content">{children}</div>
    </details>
  );
}

function SpaceLoadingPoster() {
  return <SpaceLoading detail="Loading the room and collection…" />;
}

function PublishedGallery({ id }: { id: string }) {
  const viewer = useRef<HTMLElement>(null);
  const directoryButton = useRef<HTMLButtonElement>(null);
  const entryWorksButton = useRef<HTMLButtonElement>(null);
  const serverSpaceState = document
    .querySelector('meta[name="lieuva:space-state"]')
    ?.getAttribute("content");
  const [loadState, setLoadState] = useState<GalleryLoadState>(() =>
    serverSpaceState === "not-found"
      ? { status: "not-found" }
      : { status: "loading" },
  );
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [sceneRequested, setSceneRequested] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("walk");
  const [artworkFocus, setArtworkFocus] = useState<ArtworkFocus | null>(null);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const closeDirectory = useCallback(() => setDirectoryOpen(false), []);
  const [directoryFocus, setDirectoryFocus] = useState<{
    id: string;
    token: number;
  }>();
  const [accountOpen, setAccountOpen] = useState(false);
  const [artworkLoad, setArtworkLoad] = useState({ loaded: 0, total: 0, failed: false });
  const handleViewerSessionChange = useCallback((session: AccountSession | null) => {
    if (!isVerifiedAccount(session)) return;
    setAccountOpen(false);
    setLoadState({ status: "loading" });
    setLoadAttempt((attempt) => attempt + 1);
  }, []);
  const openFallbackDirectory = useCallback(() => {
    setDirectoryOpen(true);
  }, []);
  const sceneUnavailable = useViewerSceneUnavailable(
    viewer,
    loadState.status === "ready" && sceneRequested,
    openFallbackDirectory,
  );
  useEffect(() => {
    if (serverSpaceState === "not-found") return;
    let stale = false;
    galleryRepository
      .findManifest(id)
      .then(async (gallery) => {
        if (stale) return;
        if (!gallery) {
          setLoadState({ status: "not-found" });
          return;
        }
        setLoadState({ status: "ready", gallery });
        setArtworkLoad({
          loaded: gallery.artworks.filter((artwork) => Boolean(artwork.src)).length,
          total: gallery.artworks.length,
          failed: false,
        });
        try {
          const hydrated = await galleryRepository.hydrateGalleryArtworks(
            gallery,
            (next, loaded, total) => {
              if (stale) return;
              setLoadState({ status: "ready", gallery: next });
              setArtworkLoad({ loaded, total, failed: false });
            },
            loadAttempt > 0,
          );
          if (!stale) {
            setLoadState({ status: "ready", gallery: hydrated });
            setArtworkLoad({ loaded: hydrated.artworks.length, total: hydrated.artworks.length, failed: false });
          }
        } catch (error) {
          console.error("Artwork stream interrupted", error);
          if (!stale) setArtworkLoad((current) => ({ ...current, failed: true }));
        }
      })
      .catch((error) => {
        if (!(error instanceof GalleryAccessDeniedError))
          console.error("Gallery request failed", error);
        if (!stale)
          setLoadState({
            status:
              error instanceof GalleryAccessDeniedError
                ? "access-denied"
                : "error",
          });
      });
    return () => {
      stale = true;
    };
  }, [id, loadAttempt, serverSpaceState]);
  useEffect(() => {
    if (loadState.status !== "ready") return;
    applyPageMetadata(publishedSpaceMetadataPolicy({
      id: loadState.gallery.id,
      revision: loadState.gallery.revision,
      visibility: loadState.gallery.visibility,
      title: loadState.gallery.title,
      artist: loadState.gallery.artist,
      indexEligible: isPublicSpaceIndexEligible(loadState.gallery),
    }));
  }, [loadState]);
  useEffect(() => {
    if (loadState.status !== "ready") return;
    if (artworkLoad.total > 0 && artworkLoad.loaded < artworkLoad.total) return;
    trackTelemetry("published_space_ready", {
      visibility: loadState.gallery.visibility,
      count: artworkLoad.total,
    });
  }, [artworkLoad.loaded, artworkLoad.total, loadState]);
  useEffect(() => {
    if (!directoryFocus) return;
    let attempts = 0;
    let frame = 0;
    const focusSceneCanvas = () => {
      const canvas = viewer.current?.querySelector<HTMLCanvasElement>(
        ".gallery-scene canvas",
      );
      if (canvas) {
        canvas.focus({ preventScroll: true });
        return;
      }
      if (attempts++ < 60) frame = requestAnimationFrame(focusSceneCanvas);
    };
    frame = requestAnimationFrame(focusSceneCanvas);
    return () => cancelAnimationFrame(frame);
  }, [directoryFocus]);
  if (loadState.status === "loading")
    return <SpaceLoadingPoster />;
  if (loadState.status === "error")
    return (
      <main className="not-found not-found--error">
        <Logo />
        <p className="eyebrow">Connection interrupted</p>
        <h1>We couldn't open this Space.</h1>
        <p>
          The exhibition may still be live. Check your connection and try again.
        </p>
        <div className="not-found-actions">
          <button
            className="button button--light"
            onClick={() => {
              setLoadState({ status: "loading" });
              setLoadAttempt((attempt) => attempt + 1);
            }}
          >
            Try again
          </button>
          <button className="text-link" onClick={() => navigate("/")}>
            Return home
          </button>
        </div>
      </main>
    );
  if (loadState.status === "access-denied")
    return (
      <main className="not-found not-found--private">
        <Logo />
        <p className="eyebrow">Private {PRODUCT_BRAND.name} Space</p>
        <h1>Sign in to enter.</h1>
        <p>Use the verified email or Google account invited by the owner.</p>
        <div className="not-found-actions">
          <AccountButton
            open={accountOpen}
            onOpenChange={setAccountOpen}
            onSessionChange={handleViewerSessionChange}
          />
          <button className="text-link" onClick={() => navigate("/")}>
            Return home
          </button>
        </div>
      </main>
    );
  if (loadState.status === "not-found")
    return (
      <main className="not-found">
        <Logo />
        <h1>This Space isn't available.</h1>
        <p>The exhibition may have expired or been removed by its owner.</p>
        <button
          className="button button--light"
          onClick={() => navigate("/create")}
        >
          {PRODUCT_BRAND.primaryCta}
        </button>
      </main>
    );
  const gallery = loadState.gallery;
  const directoryArtworks: DirectoryArtwork[] = gallery.artworks
    .filter((artwork) => !artwork.hidden)
    .map((artwork) => ({
      id: artwork.id,
      title: artwork.title,
      artist: gallery.artist,
      description: artwork.description,
      year: artwork.year,
      image: artwork.src,
      medium: artwork.medium,
      dimensions: artwork.dimensions,
      imageAlt: `${artwork.title} by ${gallery.artist}`,
    }));
  const changeView = (value: ViewMode) => {
    setArtworkFocus(null);
    setViewMode(value);
  };
  return (
    <main ref={viewer} className="viewer">
      <header className="viewer-header">
        <Logo />
        <div className="viewer-header__identity">
          <p>{gallery.title}</p>
          {gallery.guestPublication ? <span>{gallery.artist} · Guest Space</span>
            : <CreatorAttributionLink spaceId={gallery.id} fallback={gallery.artist} />}
        </div>
        <div className="viewer-header__actions">
          <SpaceShareMenu
            compact
            url={galleryShareUrl(gallery.id, window.location.href)}
            title={gallery.title}
            creator={gallery.artist}
            visibility={gallery.visibility}
            source="published_viewer"
          />
          <FullscreenButton target={viewer} />
          <button onClick={() => navigate("/create")}>Create a Space ↗</button>
        </div>
      </header>
      {sceneRequested && (
        <GalleryScene
          draft={gallery}
          contentReady={artworkLoad.failed || artworkLoad.loaded >= artworkLoad.total}
          onRetryContent={() => setLoadAttempt((attempt) => attempt + 1)}
          visitor
          viewMode={viewMode}
          playIntro={!gallery.scan}
          focusArtwork={directoryFocus}
          onArtworkFocus={setArtworkFocus}
          onViewModeChange={changeView}
          artworkCount={directoryArtworks.length}
          artworkDirectoryExpanded={directoryOpen}
          artworkDirectoryUnavailable={sceneUnavailable}
          artworkButtonRef={directoryButton}
          onOpenArtworkDirectory={() => setDirectoryOpen(true)}
          onExitSpace={() => navigate("/")}
        />
      )}
      {(!sceneRequested || (sceneUnavailable && !directoryOpen)) && (
        <VisitorEntryChoice
          exhibitionTitle={gallery.title}
          unavailable={sceneUnavailable}
          returnFocus={entryWorksButton}
          onEnter3D={() => setSceneRequested(true)}
          onViewWorks={() => setDirectoryOpen(true)}
        />
      )}
      {sceneUnavailable && (
        <span className="visually-hidden" role="status">
          3D view unavailable. The artwork directory has opened.
        </span>
      )}
      {artworkFocus && !directoryOpen && (
        <ArtworkInfoCard
          artwork={artworkFocus}
          onClose={() => setArtworkFocus(null)}
        />
      )}
      <div className="viewer-caption">
        <p className="eyebrow">Immersive Space</p>
        <h1>{gallery.title}</h1>
        <p>by {gallery.artist}</p>
      </div>
      <MovementHint viewMode={viewMode} />
      {artworkLoad.total > 0 && artworkLoad.loaded < artworkLoad.total && (
        <p className="viewer-asset-progress" role="status">
          {artworkLoad.failed
            ? "Some artwork images could not be loaded."
            : `Preparing artwork ${artworkLoad.loaded} / ${artworkLoad.total}`}
        </p>
      )}
      {directoryOpen && (
        <ArtworkDirectory
          exhibitionTitle={gallery.title}
          artist={gallery.artist}
          artworks={directoryArtworks}
          sourceNote="Artwork images and notes are shown as supplied with this exhibition."
          unavailable={sceneUnavailable}
          returnFocus={sceneRequested ? directoryButton : entryWorksButton}
          onViewArtwork={(artworkId) => {
            setDirectoryOpen(false);
            setArtworkFocus(null);
            setSceneRequested(true);
            setViewMode("walk");
            setDirectoryFocus({ id: artworkId, token: Date.now() });
          }}
          onClose={closeDirectory}
        />
      )}
    </main>
  );
}

export default function App() {
  const [route, setRoute] = useState(routeFromLocation);
  const routeKey = `${route.page}:${route.id ?? route.handle ?? route.projectId ?? route.template ?? route.hubView ?? route.adminView ?? ""}:${route.demoArt ? "demo-art" : ""}`;
  const previousRoute = useRef(routeKey);
  useEffect(() => {
    const redirectPath = legacyCreatorHubRedirectPath(location.pathname, location.hash);
    if (redirectPath) {
      location.replace(`${new URL(applicationRootUrl(location.href)).origin}${redirectPath}`);
      return;
    }
    const handler = () => setRoute(routeFromLocation());
    addEventListener("hashchange", handler);
    addEventListener("popstate", handler);
    return () => {
      removeEventListener("hashchange", handler);
      removeEventListener("popstate", handler);
    };
  }, []);
  useEffect(() => {
    if (route.page !== "gallery" || !route.id || !route.legacySpace) return;
    if (new URLSearchParams(location.search).get("legacy") === "1") return;
    const target = galleryShareUrl(route.id, location.href);
    if (target !== location.href) location.replace(target);
  }, [route]);
  useEffect(() => {
    const deliveredServerMetadata =
      (route.page === "gallery" && document.querySelector('meta[name="lieuva:space-state"]')) ||
      (route.page === "creator" && document.querySelector('meta[name="lieuva:creator-state"]'));
    if (route.page !== "creator" && !deliveredServerMetadata) applyPageMetadata(pageMetadataPolicy(
      route.page === "gallery" ? "other" : route.page,
    ));
    if (previousRoute.current === routeKey) return;
    previousRoute.current = routeKey;
    const frame = requestAnimationFrame(() =>
      document.getElementById("main-content")?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, [route, routeKey]);
  useEffect(() => {
    const { page, template, projectId } = route;
    if (page === "home") trackTelemetry("landing_view");
    if (page === "create" && !template) trackTelemetry("create_started", { source: "route" });
    if (page === "create" && template) {
      trackTelemetry("template_selected", { template });
      trackTelemetry("studio_ready", { template });
      if (projectId?.startsWith("published-"))
        trackTelemetry("published_edit_started", { template });
    }
    if (page === "gallery") trackTelemetry("published_space_opened");
  }, [route, routeKey]);
  const page = useMemo(() => {
    if (route.page === "create")
      return route.template ? (
        <Studio
          key={`${route.template}:${route.projectId}:${route.demoArt ? "demo-art" : "empty"}`}
          initialTemplate={route.template}
          initialProjectId={
            route.projectId ?? createGalleryProjectId(route.template)
          }
          initialDemoArt={route.demoArt}
        />
      ) : (
        <TemplatePicker
          onChoose={(template, projectId) =>
            navigate(`/create/${template}/${projectId}`)
          }
        />
      );
    if (route.page === "forest-fold-house") return <ForestPage />;
    if (route.page === "sculpture-pavilion") return <ObsidianPage sculpture />;
    if (route.page === "obsidian") return <ObsidianPage />;
    if (route.page === "demo") return <DannyDemoPage onNavigate={navigate} />;
    if (route.page === "data") return <MvpDataNotice />;
    if (route.page === "account") return <AccountPage />;
    if (route.page === "admin") return <AdminConsole view={route.adminView ?? "overview"} onNavigate={navigate} />;
    if (route.page === "creator" && route.handle)
      return <CreatorHubPage view={{ kind: "profile", handle: route.handle }} onNavigate={navigate} />;
    if (route.page === "creators")
      return <CreatorHubPage view={{ kind: "directory" }} onNavigate={navigate} />;
    if (route.page === "creator-hub")
      return <CreatorHubPage view={{ kind: route.hubView === "settings" ? "settings" : "home" }} onNavigate={navigate} />;
    if (route.page === "auth-action") return <AuthActionPage />;
    if (route.page === "space-not-found")
      return (
        <main className="not-found">
          <Logo />
          <h1>This Space isn't available.</h1>
          <p>The link is malformed or no longer valid.</p>
          <button className="button button--light" onClick={() => navigate("/")}>Return home</button>
        </main>
      );
    if (route.page === "gallery" && route.id)
      return <PublishedGallery key={route.id} id={route.id} />;
    return <Landing />;
  }, [route]);
  return (
    <>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        Skip to content
      </a>
      <div id="main-content" tabIndex={-1}>
        <Suspense
          key={routeKey}
          fallback={
            route.page === "home" ? (
              <StoryPoster pending onOpenStudio={openStudioOverview} />
            ) : route.page === "demo" ? (
              <SpaceLoading
                title="Threshold"
                detail="Preparing the exhibition…"
              />
            ) : (
              <SpaceLoading />
            )
          }
        >
          {page}
        </Suspense>
      </div>
    </>
  );
}
