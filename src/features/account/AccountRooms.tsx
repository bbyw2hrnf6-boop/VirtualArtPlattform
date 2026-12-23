import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { isVerifiedAccount, type AccountSession } from "../../services/accountTypes";
import { galleryRepository, type GalleryRecord } from "../../services/galleryRepository";
import { galleryShareUrl } from "../../services/galleryShareUrl";
import { loadMyCreatorProfile } from "../../services/creatorProfile";
import { SpaceShare } from "../creator/SpaceShare";
import { spaceShareMode } from "../creator/hubSpace";
import { isDiscoverEligible, isPublicSpaceIndexEligible } from "../../services/discoverEligibility";
import { hashApplicationUrl } from "../../services/spaceRoutes";
import { visibilityLabel } from "../../services/galleryAccess";
import type { GalleryInvite } from "../../services/galleryAccess";
import {
  listGalleryDrafts,
  loadGalleryDraft,
  publishedGalleryProjectId,
  type StoredGalleryDraft,
} from "../../services/draftStorage";
import { GalleryAccessManager } from "./GalleryAccessManager";
import { firebaseActionErrorMessage } from "../../services/firebaseActionError";
import {
  checkWorkspace,
  keepPrivateCopy,
  prepareLinkedDraft,
  publishedProjectState,
} from "./projectWorkspace";
import {
  accountRoomFromUrl,
  accountSectionUrl,
  isVisibleOnHub,
  studioProjectUrl,
  publicPlacementNote,
} from "./accountPresentation";

export type AccountRoomFilter = "all" | "live" | "explore" | "hub" | "shared";
const PrivateRoomPlans = lazy(() => import("./PrivateRoomPlans"));

