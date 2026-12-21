import { useEffect, useMemo, useRef, useState } from "react";
import { useSavedSpaces } from "./savedSpaces";
import type { AccountSession } from "../../services/accountTypes";
import { isPublicSpaceIndexEligible } from "../../services/discoverEligibility";
import { Logo } from "../../components/Logo";
import {
  creatorImageUrl,
  loadPublicCreatorDirectory,
  type PublicCreatorDirectoryEntry,
} from "../../services/creatorProfile";
import {
  discoverCoverSource,
  galleryRepository,
  type GalleryRecord,
} from "../../services/galleryRepository";
import { creatorCanonicalUrl, spaceCanonicalUrl } from "../../services/spaceRoutes";
import { searchPublicDirectory } from "../../services/publicDirectorySearch";
import { TEMPLATES } from "../gallery/templates";
import { DEMO_CREATORS } from "./demoCreators";
import "./creatorDirectory.css";

type ResourceState<T> =
  | { status: "loading"; data: T }
  | { status: "ready"; data: T }
  | { status: "error"; data: T };

type DirectoryState = {
  creators: ResourceState<PublicCreatorDirectoryEntry[]>;
  spaces: ResourceState<GalleryRecord[]>;
};

const INITIAL_STATE: DirectoryState = {
  creators: { status: "loading", data: [] },
  spaces: { status: "loading", data: [] },
};

function initialsFor(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "L";
}

function CreatorPortrait({ creator }: { creator: PublicCreatorDirectoryEntry }) {
  return (
    <span className="creator-directory-card__portrait" aria-hidden="true">
      <b>{initialsFor(creator.displayName)}</b>
      {creator.imagePresent && !creator.demo ? (
        <img
          src={creatorImageUrl(creator.handle)}
          alt=""
          loading="lazy"
          decoding="async"
          onError={(event) => { event.currentTarget.hidden = true; }}
        />
      ) : null}
    </span>
  );
}

function SpaceCover({ space }: { space: GalleryRecord }) {
  const fallback = `/assets/templates/${space.templateId}-preview.webp?v=studio-4`;
  return (
    <img
      src={discoverCoverSource(space) ?? fallback}
      alt={`${space.title} room view`}
      loading="lazy"
      decoding="async"
      onError={(event) => {
        if (event.currentTarget.dataset.fallback === "true") return;
        event.currentTarget.dataset.fallback = "true";
        event.currentTarget.src = fallback;
      }}
    />
  );
}

function LoadingCards({ label }: { label: string }) {
  return (
    <div className="creator-directory__loading" role="status">
      <span className="visually-hidden">{label}</span>
      {[0, 1, 2].map((item) => <i key={item} aria-hidden="true" />)}
    </div>
  );
}

function SavedSpaceRow({ id, onRemove }: { id: string; onRemove: () => void }) {
  const [title, setTitle] = useState<string | null>();
  useEffect(() => {
    let active = true;
    void galleryRepository.findManifest(id).then((space) => {
      if (active) setTitle(space && isPublicSpaceIndexEligible(space) ? space.title : null);
    }).catch(() => { if (active) setTitle(null); });
    return () => { active = false; };
  }, [id]);
  return <li>
    {title ? <a href={spaceCanonicalUrl(id, location.href)}>{title} ↗</a>
      : <span>{title === null ? "Space unavailable" : "Checking access…"}</span>}
    <button type="button" onClick={onRemove} aria-label={`Remove ${title || "saved Space"} from this device`}>Remove</button>
  </li>;
}

