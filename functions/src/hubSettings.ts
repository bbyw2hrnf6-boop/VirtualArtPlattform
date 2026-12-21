/** Keep Firestore's full precision. A second write in the same millisecond
 * must invalidate an old preview, too. */
export function profileVersion(time?: { seconds: number; nanoseconds: number }) {
  if (!time) return undefined;
  const seconds = new Date(time.seconds * 1000).toISOString().slice(0, -5);
  return seconds + "." + String(time.nanoseconds).padStart(9, "0") + "Z";
}

export function acceptsProfilePublication(
  profile: Record<string, unknown> | undefined,
  version: string | undefined,
  consent: unknown,
) {
  if (profile?.profilePublic === true) return true;
  const image = profile?.imagePresent === true;
  const cover = profile?.coverPresent === true;
  if (!image && !cover && consent === undefined) return true;
  if (!version || !consent || typeof consent !== "object" || Array.isArray(consent)) return false;
  const preview = consent as Record<string, unknown>;
  return preview.updatedAt === version && preview.image === image && preview.cover === cover;
}

/** A named toggle can only update its own field. Legacy callers may still
 * explicitly submit both preferences together. */
export function placementPatch(
  data: Record<string, unknown>,
  input: Record<string, unknown>,
) {
  const { field, exploreListed, creatorProfileListed } = input;
  if (typeof exploreListed !== "boolean" || typeof creatorProfileListed !== "boolean")
    return null;
  if (field !== undefined && field !== "exploreListed" && field !== "creatorProfileListed")
    return null;
  if (field !== "exploreListed" && creatorProfileListed && data.guestPublication === true)
    return null;
  if (field === "exploreListed") return { exploreListed };
  if (field === "creatorProfileListed") return { creatorProfileListed };
  return { exploreListed, creatorProfileListed };
}

export function clearInactivePlacements(previous: unknown, next: unknown) {
  return previous === "public" && next === "public"
    ? {}
    : { exploreListed: false, creatorProfileListed: false };
}

export function matchesGallerySettings(
  data: Record<string, unknown>,
  input: Record<string, unknown>,
) {
  return (input.expectedRevision === undefined ||
    (Number.isSafeInteger(input.expectedRevision) && input.expectedRevision === (data.revision ?? 1)))
    && (input.expectedVisibility === undefined || input.expectedVisibility === data.visibility);
}

/** Permits issued before scoped toggles carry only their original visibility. */
export function revisionPlacementMatches(
  permit: Record<string, unknown> | undefined,
  live: { visibility: string; exploreListed: boolean; creatorProfileListed: boolean },
) {
  return permit?.visibility === live.visibility
    && (permit.exploreListed === undefined || permit.exploreListed === live.exploreListed)
    && (permit.creatorProfileListed === undefined || permit.creatorProfileListed === live.creatorProfileListed);
}

export function discussionPage<T extends { id: string }>(descending: readonly T[]) {
  const hasMore = descending.length > 100;
  const documents = descending.slice(0, 100).reverse();
  return { documents, hasMore, ...(hasMore ? { olderCursor: documents[0].id } : {}) };
}

export function matchesReplyAlert(
  data: Record<string, unknown> | undefined,
  postCreatorId: string,
  postId: string,
) {
  return data?.kind === "comment" && data.postCreatorId === postCreatorId && data.postId === postId
    && typeof data.replyToCommentId === "string";
}
