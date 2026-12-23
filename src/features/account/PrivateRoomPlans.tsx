import { useEffect, useState } from "react";
import { roomPlans, type SavedRoom } from "../../services/roomPlans";
import "./privateRoomPlans.css";

// An isometric cutaway of the saved left and front walls. No camera data or WebGL.
function PlanPreview({ plan }: Pick<SavedRoom, "plan">) {
  const { width: w, depth: d, height: h, walls, floor, openings, art } = plan;
  const span = w + d;
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${span} ${h + span / 2}`}>
      <path d={`M0 ${h + d / 2}l${d} ${-d / 2} ${w} ${w / 2} ${-d} ${d / 2}Z`} fill={floor} />
      {[3, 0].map((wall) => (
        <g key={wall} transform={wall ? `matrix(1 -.5 0 1 0 ${d / 2})` : `matrix(1 .5 0 1 ${d} 0)`}>
          <rect width={wall ? d : w} height={h} fill={walls[wall]} />
          {wall === 0 && <rect width={w} height={h} fill="#000" opacity=".14" />}
          {[...openings, ...art].map((item, index) => item.wall === wall && (
            <rect key={index} width={item.width} height={item.height}
              x={item.x - item.width / 2} y={h - item.y - item.height / 2}
              fill={"color" in item ? item.color : item.kind === "door" ? "#62594c" : "#e6f4ff"} />
          ))}
        </g>
      ))}
    </svg>
  );
}

export function RoomPlanCard({ room, disabled, onDelete }: {
  room: SavedRoom;
  disabled: boolean;
  onDelete: (room: SavedRoom) => void;
}) {
  const { id, title, plan, updatedAt } = room;
  return (
    <article>
      <a className="lab-plan-link" href={`/room-lab/#${id}`} aria-label={`Open ${title} in Room Lab`}>
        <PlanPreview plan={plan} />
        <div>
          <span>{title}</span>
          <small>{plan.width} × {plan.depth} × {plan.height} m</small>
          <small>Saved {new Date(updatedAt).toLocaleDateString()}</small>
          <em>Open →</em>
        </div>
      </a>
      <button type="button" disabled={disabled} aria-label={`Delete ${title}`}
        onClick={() => {
          if (window.confirm(`Permanently delete “${title}” from your account on all devices? This cannot be undone.`))
            onDelete(room);
        }}>Delete</button>
    </article>
  );
}

export default function PrivateRoomPlans({ uid, compact, onCount }: {
  uid: string;
  compact?: boolean;
  onCount?: (count: number) => void;
}) {
  const [rooms, setRooms] = useState<SavedRoom[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "deleting" | "deleted" | "error">("loading");
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (status !== "loading") return;
    let active = true;
    void roomPlans(uid, { action: "list" }).then((saved) => {
      if (!active) return;
      setRooms(saved);
      onCount?.(saved.length);
      setStatus("ready");
    }).catch(() => { if (active) setStatus("error"); });
    return () => { active = false; };
  }, [status, uid, onCount]);

  useEffect(() => {
    // Returning from Room Lab can restore a frozen page with an older revision.
    const refresh = () => setStatus(state => state === "deleting" ? state : "loading");
    const resume = (event: PageTransitionEvent) => { if (event.persisted) refresh(); };
    // The sign-in page can stay open while a plan is saved in another tab.
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);

  async function remove({ id, revision }: SavedRoom) {
    setStatus("deleting");
    try {
      const saved = await roomPlans(uid, { action: "delete", id, revision });
      setRooms(saved);
      onCount?.(saved.length);
      setStatus("deleted");
    } catch {
      setStatus("error");
    }
  }

  if (!rooms.length && status === "ready") return null;
  return (
    <section className="lab-plans" aria-label="Private Room Lab plans">
      <header><strong>Room Lab</strong><small>Only you</small></header>
      {status === "loading" && <p role="status">Loading private rooms…</p>}
      {status === "deleting" && <p role="status">Deleting room…</p>}
      {status === "deleted" && <p role="status">Room deleted.</p>}
      {status === "error" && (
        <p role="alert">Couldn’t sync your private rooms. <button type="button" onClick={() => setStatus("loading")}>Refresh</button></p>
      )}
      <div>
        {(compact && !expanded ? rooms.slice(0, 3) : rooms).map((room) => (
          <RoomPlanCard key={room.id} room={room} disabled={status !== "ready" && status !== "deleted"} onDelete={remove} />
        ))}
      </div>
      {compact && rooms.length > 3 && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer rooms" : `Show all ${rooms.length} private rooms`}
        </button>
      )}
    </section>
  );
}