export default function CreatorDirectoryPage({ embedded = false, hubSession }: { embedded?: boolean; hubSession?: AccountSession | null }) {
  const viewer = hubSession && !hubSession.isAnonymous ? hubSession.uid : "";
  const saved = useSavedSpaces(viewer);
  const [expandedFor, setExpandedFor] = useState("");
  const [visibleLinks, setVisibleLinks] = useState(8);
  const [state, setState] = useState<DirectoryState>(INITIAL_STATE);
  const [savedVisit] = useState(() => window.history.state?.creatorDirectory as
    { query?: string; target?: string; scrollY?: number } | undefined);
  const [query, setQuery] = useState(() => savedVisit?.query ?? "");
  const restored = useRef(false);
  const remember = (target: string) => {
    window.history.replaceState({
      ...window.history.state,
      creatorDirectory: { query, target, scrollY: window.scrollY },
    }, "");
  };
  const searchInput = useRef<HTMLInputElement>(null);
  const [creatorAttempt, setCreatorAttempt] = useState(0);
  const [spaceAttempt, setSpaceAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    void loadPublicCreatorDirectory(controller.signal)
      .then((payload) => {
        if (controller.signal.aborted) return;
        setState((current) => ({
          ...current,
          creators: { status: "ready", data: payload.creators },
        }));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setState((current) => ({
          ...current,
          creators: { status: "error", data: [] },
        }));
      });

    return () => controller.abort();
  }, [creatorAttempt]);

  useEffect(() => {
    const controller = new AbortController();
    void galleryRepository.discover()
      .then((spaces) => {
        if (controller.signal.aborted) return;
        setState((current) => ({
          ...current,
          spaces: { status: "ready", data: spaces },
        }));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setState((current) => ({
          ...current,
          spaces: { status: "error", data: [] },
        }));
      });

    return () => controller.abort();
  }, [spaceAttempt]);

  const retry = () => {
    if (state.creators.status === "error") setCreatorAttempt((value) => value + 1);
    if (state.spaces.status === "error") setSpaceAttempt((value) => value + 1);
    setState((current) => ({
      creators: current.creators.status === "error" ? INITIAL_STATE.creators : current.creators,
      spaces: current.spaces.status === "error" ? INITIAL_STATE.spaces : current.spaces,
    }));
  };

  const clearSearch = () => {
    setQuery("");
    searchInput.current?.focus();
  };
  const isSearching = Boolean(query.trim());
  const results = useMemo(
    () => isSearching
      ? searchPublicDirectory(state.spaces.data, state.creators.data, query)
      : { spaces: state.spaces.data, creators: state.creators.data },
    [isSearching, query, state.creators.data, state.spaces.data],
  );
  const allFailed = state.creators.status === "error" && state.spaces.status === "error";
  const hasError = state.creators.status === "error" || state.spaces.status === "error";
  const allReady = state.creators.status === "ready" && state.spaces.status === "ready";
  const allSettled = state.creators.status !== "loading" && state.spaces.status !== "loading";
  const noResults = allReady && isSearching && !results.creators.length && !results.spaces.length;
  const resultCount = results.creators.length + results.spaces.length;
  const Root = embedded ? "section" : "main";
  useEffect(() => {
    if (!allSettled || !savedVisit?.target || restored.current) return;
    const frame = requestAnimationFrame(() => {
      restored.current = true;
      if (document.activeElement !== document.body && document.activeElement !== null) return;
      const link = Array.from(document.querySelectorAll<HTMLAnchorElement>("[data-directory-target]"))
        .find((item) => item.dataset.directoryTarget === savedVisit.target);
      if (link) {
        window.scrollTo(0, savedVisit.scrollY ?? 0);
        link.focus({ preventScroll: true });
        link.scrollIntoView({ block: "nearest", behavior: "instant" });
      } else {
        searchInput.current?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [allSettled, savedVisit]);

  return (
    <Root className={`creator-directory${embedded ? " creator-directory--embedded" : ""}`}>
      {!embedded ? <header className="creator-directory__nav">
        <Logo dark />
        <nav aria-label="Public Creator directory navigation">
          <a href="/">Home</a>
          <a className="is-active" href="/creators" aria-current="page">Creators</a>
          <a href="/creator-hub">Creator Hub</a>
        </nav>
        <a className="creator-directory__hub-link" href="/creator-hub">
          Open Creator Hub <span aria-hidden="true">↗</span>
        </a>
      </header> : null}

      <section className="creator-directory__hero" aria-labelledby="creator-directory-title">
        <div>
          <p className="eyebrow"><i aria-hidden="true" /> Public community</p>
          <h1 id="creator-directory-title">Discover</h1>
          <p>Find an artist, a material or a work in this selection of public Spaces.</p>
        </div>
        <dl aria-label="Public directory overview">
          <div><dt>Creators</dt><dd>{state.creators.status === "ready" ? state.creators.data.length : "—"}</dd></div>
          <div><dt>Selected Spaces</dt><dd>{state.spaces.status === "ready" ? state.spaces.data.length : "—"}</dd></div>
          <div><dt>Access</dt><dd>Public</dd></div>
        </dl>
      </section>

      <section className="creator-directory__search" aria-label="Search the public community">
        <label htmlFor="creator-directory-query">Search this selection</label>
        <div>
          <input
            id="creator-directory-query"
            ref={searchInput}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Name, work or material"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-controls="creator-directory-results"
          />
          {query ? (
            <button type="button" onClick={clearSearch} aria-label="Clear directory search">Clear</button>
          ) : <span aria-hidden="true">⌕</span>}
        </div>
        <p aria-live="polite">
          {!allSettled
            ? "Loading the public directory…"
            : hasError
              ? `${resultCount} available live ${resultCount === 1 ? "result" : "results"}. Part of the live directory is unavailable. Editorial previews are separate.`
              : `${resultCount} live ${resultCount === 1 ? "result" : "results"}. Editorial previews are separate.`}
        </p>
      </section>

      {viewer && <section className="creator-directory__saved" aria-label="Saved Spaces">
        <button type="button" aria-expanded={expandedFor === viewer} onClick={() => setExpandedFor(expandedFor === viewer ? "" : viewer)}>
          Saved on this device · {saved.ids.length} {expandedFor === viewer ? "−" : "+"}
        </button>
        {saved.error && <p role="alert">{saved.error}</p>}
        {expandedFor === viewer && <>
          <p>Only links are kept in this browser. We check each Space again when you open this list.</p>
          {saved.ids.length ? <ul>
            {saved.ids.slice(0, visibleLinks).map((id) => <SavedSpaceRow key={`${viewer}/${id}`} id={id} onRemove={() => saved.change(id, false)} />)}
          </ul> : <p>Use Save on a Space or an artist’s portfolio to revisit it here.</p>}
          {saved.ids.length > visibleLinks && <button type="button" onClick={() => setVisibleLinks((value) => value + 8)}>Show more saved Spaces</button>}
        </>}
      </section>}

      <div id="creator-directory-results">
        {allFailed ? (
          <section className="creator-directory__fatal" role="alert">
            <p className="eyebrow">Connection interrupted</p>
            <h2>The community is still there.</h2>
            <p>The public directory could not be reached. Nothing private was requested or shown.</p>
            <button type="button" onClick={retry}>Try again</button>
          </section>
        ) : noResults ? (
          <section className="creator-directory__empty" role="status">
            <p className="eyebrow">No public match</p>
            <h2>Try a broader search.</h2>
            <p>No match in this selection. Try a name, @handle, material or Space title.</p>
            <button type="button" onClick={clearSearch}>Show the full directory</button>
          </section>
        ) : (
          <>
            <section className="creator-directory__section creator-directory__section--creators" aria-labelledby="public-creators-title">
              <header>
                <div><p className="eyebrow">Published profiles</p><h2 id="public-creators-title">Creators</h2></div>
                <p>Visit a portfolio or follow an artist in the Hub.</p>
                <span>{state.creators.status === "ready" ? String(results.creators.length).padStart(2, "0") : "—"}</span>
              </header>

              {state.creators.status === "loading" ? <LoadingCards label="Loading public Creators…" /> : null}
              {state.creators.status === "error" ? (
                <div className="creator-directory__inline-error" role="status">
                  <p>Creator profiles are temporarily unavailable.</p>
                  <button type="button" onClick={retry}>Retry directory</button>
                </div>
              ) : null}
              {state.creators.status === "ready" && (results.creators.length ? (
                <div className="creator-directory__creator-grid">
                  {results.creators.map((creator, index) => (
                    <a
                      className="creator-directory-card"
                      href={creatorCanonicalUrl(creator.handle, window.location.href)}
                      data-directory-target={creator.handle}
                      onPointerDown={() => remember(creator.handle)}
                      onFocus={() => remember(creator.handle)}
                      key={creator.handle}
                    >
                      <span className="creator-directory-card__number">{String(index + 1).padStart(2, "0")}</span>
                      <CreatorPortrait creator={creator} />
                      <span className="creator-directory-card__identity">
                        <small>@{creator.handle}</small>
                        <strong>{creator.displayName}</strong>
                      </span>
                      <span className="creator-directory-card__bio">{creator.bio || "Public Creator profile on LIEUVA."}</span>
                      <span className="creator-directory-card__meta">
                        <small>{creator.followerCount ?? 0} followers</small>
                        <b aria-hidden="true">↗</b>
                      </span>
                    </a>
                  ))}
                </div>
              ) : (
                <p className="creator-directory__section-empty">{isSearching ? "No live Creator matches this search." : "No live Creator profiles are published yet."}</p>
              ))}
            </section>

            <section className="creator-directory__section creator-directory__section--spaces" aria-labelledby="public-spaces-title">
              <header>
                <div><p className="eyebrow">Published in the browser</p><h2 id="public-spaces-title">Selected Spaces</h2></div>
                <p>Visit the latest public version of each exhibition.</p>
                <span>{state.spaces.status === "ready" ? String(results.spaces.length).padStart(2, "0") : "—"}</span>
              </header>

              {state.spaces.status === "loading" ? <LoadingCards label="Loading public Spaces…" /> : null}
              {state.spaces.status === "error" ? (
                <div className="creator-directory__inline-error" role="status">
                  <p>Published Spaces could not be loaded. Creator profiles above remain available.</p>
                  <button type="button" onClick={retry}>Retry Spaces</button>
                </div>
              ) : null}
              {state.spaces.status === "ready" && (results.spaces.length ? (
                <div className="creator-directory__space-grid">
                  {results.spaces.map((space, index) => (
                    <article key={space.id}>
                    <a
                      className="creator-directory-space"
                      href={spaceCanonicalUrl(space.id, location.href)}
                      data-directory-target={`space/${space.id}`}
                      onPointerDown={() => remember(`space/${space.id}`)}
                      onFocus={() => remember(`space/${space.id}`)}
                    >
                      <span className="creator-directory-space__visual"><SpaceCover space={space} /><small>Live Space</small></span>
                      <span className="creator-directory-space__copy">
                        <small>{space.artist} · {TEMPLATES.find((template) => template.id === space.templateId)?.name ?? "LIEUVA"}</small>
                        <strong>{space.title}</strong>
                        <span>Enter Space <b aria-hidden="true">↗</b></span>
                      </span>
                      <i aria-hidden="true">{String(index + 1).padStart(2, "0")}</i>
                    </a>
                    {viewer && <button type="button" className="creator-directory__bookmark"
                      aria-label={`Save ${space.title} on this device`}
                      aria-pressed={saved.ids.includes(space.id)}
                      onClick={() => saved.change(space.id, !saved.ids.includes(space.id))}>
                      {saved.ids.includes(space.id) ? "Saved on this device" : "Save"}
                    </button>}
                    </article>
                  ))}
                </div>
              ) : (
                <p className="creator-directory__section-empty">{isSearching ? "No live Space matches this search." : "No live Spaces are published yet."}</p>
              ))}
            </section>

            {!isSearching ? (
              <section className="creator-directory__section creator-directory__section--showcase" aria-labelledby="editorial-previews-title">
                <header>
                  <div><p className="eyebrow">Product examples</p><h2 id="editorial-previews-title">Editorial previews.</h2></div>
                  <p>Illustrative profiles created by LIEUVA. They are not member accounts and are never included in live community totals or search results.</p>
                  <span aria-label={`${DEMO_CREATORS.length} editorial previews`}>E{String(DEMO_CREATORS.length).padStart(2, "0")}</span>
                </header>

                <div className="creator-directory__creator-grid" aria-label="Editorial preview profiles">
                  {DEMO_CREATORS.map((creator, index) => (
                    <article
                      aria-labelledby={`editorial-preview-${creator.handle}`}
                      className="creator-directory-card creator-directory-card--showcase"
                      key={creator.handle}
                    >
                      <span className="creator-directory-card__number">Example {String(index + 1).padStart(2, "0")}</span>
                      <CreatorPortrait creator={creator} />
                      <span className="creator-directory-card__identity">
                        <small>@{creator.handle}</small>
                        <strong id={`editorial-preview-${creator.handle}`}>{creator.displayName}</strong>
                      </span>
                      <span className="creator-directory-card__bio">{creator.bio}</span>
                      <span className="creator-directory-card__meta">
                        <small>Editorial preview · not a member</small>
                      </span>
                    </article>
                  ))}
                </div>
              </section>
            ) : null}
          </>
        )}
      </div>

      {!embedded ? <footer className="creator-directory__footer">
        <div><Logo /><p>Public profiles, published Spaces and clearly marked editorial previews.</p></div>
        <nav aria-label="Creator directory footer">
          <a href="/">LIEUVA Home</a>
          <a href="/creator-hub">Creator Hub</a>
          <a href="/#/create">Create a Space <span aria-hidden="true">↗</span></a>
        </nav>
      </footer> : null}
    </Root>
  );
}
