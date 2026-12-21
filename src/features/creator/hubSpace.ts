import type { GalleryRecord } from "../../services/galleryRepository";
import { isValidSpaceIdentifier } from "../../services/spaceRoutes";
import type { CreatorSpaceReference } from "../../services/creatorProfile";

export function spaceShareMode(space: GalleryRecord, now = Date.now()) {
  if (!isValidSpaceIdentifier(space.id) || space.lifecycleStatus !== "active"
    || !(Date.parse(space.expiresAt) > now)) return "closed";
  if (space.visibility === "unlisted") return "link";
  if (space.visibility !== "public") return "private";
  if (!visibleWorks(space).length || space.guestPublication || !Number.isSafeInteger(space.revision) || space.revision < 1) return "link";
  return "hub";
}

export function visibleWorks(space: GalleryRecord) {
  return space.artworks.filter((work) => !work.hidden && !!work.id && !!(work.src || work.assetId || work.storagePath));
}

export function spaceAttachment(rooms: GalleryRecord[], ownerId: string, selected: CreatorSpaceReference, now = Date.now()) {
  const match = rooms.find((room) => room.id === selected.id);
  if (!ownerId || !match || (match.ownerId ? match.ownerId !== ownerId : match.effectiveRole !== "owner")
    || spaceShareMode(match, now) !== "hub" || match.revision !== selected.revision) return;
  const work = selected.artworkId ? visibleWorks(match).find((work) => work.id === selected.artworkId) : undefined;
  if (selected.artworkId && !work) return;
  return { room: match, work };
}

export function selectedRoomFirst(rooms: GalleryRecord[], requestedId: string | null, expanded: boolean) {
  const requested = rooms.find((room) => room.id === requestedId);
  const items = requested ? [requested, ...rooms.filter((room) => room !== requested)] : rooms;
  return expanded ? items : items.slice(0, 4);
}

export function hubLaunch(href: string) {
  const params = new URL(href).searchParams;
  const getId = (name: string) => {
    const id = params.get(name);
    return id && isValidSpaceIdentifier(id) ? id : undefined;
  };
  return { post: getId("post"), space: getId("space") };
}
