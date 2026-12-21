import { useState } from "react";
import type { GalleryRecord } from "../../services/galleryRepository";
import { galleryShareUrl } from "../../services/galleryShareUrl";
import { spaceShareMode } from "./hubSpace";
import "./hubSharing.css";

/** Device sharing hands only the canonical visitor URL to the user's chooser.
 * The user's private account route, editor state and Storage URLs stay local. */
export function SpaceShare({ room }: { room: GalleryRecord }) {
  const [notice, setNotice] = useState("");
  const [manual, setManual] = useState(false);
  const mode = spaceShareMode(room);
  if (mode === "private" || mode === "closed") return null;
  const url = galleryShareUrl(room.id, window.location.href);
  const send = async (via: "clipboard" | "device") => {
    setManual(false);
    setNotice("");
    if (spaceShareMode(room) !== mode) {
      setNotice("Availability changed. Refresh your Spaces first.");
      return;
    }
    try {
      if (via === "device") {
        await navigator.share({ title: room.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setNotice("Visitor link copied.");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setManual(true);
      setNotice("Select and copy the visitor link below.");
    }
  };
  return <div className="hub-visitor-share" role="group" aria-label={`Share ${room.title}`}>
    {room.visibility === "unlisted" ? <small>Anyone with this link can visit and forward it.</small> : null}
    <button type="button" onClick={() => void send("clipboard")}>Copy link</button>
    {typeof navigator.share === "function" ?
      <button type="button" onClick={() => void send("device")}>Send…</button>
      : <a href={`mailto:?subject=${encodeURIComponent(room.title)}&body=${encodeURIComponent(url)}`}>Email link</a>}
    {notice && <small role="status">{notice}</small>}
    {manual && <input readOnly value={url} aria-label="Visitor link" onFocus={(event) => event.target.select()} />}
  </div>;
}