export default function AccountRooms({ session }: { session: AccountSession }) {
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [rooms, setRooms] = useState<GalleryRecord[]>([]);
  const [planCount, setPlanCount] = useState(0);
  const [drafts, setDrafts] = useState<StoredGalleryDraft[]>([]);
  const [linkedDrafts, setLinkedDrafts] = useState<StoredGalleryDraft[]>([]);
  const [invites, setInvites] = useState<GalleryInvite[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [lifecycleBusyId, setLifecycleBusyId] = useState<string>();
  const [editingId, setEditingId] = useState<string>();
  const [error, setError] = useState<string>();
  const [accessRoomId, setAccessRoomId] = useState<string>();
  const [manageRoomId, setManageRoomId] = useState(() => accountRoomFromUrl(window.location.href)?.id);
  const [profilePublic, setProfilePublic] = useState<boolean>();
  const [partial, setPartial] = useState(false);
  const [savedNotice, setSavedNotice] = useState("");
  const focusRoom = useRef<HTMLLIElement>(null);
  const conflictPanel = useRef<HTMLElement>(null);
  const errorPanel = useRef<HTMLParagraphElement>(null);
  const [roomFilter, setRoomFilter] = useState<AccountRoomFilter>("all");
  const [editConflict, setEditConflict] = useState<{
    room: GalleryRecord;
    editable: Awaited<ReturnType<typeof galleryRepository.editableDraft>>;
    stored: StoredGalleryDraft;
  }>();
  const loadRooms = useCallback(async (notice = "") => {
    setStatus((current) => current === "ready" ? current : "loading");
    setError(undefined);
    setSavedNotice("");
    try {
      let incomplete = false;
      const [next, pending, localDrafts, profile] = await Promise.all([
        galleryRepository.mine(() => { incomplete = true; }),
        galleryRepository.listInvites().catch(() => { incomplete = true; return []; }),
        listGalleryDrafts(),
        loadMyCreatorProfile().then((profile) => profile?.profilePublic === true).catch(() => undefined),
      ]);
      setPartial(incomplete);
      setProfilePublic(profile);
      setRooms(next);
      setInvites(pending);
      setDrafts(localDrafts.filter((draft) => !draft.publication));
      setLinkedDrafts(localDrafts.filter((draft) => draft.publication &&
        (!draft.publication.accountUid || draft.publication.accountUid === session.uid)));
      setSavedNotice(notice);
      setStatus("ready");
    } catch (caught) {
      console.error("Account Spaces unavailable", caught);
      setStatus("error");
    }
  }, [session.uid]);
  useEffect(() => {
    const target = editConflict ? conflictPanel.current : error ? errorPanel.current : focusRoom.current;
    if (!target || status !== "ready") return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  }, [manageRoomId, status, editConflict, error]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => void loadRooms());
    return () => cancelAnimationFrame(frame);
  }, [loadRooms, session.uid]);
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const editRoom = async (room: GalleryRecord) => {
    if (editingId || lifecycleBusyId || editConflict) return;
    setEditingId(room.id);
    setError(undefined);
    try {
      const editable = await galleryRepository.editableDraft(room.id);
      // Initial Studio publications keep their original project id. Locate
      // that project again at click time, including work saved in other tabs.
      const local = (await listGalleryDrafts()).find(({ publication }) =>
        publication?.id === room.id && (!publication.accountUid || publication.accountUid === session.uid));
      const stored = local ?? await loadGalleryDraft(publishedGalleryProjectId(room.id));
      const workspace = checkWorkspace(editable, stored, session.uid);
      if (stored && workspace === "conflict") {
        setEditConflict({ room, editable, stored });
        return;
      }
      const projectId = await prepareLinkedDraft(editable, stored, workspace === "local");
      window.location.assign(
        studioProjectUrl(room.id, editable.draft.templateId, projectId, window.location.href),
      );
    } catch (caught) {
      console.error("Published Space could not be opened for editing", caught);
      setError(firebaseActionErrorMessage(
        caught,
        "This Space could not be opened for editing. Check your access and retry.",
      ));
    } finally {
      setEditingId(undefined);
    }
  };
  const resolveEditConflict = async (choice: "local" | "live") => {
    if (!editConflict || editingId) return;
    setEditingId(editConflict.room.id);
    setError(undefined);
    try {
      const { stored, room } = editConflict;
      const editable = await galleryRepository.editableDraft(room.id);
      checkWorkspace(editable, stored, session.uid);
      if (editable.target.revision !== editConflict.editable.target.revision) {
        setEditConflict({ room, editable, stored });
        setError("A different revision is now online. Check the versions again.");
        return;
      }
      const copyId = await keepPrivateCopy(stored);
      const projectId = choice === "local" ? copyId : await prepareLinkedDraft(editable, stored, false);
      setEditConflict(undefined);
      window.location.assign(studioProjectUrl(room.id,
        choice === "local" ? stored.templateId : editable.draft.templateId, projectId, window.location.href));
    } catch (caught) {
      setError(firebaseActionErrorMessage(caught, "The edit conflict could not be resolved."));
    } finally {
      setEditingId(undefined);
    }
  };
  const updateRoom = async (
    room: GalleryRecord,
    action: "archive" | "restore" | "renew" | "trash" | "visibility",
    visibility?: GalleryRecord["visibility"],
  ) => {
    if (action === "trash" && !window.confirm(`Move “${room.title}” to Trash? You can restore it for seven days.`)) return;
    if (action === "visibility" && visibility && visibility !== room.visibility) {
      const who = visibility === "public" ? "Anyone can visit. Public listings require separate approval."
        : visibility === "unlisted" ? "Anyone with the link can visit and forward it."
        : "Only you and authorized members can visit.";
      if (!window.confirm(`Make “${room.title}” ${visibility}? ${who} This resets the Explore and Creator Hub listing choices.`)) return;
    }
    setLifecycleBusyId(room.id);
    setError(undefined);
    try {
      await galleryRepository.updateLifecycle(room.id, action, visibility, {
        expectedRevision: room.revision,
        expectedVisibility: room.visibility,
      });
      setAccessRoomId(undefined);
      await loadRooms("Space settings saved.");
    } catch (caught) {
      console.error("Space lifecycle update failed", caught);
      setError(firebaseActionErrorMessage(
        caught,
        "The Space setting could not be saved.",
      ));
    } finally {
      setLifecycleBusyId(undefined);
    }
  };
  const updateRoomDistribution = async (
    room: GalleryRecord,
    field: "exploreListed" | "creatorProfileListed",
    value: boolean,
  ) => {
    setLifecycleBusyId(room.id);
    setError(undefined);
    try {
      await galleryRepository.updateDistribution(room.id, {
        field,
        expectedRevision: room.revision,
        expectedVisibility: room.visibility,
        exploreListed: field === "exploreListed" ? value : room.exploreListed,
        creatorProfileListed: field === "creatorProfileListed" ? value : room.creatorProfileListed,
      });
      // Re-read the server-owned review gate as well as both placement fields;
      // a concurrent content revision may have revoked approval.
      await loadRooms();
      setSavedNotice("Placement preference saved. Public display depends on approval and profile visibility.");
    } catch (caught) {
      console.error("Space placement update failed", caught);
      setError(firebaseActionErrorMessage(
        caught,
        "The Space placement could not be saved.",
      ));
    } finally {
      setLifecycleBusyId(undefined);
    }
  };
  const exportRoom = async (room: GalleryRecord) => {
    setLifecycleBusyId(room.id);
    setError(undefined);
    try {
      const editable = await galleryRepository.editableDraft(room.id);
      const blob = new Blob([JSON.stringify({
        format: "aura-gallery-export",
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        galleryId: room.id,
        revision: editable.target.revision,
        visibility: editable.target.visibility,
        draft: editable.draft,
      }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${room.id}-r${editable.target.revision}.aura.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The Space export could not be prepared.");
    } finally {
      setLifecycleBusyId(undefined);
    }
  };
  const activeRooms = rooms.filter(
    (room) => room.lifecycleStatus === "active" && new Date(room.expiresAt).getTime() > currentTime,
  );
  const exploreRooms = activeRooms.filter(
    (room) => isDiscoverEligible(room, currentTime),
  );
  const hubRooms = activeRooms.filter(
    (room) => isVisibleOnHub(room, session.uid, profilePublic, currentTime),
  );
  const sharedRooms = activeRooms.filter((room) => room.ownerId !== session.uid);
  const busy = Boolean(lifecycleBusyId || editingId || editConflict);
  const filteredRooms = rooms.filter((room) => {
    if (roomFilter === "all") return true;
    if (roomFilter === "live") return activeRooms.some((activeRoom) => activeRoom.id === room.id);
    if (roomFilter === "explore") return exploreRooms.some((exploreRoom) => exploreRoom.id === room.id);
    if (roomFilter === "hub") return hubRooms.some((hubRoom) => hubRoom.id === room.id);
    return sharedRooms.some((sharedRoom) => sharedRoom.id === room.id);
  });
  const roomFilters: { value: AccountRoomFilter; label: string; count: number }[] = [
    { value: "all", label: "All Spaces", count: rooms.length + planCount },
    { value: "live", label: "Live", count: activeRooms.length },
    { value: "explore", label: "In Explore", count: exploreRooms.length },
    { value: "hub", label: "In Hub", count: hubRooms.length },
    { value: "shared", label: "Shared with you", count: sharedRooms.length },
  ];
  return (
    <section className="account-rooms" aria-labelledby="account-rooms-title">
      <div className="account-rooms__heading">
        <div>
          <p className="eyebrow">Studio / Creator Hub</p>
          <h3 id="account-rooms-title">My Spaces</h3>
          <p>Create in Studio. Visit, share and manage each Space here.</p>
        </div>
        <div className="account-rooms__heading-actions">
          <a href={hashApplicationUrl("/create", window.location.href)}>+ Create a Space</a>
          <span><b>{rooms.length + planCount}</b> Total Spaces</span>
        </div>
      </div>
      {status === "ready" && (partial || profilePublic === undefined) && (
        <p className="account-rooms__warning" role="status">
          {partial && "Some shared Spaces or invitations may be unavailable. "}
          {profilePublic === undefined && "Profile visibility could not be verified. Hub listings are unconfirmed. "}
          <button type="button" disabled={busy} onClick={() => void loadRooms()}>Refresh</button>
        </p>
      )}
      {status === "ready" && manageRoomId && !rooms.some((room) => room.id === manageRoomId) &&
        <p className="account-rooms__warning" role="status">That Space is unavailable for this account.</p>}
      <div className="account-room-stats" role="group" aria-label="Filter Spaces by status">
        <button type="button" aria-pressed={roomFilter === "live"} onClick={() => setRoomFilter((current) => current === "live" ? "all" : "live")}>
          <span>Live</span><strong>{activeRooms.length}</strong><small>Published and active</small><b aria-hidden="true">→</b>
        </button>
        <button type="button" aria-pressed={roomFilter === "explore"} onClick={() => setRoomFilter((current) => current === "explore" ? "all" : "explore")}>
          <span>In Explore</span><strong>{exploreRooms.length}</strong><small>Main homepage</small><b aria-hidden="true">→</b>
        </button>
        <button type="button" aria-pressed={roomFilter === "hub"} onClick={() => setRoomFilter((current) => current === "hub" ? "all" : "hub")}>
          <span>In Hub</span><strong>{profilePublic === undefined ? "—" : hubRooms.length}</strong><small>{profilePublic === false ? "Profile is private" : "Your public profile"}</small><b aria-hidden="true">→</b>
        </button>
        <button type="button" aria-pressed={roomFilter === "shared"} onClick={() => setRoomFilter((current) => current === "shared" ? "all" : "shared")}>
          <span>Shared with you</span><strong>{sharedRooms.length}</strong><small>Collaborative access</small><b aria-hidden="true">→</b>
        </button>
      </div>
      <div className="account-room-filters" role="group" aria-label="Space filters">
        {roomFilters.map((filter) => (
          <button
            key={filter.value}
            type="button"
            aria-pressed={roomFilter === filter.value}
            aria-controls="account-room-list"
            onClick={() => setRoomFilter(filter.value)}
          >
            {filter.label}<span>{filter.value === "hub" && profilePublic === undefined ? "—" : filter.count}</span>
          </button>
        ))}
      </div>
      {roomFilter === "all" && isVerifiedAccount(session) && (
        <Suspense fallback={null}>
          <PrivateRoomPlans key={session.uid} uid={session.uid} onCount={setPlanCount} />
        </Suspense>
      )}
      {roomFilter === "all" && drafts.length > 0 && (
        <section className="account-local-drafts" aria-labelledby="account-local-drafts-title">
          <div><strong id="account-local-drafts-title">Drafts on this device</strong><span>Private browser storage · not live</span></div>
          <ul>
            {drafts.map((draft) => (
              <li key={draft.projectId}>
                <div><small>{draft.templateId.replaceAll("-", " ")} · saved {new Date(draft.savedAt).toLocaleDateString()}</small><strong>{draft.draft.title || "Untitled Space"}</strong></div>
                <a href={hashApplicationUrl(`/create/${draft.templateId}/${draft.projectId}`, window.location.href)}>Continue draft</a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(roomFilter === "all" || roomFilter === "shared") && invites.length > 0 && (
        <div className="account-invites" aria-label="Pending Space invitations">
          <strong>Invitations</strong>
          {invites.map((invite) => (
            <div key={invite.id}>
              <span>{invite.galleryTitle}<small>{invite.role} · accept by {new Date(invite.expiresAt).toLocaleDateString()}. Access continues until revoked or the Space closes.</small></span>
              <button type="button" disabled={busy} onClick={() => {
                setLifecycleBusyId(invite.id);
                setError(undefined);
                void galleryRepository.acceptInvite(invite.id)
                  .then(() => loadRooms("Invitation accepted."))
                  .catch((caught) => setError(caught instanceof Error ? caught.message : "The invitation could not be accepted."))
                  .finally(() => setLifecycleBusyId(undefined));
              }}>{lifecycleBusyId === invite.id ? "…" : "Accept"}</button>
            </div>
          ))}
        </div>
      )}
      {editConflict && (
        <section ref={conflictPanel} tabIndex={-1} className="account-edit-conflict" role="alertdialog" aria-labelledby="edit-conflict-title">
          <p className="eyebrow">Different revisions · {editConflict.room.title}</p>
          <h4 id="edit-conflict-title">Choose what opens in Studio.</h4>
          <p>Local basis {editConflict.stored.publication?.revision ?? "unknown"} · live revision {editConflict.editable.target.revision}. Both options first save and verify a separate private copy. Opening the copy leaves the linked project untouched. Opening the live revision replaces the linked draft on this device.</p>
          {error && <p role="alert">{error}</p>}
          <div>
            <button type="button" disabled={!!editingId} onClick={() => void resolveEditConflict("local")}>Open private copy</button>
            <button type="button" disabled={!!editingId} onClick={() => void resolveEditConflict("live")}>Back up and open live</button>
            <button type="button" disabled={!!editingId} onClick={() => { setEditConflict(undefined); setError(undefined); }}>Cancel</button>
          </div>
        </section>
      )}
      {status === "loading" ? (
        <p>Loading Spaces…</p>
      ) : status === "error" ? (
        <div className="account-rooms__empty">
          <p>Spaces could not be loaded. Your publications remain stored.</p>
          <button type="button" onClick={() => void loadRooms()}>Retry</button>
        </div>
      ) : filteredRooms.length ? (
        <ul id="account-room-list" aria-label={`${roomFilters.find((filter) => filter.value === roomFilter)?.label ?? "All Spaces"} (${filteredRooms.length})`}>
          {filteredRooms.map((room) => {
            const role = room.effectiveRole ?? (room.ownerId === session.uid ? "owner" : "viewer");
            const expired = !(Date.parse(room.expiresAt) > currentTime);
            const available = room.lifecycleStatus === "active" && !expired;
            const publicIndexEligible = isPublicSpaceIndexEligible(room, currentTime);
            const workspace = publishedProjectState(
              room,
              linkedDrafts.find((draft) => draft.publication?.id === room.id),
            );
            const managing = manageRoomId === room.id;
            const placement = isVisibleOnHub(room, session.uid, profilePublic, currentTime);
            return <li key={room.id} data-role={role} ref={managing ? focusRoom : undefined} tabIndex={managing ? -1 : undefined}>
              {available ? <a aria-label={`Visit ${room.title}`} href={galleryShareUrl(room.id, window.location.href)}>
                <span className="account-room-cover">{room.coverSrc && <img src={room.coverSrc} alt="" />}</span>
                <span className="account-room-copy">
                  <span className="account-room-badges"><i>{visibilityLabel[room.visibility]}</i><i>{role}</i>{room.visibility === "public" && !publicIndexEligible && <i>Public listing unavailable</i>}<i data-state={workspace.state}>{workspace.label}</i></span>
                  <strong>{room.title}</strong>
                  <small>{workspace.detail} · Live until {new Date(room.expiresAt).toLocaleDateString()}</small>
                </span>
                <b aria-hidden="true">Visit ↗</b>
              </a> : <div className="account-room-summary">
                {room.coverSrc && <img src={room.coverSrc} alt="" />}
                <span><strong>{room.title}</strong>{room.lifecycleStatus === "trashed" ? "Trash" : room.lifecycleStatus === "archived" ? "Archived" : "Expired"}</span>
              </div>}
              {available && (role === "owner" || role === "editor") && <button
                type="button"
                disabled={busy}
                aria-label={`Edit ${room.title} in Studio`}
                title="Updates this Space under the same live link."
                onClick={() => void editRoom(room)}
              >{editingId === room.id ? "Checking…" : "Edit in Studio"}</button>}
              {role === "owner" && <button
                type="button"
                disabled={busy}
                aria-expanded={managing}
                aria-label={`Manage Space settings for ${room.title}`}
                onClick={() => {
                  setAccessRoomId(undefined);
                  setManageRoomId(managing ? undefined : room.id);
                  setSavedNotice("");
                  if (window.location.hash === "#/account") {
                    const launch = accountRoomFromUrl(window.location.href);
                    window.history.replaceState(window.history.state, "", accountSectionUrl("rooms", window.location.href,
                      managing ? undefined : room.id, launch?.id === room.id ? launch.hubPost : undefined));
                  }
                }}
              >{managing ? "Close" : "Manage"}</button>}
              {role === "owner" && manageRoomId === room.id && (
                <div className="account-room-manage">
                  <div className="account-room-manage__summary">
                    <strong>Space settings</strong>
                    <span>Revision {room.revision} · updated {new Date(room.updatedAt).toLocaleDateString()}</span>
                    <span>{room.visibility === "private" ? "Only you and authorized members can visit."
                      : room.visibility === "unlisted" ? "Anyone with the link can visit. Public listings are off."
                      : "Public access is separate from listing this Space on your profile or in Explore."}</span>
                    {available && spaceShareMode(room, currentTime) === "hub" && (
                      <a className="account-room-hub" href={`/creator-hub?space=${encodeURIComponent(room.id)}#creator-spaces`}>Share in Creator Hub ↗</a>
                    )}
                    {available && <SpaceShare key={room.visibility} room={room} />}
                  </div>
                  <label>Visibility
                    <select
                      value={room.visibility}
                      disabled={busy || room.lifecycleStatus === "trashed"}
                      onChange={(event) => void updateRoom(room, "visibility", event.target.value as GalleryRecord["visibility"])}
                    >
                      <option value="public">Public</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="private">Private</option>
                    </select>
                  </label>
                  <fieldset
                    className="account-room-placement"
                    disabled={
                      busy
                      || !available
                      || room.visibility !== "public"
                    }
                  >
                    <legend>Public placement</legend>
                    <label>
                      <input
                        type="checkbox"
                        checked={room.visibility === "public" && room.exploreListed}
                        onChange={(event) => void updateRoomDistribution(room, "exploreListed", event.target.checked)}
                      />
                      <span>Explore Spaces (Main homepage)</span>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={room.visibility === "public" && !room.guestPublication && room.creatorProfileListed}
                        disabled={room.guestPublication === true}
                        onChange={(event) => void updateRoomDistribution(room, "creatorProfileListed", event.target.checked)}
                      />
                      <span>Show in Creator Hub profile</span>
                    </label>
                  </fieldset>
                  <small className="account-room-placement__note">
                    {publicPlacementNote(room, currentTime)}
                    {available && room.visibility === "public" && !room.guestPublication && (
                      profilePublic === false
                        ? <> Your profile is private. <a href={accountSectionUrl("creator", window.location.href)}>Review profile visibility</a></>
                        : placement && <strong> Listed on your public profile.</strong>
                    )}
                  </small>
                  {available && <button type="button" disabled={busy} aria-expanded={accessRoomId === room.id} onClick={() => setAccessRoomId((id) => id === room.id ? undefined : room.id)}>Access</button>}
                  {available && <button type="button" disabled={busy} onClick={() => void exportRoom(room)}>Export</button>}
                  {room.retention === "account-preview" && room.lifecycleStatus !== "trashed" && <button type="button" disabled={busy} onClick={() => void updateRoom(room, "renew")}>Renew</button>}
                  {room.lifecycleStatus !== "trashed" && <button type="button" disabled={busy} onClick={() => void updateRoom(room, "archive")}>{room.lifecycleStatus === "archived" ? "Unarchive" : "Archive"}</button>}
                  {room.lifecycleStatus === "trashed"
                    ? <button type="button" disabled={busy} onClick={() => void updateRoom(room, "restore")}>Restore</button>
                    : <button type="button" disabled={busy} className="is-danger" onClick={() => void updateRoom(room, "trash")}>Move to Trash</button>}
                  <span role="status">{lifecycleBusyId === room.id ? "Working…" : room.lifecycleStatus === "trashed" && room.purgeAt ? `Deletes ${new Date(room.purgeAt).toLocaleDateString()}` : savedNotice || "The Space URL stays the same."}</span>
                  {available && accessRoomId === room.id &&
                    <GalleryAccessManager galleryId={room.id} ownerEmail={session.email} initiallyOpen />}
                </div>
              )}
            </li>;
          })}
        </ul>
      ) : rooms.length || (planCount && roomFilter !== "all") ? (
        <div className="account-project-empty account-project-empty--filter" id="account-room-list" role="status">
          <strong>No Spaces in this view.</strong>
          <p>Choose another filter to see the rest of your Spaces.</p>
          <button type="button" onClick={() => setRoomFilter("all")}>Show all Spaces</button>
        </div>
      ) : (
        <div className="account-project-empty">
          <strong>No Studio exhibitions published yet.</strong>
          <p>Choose a template, arrange your work, preview it, then publish when it is ready.</p>
          <a href={hashApplicationUrl("/create", window.location.href)}>Create a Space</a>
        </div>
      )}
      {rooms.length > 0 && (
        <p className="account-rooms__hint">Studio opens a private draft. Publish to update the same URL. Archive closes a Space. Trash offers up to seven days to recover it.</p>
      )}
      {error && !editConflict && <p ref={errorPanel} tabIndex={-1} className="account-rooms__error" role="alert">{error}</p>}
    </section>
  );
}
