import { useState } from "react";
import { galleryRepository, discoverCoverSource, type GalleryRecord } from "../../services/galleryRepository";
import { spaceCanonicalUrl } from "../../services/spaceRoutes";
import { firebaseActionErrorMessage } from "../../services/firebaseActionError";
import { accountSectionUrl, isVisibleOnHub, publicPlacementNote } from "../account/accountPresentation";
import { SpaceShare } from "./SpaceShare";
import { spaceShareMode } from "./hubSpace";

type Props = {
  room: GalleryRecord;
  uid: string;
  profilePublic: boolean;
  onChange: () => void;
  onCompose: () => void;
};

export function HubRoom({ room, uid, profilePublic, onChange, onCompose }: Props) {
  const [dialog, setDialog] = useState<"public" | "list" | "hide">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mode = spaceShareMode(room);
  const listed = isVisibleOnHub(room, uid, profilePublic);
  const cover = discoverCoverSource(room);
  const publicRoom = room.visibility === "public";
  const manage = accountSectionUrl("rooms", window.location.href, room.id);
  const save = async () => {
    if (!dialog || busy) return;
    setBusy(true);
    setError("");
    try {
      const expected = { expectedRevision: room.revision, expectedVisibility: room.visibility };
      if (dialog === "public") {
        await galleryRepository.updateLifecycle(room.id, "visibility", "public", expected);
      } else {
        await galleryRepository.updateDistribution(room.id, {
          ...expected, field: "creatorProfileListed", creatorProfileListed: dialog === "list", exploreListed: room.exploreListed,
        });
      }
      setDialog(undefined);
      onChange();
    } catch (caught) {
      setError(firebaseActionErrorMessage(caught, "Could not confirm your change. Refresh your Spaces and check access."));
    } finally { setBusy(false); }
  };
  return <article className="hub-room" aria-label={room.title}>
    <a className="hub-room__visit" href={mode === "closed" ? manage : spaceCanonicalUrl(room.id)}>
      <span>{cover ? <img src={cover} loading="lazy" alt="" /> : room.title.slice(0, 1)}</span>
      <div><strong>{room.title}</strong>
        <small>{mode === "closed" ? room.lifecycleStatus === "archived" ? "Archived" : "Unavailable" : mode === "private" ? "Private" : publicRoom ? "Public" : "Anyone with the link"} · Revision {room.revision}</small>
        <small>{mode === "closed" ? "Review availability" : "Visit Space ↗"}</small>
      </div>
    </a>
    <div className="hub-space-tools">
      <a href={manage}>Manage</a>
      {mode === "hub" && <button className="hub-space-tools__post" type="button" onClick={onCompose}>Share in Hub</button>}
      {mode !== "closed" && !publicRoom && !room.guestPublication &&
        <button type="button" onClick={() => setDialog("public")}>Make public…</button>}
    </div>
    <SpaceShare room={room} />
    {mode === "hub" && <div className="hub-space-tools">
      {profilePublic ? <button type="button" onClick={() => setDialog(room.creatorProfileListed ? "hide" : "list")}>
        {room.creatorProfileListed ? listed ? "Remove from profile…" : "Cancel profile listing…" : "Show on profile…"}
      </button> : <a href={accountSectionUrl("creator", window.location.href)}>Review profile visibility</a>}
      {profilePublic && room.creatorProfileListed && !listed ? <small>{publicPlacementNote(room)}</small> : null}
    </div>}
    {dialog && <section className="hub-room__review" aria-label="Review this change">
      <strong>{dialog === "public" ? "Open this Space to everyone?" : dialog === "list" ? "Show this Space on your profile?" : "Remove this Space from your profile?"}</strong>
      <p>{dialog === "public"
        ? "Anyone can visit and forward the link. This does not create a post or request a listing."
        : dialog === "list"
          ? "Profile visitors can find this public Space once approved. Explore stays unchanged."
          : "The visitor link remains public. Existing Hub posts and Explore settings stay unchanged."}</p>
      <div className="hub-space-tools">
        <button type="button" disabled={busy} onClick={() => { setDialog(undefined); setError(""); }}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : dialog === "public" ? "Confirm public access" : dialog === "list" ? "Confirm listing" : "Remove listing"}</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>}
  </article>;
}
