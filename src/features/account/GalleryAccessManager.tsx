import { useEffect, useState } from "react";
import type { GalleryMember, GalleryRole } from "../../services/galleryAccess";
import { galleryRepository } from "../../services/galleryRepository";
import { firebaseActionErrorMessage } from "../../services/firebaseActionError";

export function GalleryAccessManager({
  galleryId,
  ownerEmail,
  initiallyOpen = false,
}: {
  galleryId: string;
  ownerEmail?: string;
  initiallyOpen?: boolean;
}) {
  const [members, setMembers] = useState<GalleryMember[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<GalleryRole, "owner">>("viewer");
  const [status, setStatus] = useState<"loading" | "ready" | "saving">(
    "loading",
  );
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void galleryRepository
      .listMembers(galleryId)
      .then((next) => {
        if (!active) return;
        setMembers(next);
        setStatus("ready");
      })
      .catch((caught) => {
        if (!active) return;
        setError(firebaseActionErrorMessage(caught, "Access could not be loaded."));
        setStatus("ready");
      });
    return () => {
      active = false;
    };
  }, [galleryId]);

  const addMember = async () => {
    if (!email.trim() || status === "saving") return;
    setStatus("saving");
    setError(undefined);
    setNotice("");
    try {
      await galleryRepository.setMember(galleryId, email, role);
      setNotice(`Invitation created for ${email.trim()}. They have seven days to accept.`);
      setEmail("");
      try {
        setMembers(await galleryRepository.listMembers(galleryId));
      } catch {
        setError("Invitation saved. Reopen access to reload the member list.");
      }
    } catch (caught) {
      setError(firebaseActionErrorMessage(caught, "Access could not be saved."));
    } finally {
      setStatus("ready");
    }
  };

  return (
    <details className="gallery-access" open={initiallyOpen}>
      <summary>Manage access</summary>
      <div className="gallery-access__body">
        <div className="gallery-access__owner">
          <span>Owner</span>
          <strong>{ownerEmail || "Current account"}</strong>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void addMember();
          }}
        >
          <label>
            Member email
            <input
              type="email"
              required
              disabled={status !== "ready"}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com"
            />
          </label>
          <label>
            Role
            <select value={role} disabled={status !== "ready"} onChange={(event) => setRole(event.target.value as typeof role)}>
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>
          </label>
          <button type="submit" disabled={status !== "ready"}>Invite</button>
        </form>
        <p className="gallery-access__note">
          Invitations must be accepted in My Spaces within seven days. Viewers can then visit, and editors can update content.
          Access lasts until revoked or the Space closes.
        </p>
        {notice && <p className="gallery-access__status" role="status">{notice}</p>}
        {status === "loading" ? (
          <p className="gallery-access__status">Loading access…</p>
        ) : (
          <ul>
            {members.map((member) => (
              <li key={member.inviteId ?? member.email}>
                <span><strong>{member.email}</strong>{member.role} · {member.status ?? "active"}</span>
                <button
                  type="button"
                  disabled={status === "saving"}
                  aria-label={`Remove access and pending invitations for ${member.email}`}
                  onClick={() => {
                    if (!window.confirm(`Remove access and any pending invitation for ${member.email}?`)) return;
                    setStatus("saving");
                    setError(undefined);
                    setNotice("");
                    void galleryRepository
                      .removeMember(galleryId, member.email)
                      .then(() => setMembers((current) => current.filter((item) => item.email !== member.email)))
                      .catch((caught) => setError(firebaseActionErrorMessage(caught, "Access could not be removed.")))
                      .finally(() => setStatus("ready"));
                  }}
                >Remove</button>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="gallery-access__error" role="alert">{error}</p>}
      </div>
    </details>
  );
}
