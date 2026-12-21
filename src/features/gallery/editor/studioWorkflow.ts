import { galleryDraftSignature } from "../../account/projectWorkspace";
import type { GalleryEditTarget, GalleryPublishOptions, GalleryVisibility } from "../../../services/galleryAccess";
import type { GalleryRecord } from "../../../services/galleryRepository";
import { saveGalleryDraft, loadGalleryDraft } from "../../../services/draftStorage";
import { isValidSpaceIdentifier } from "../../../services/spaceRoutes";
import type { Artwork, GalleryDraft, TemplateId } from "../types";
import { findAvailableArtworkPlacement, galleryWalls } from "./placementValidation";

/** My Spaces may open published-<Space ID> or the original local project. */
export function studioProjectRoute(hash: string) {
  const match = /^\/create\/(white-cube|nocturne|pavilion)(?:\/([a-zA-Z0-9_-]+))?$/.exec(hash);
  if (!match) return null;
  const template = match[1] as TemplateId;
  const demoArt = match[2] === "demo";
  return { template, demoArt, projectId: demoArt ? `demo-${template}` : match[2] ?? `legacy-${template}` };
}

export function studioHubNavigation(href: string) {
  const request = new URL(href).searchParams.get("hubPost");
  const post = request && isValidSpaceIdentifier(request) ? request : undefined;
  return { post, hub: post ? `/creator-hub?post=${post}#creator-feed` : "/creator-hub" };
}

export function initialPublicationOptions(
  visibility: GalleryVisibility,
  explore: boolean,
  profile: boolean,
  guest: boolean,
): GalleryPublishOptions {
  const audience = guest ? "public" : visibility;
  return {
    visibility: audience,
    exploreListed: audience === "public" && explore,
    creatorProfileListed: !guest && audience === "public" && profile,
  };
}

export function reviewStillCurrent(editing: GalleryEditTarget, online: GalleryRecord | null) {
  return online !== null && editing.id === online.id &&
    editing.ownerId === online.ownerId && editing.revision === online.revision &&
    editing.visibility === online.visibility && online.lifecycleStatus === "active" &&
    (editing.exploreListed ?? true) === online.exploreListed &&
    (editing.creatorProfileListed ?? true) === online.creatorProfileListed;
}

/** Saving the confirmed server receipt never performs a second online write. */
export async function saveStudioCopy(
  projectId: string,
  draft: GalleryDraft,
  revision: number,
  target?: GalleryEditTarget,
  signature?: string,
) {
  const saved = await saveGalleryDraft(projectId, draft, revision, target, signature);
  const stored = await loadGalleryDraft(projectId);
  if (!stored || stored.revision !== revision || stored.savedAt !== saved.savedAt ||
      (target && (stored.publication?.id !== target.id || stored.publication.revision !== target.revision)) ||
      (signature && signature !== stored.publishedDraftSignature) ||
      galleryDraftSignature(stored.draft) !== galleryDraftSignature(draft) ||
      stored.draft.artworks.some((artwork, index) => artwork.src !== draft.artworks[index]?.src)) {
    throw new Error("The local project could not be verified.");
  }
}

export function duplicateArtwork(draft: GalleryDraft, source: Artwork, id: string): Artwork | undefined {
  const copy = {
    ...source,
    id,
    title: `${source.title || "Untitled artwork"} copy`.slice(0, 80),
  };
  const proposal = { ...draft, artworks: [...draft.artworks, copy] };
  const walls = [source.wall, ...galleryWalls(draft.templateId).filter(wall => wall !== source.wall)];
  for (const wall of walls) {
    const placement = findAvailableArtworkPlacement(
      proposal, copy.id, wall, wall === source.wall ? source.x + 0.5 : 0, source.y,
    );
    if (placement) return { ...copy, ...placement };
  }
}

/** A local review aid only. No draft image or source URL is in the signature. */
export function previousArtworkStates(signature?: string) {
  const result = new Map<string, Pick<Artwork, "title" | "y" | "hidden">>();
  if (signature) {
    try {
      const previous = JSON.parse(signature)?.artworks;
      if (Array.isArray(previous))
        for (const item of previous) {
          if (typeof item?.id === "string" && typeof item.title === "string" && Number.isFinite(item.y))
            result.set(item.id, { title: item.title, y: item.y, hidden: item.hidden === true });
        }
    } catch { /* Older local records may not include a comparable signature. */ }
  }
  return result;
}
