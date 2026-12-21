import { classifySpaceForDelivery, parseSpaceIdentifier } from "./spaceSeo.js";
import {
  isCreatorProfileSpaceListed,
  parseCreatorPostInput,
  type PublicCreatorPost,
  type PublicCreatorProfile,
} from "./creatorIdentity.js";

type RecordData = Record<string, unknown>;

/** Only these identifiers are stored. Text, images, ownership and visibility are
 * resolved afresh against the published gallery on every read. */
export type CreatorSpaceReference = {
  id: string;
  revision: number;
  artworkId?: string;
};

export type CreatorPostSpace = CreatorSpaceReference & {
  title: string;
  coverUrl: string;
  artworkTitle?: string;
};

export function parseCreatorSpaceReference(value: unknown): CreatorSpaceReference | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as RecordData;
  if (Object.keys(data).some((key) => !["id", "revision", "artworkId"].includes(key))) return null;
  const id = parseSpaceIdentifier(data.id);
  const { revision, artworkId } = data;
  if (!id || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) return null;
  if (artworkId !== undefined && (typeof artworkId !== "string" || !artworkId.trim() || artworkId.length > 100)) return null;
  return { id, revision, ...(artworkId ? { artworkId } : {}) };
}

function timestamp(value: unknown) {
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function")
    return Number(value.toMillis());
  return Number.NaN;
}

/** A direct share in an authenticated follower's feed and a public profile
 * listing are distinct. A share must never grant discovery approval. */
export function projectCreatorPostSpace(
  reference: CreatorSpaceReference,
  gallery: RecordData | undefined,
  ownerId: string,
  audience: "hub" | "profile",
  now = Date.now(),
): CreatorPostSpace | null {
  if (!gallery || !ownerId || gallery.ownerId !== ownerId || gallery.guestPublication === true
    || gallery.visibility !== "public" || gallery.lifecycleStatus !== "active"
    || gallery.moderationStatus === "removed" || gallery.revision !== reference.revision) return null;
  const published = timestamp(gallery.publishedAt);
  if (!Number.isSafeInteger(published) || published < 0 || published > now) return null;
  const space = classifySpaceForDelivery(reference.id, gallery, now);
  if (space.kind !== "public") return null;
  if (audience === "profile" && (!space.indexEligible || !isCreatorProfileSpaceListed(gallery))) return null;
  if (!Array.isArray(gallery.artworks)) return null;
  const artwork = gallery.artworks.find((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const value = item as RecordData;
    return (reference.artworkId === undefined || value.id === reference.artworkId)
      && (value.hidden === undefined || value.hidden === false)
      && value.moderationStatus !== "removed"
      && [value.src, value.assetId, value.storagePath].some((source) => typeof source === "string" && source.length > 0);
  });
  if (!artwork) return null;
  const artworkTitle = typeof artwork.title === "string" ? artwork.title.trim().slice(0, 80) : "";
  return {
    id: space.id,
    revision: space.revision,
    title: space.title,
    coverUrl: "/space-cards/" + space.id + "?v=" + space.revision + "&post=1",
    ...(reference.artworkId ? { artworkId: reference.artworkId, artworkTitle: artworkTitle || "Untitled work" } : {}),
  };
}

export function projectCreatorPost(
  id: string,
  data: RecordData,
  profile: PublicCreatorProfile,
  ownerId: string,
  galleries: ReadonlyMap<string, RecordData>,
  audience: "hub" | "profile",
): PublicCreatorPost | null {
  if (data.moderationStatus === "removed") return null;
  const body = parseCreatorPostInput(data.body);
  const createdAt = typeof data.createdAt === "string" || typeof data.createdAt === "number"
    ? new Date(data.createdAt).getTime() : timestamp(data.createdAt);
  if (!body || !Number.isSafeInteger(createdAt) || !Number.isFinite(new Date(createdAt).getTime())) return null;
  const ref = parseCreatorSpaceReference(data.space);
  const space = ref && projectCreatorPostSpace(ref, galleries.get(ref.id), ownerId, audience);
  // Never downgrade an inaccessible attachment into an apparently ordinary note.
  if (data.space !== undefined && !space) return null;
  return {
    id,
    handle: profile.handle,
    displayName: profile.displayName,
    body,
    createdAt: new Date(createdAt).toISOString(),
    reactionCount: Number.isSafeInteger(data.reactionCount) ? Math.max(0, Number(data.reactionCount)) : 0,
    commentCount: Number.isSafeInteger(data.commentCount) ? Math.max(0, Number(data.commentCount)) : 0,
    ...(space ? { space } : {}),
  };
}

/** Keep an explicitly opened conversation available even when it sorts below
 * the ordinary feed window. The caller supplies only authorized projections. */
export function creatorFeedWindow(posts: PublicCreatorPost[], target?: { id: string; handle: string }) {
  const sorted = [...posts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const recent = sorted.slice(0, 30);
  const opened = target && sorted.find((post) => post.id === target.id && post.handle === target.handle);
  return opened && !recent.includes(opened) ? [...recent, opened] : recent;
}
