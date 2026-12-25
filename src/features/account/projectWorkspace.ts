import type { GalleryDraft } from "../gallery/types";
import type { EditableGalleryProject, GalleryRecord } from "../../services/galleryRepository";
import {
  createGalleryProjectId, loadGalleryDraft, publishedGalleryProjectId, saveGalleryDraft, type StoredGalleryDraft,
} from "../../services/draftStorage";

function artworkSignature(artwork: GalleryDraft["artworks"][number]) {
  return {
    id: artwork.id,
    assetId: artwork.assetId,
    storagePath: artwork.storagePath,
    title: artwork.title,
    year: artwork.year,
    medium: artwork.medium,
    dimensions: artwork.dimensions,
    description: artwork.description,
    aspect: artwork.aspect,
    wall: artwork.wall,
    x: artwork.x,
    y: artwork.y,
    scale: artwork.scale,
    frame: artwork.frame,
    mat: artwork.mat,
    locked: artwork.locked,
    hidden: artwork.hidden,
  };
}

/** A stable, privacy-safe comparison of authored Space content. */
export function galleryDraftSignature(draft: GalleryDraft): string {
  return JSON.stringify({
    templateId: draft.templateId,
    scan: draft.scan,
    title: draft.title,
    artist: draft.artist,
    wall: draft.wall,
    floor: draft.floor,
    ceiling: draft.ceiling,
    lighting: draft.lighting,
    decor: draft.decor,
    artworks: draft.artworks.map(artworkSignature),
  });
}

export type PublishedProjectState = "published" | "changes" | "conflict";

export function publishedProjectState(
  room: GalleryRecord,
  stored?: StoredGalleryDraft,
): { state: PublishedProjectState; label: string; detail: string } {
  if (!stored) {
    return { state: "published", label: "Live", detail: `Revision ${room.revision}` };
  }
  const localRevision = stored.publication?.revision;
  const localDiffers = galleryDraftSignature(stored.draft) !==
    (localRevision === room.revision && stored.publishedDraftSignature || galleryDraftSignature(room));
  if (localRevision !== room.revision && localDiffers) {
    return {
      state: "conflict",
      label: "Review conflict",
      detail: `Local basis ${localRevision ?? "unknown"} · live revision ${room.revision}`,
    };
  }
  if (localDiffers) {
    return { state: "changes", label: "Changes not live", detail: `Based on revision ${room.revision}` };
  }
  return { state: "published", label: "Live", detail: `Revision ${room.revision}` };
}

// The listing may predate the server read. Never use a list revision to
// authorize an overwrite of the project currently on this device.
export function checkWorkspace(editable: EditableGalleryProject, stored: StoredGalleryDraft | null, uid: string) {
  const { target } = editable;
  const previous = stored?.publication;
  if ((target.accountUid && target.accountUid !== uid) ||
      (previous && (previous.id !== target.id || previous.ownerId !== target.ownerId ||
        (previous.accountUid && previous.accountUid !== uid)))) {
    throw new Error("This device has work linked to a different account. Sign in with that account to review it.");
  }
  if (!stored) return "live";
  if (previous?.revision === target.revision && stored.templateId === editable.draft.templateId) return "local";
  // Even identical metadata can point to different image bytes.
  return "conflict";
}

export async function keepPrivateCopy(stored: StoredGalleryDraft) {
  const projectId = createGalleryProjectId(stored.templateId);
  await saveGalleryDraft(projectId, stored.draft, 1, undefined, undefined, null);
  const saved = await loadGalleryDraft(projectId);
  if (!saved || saved.publication || JSON.stringify(saved.draft) !== JSON.stringify(stored.draft))
    throw new Error("The private copy could not be verified. Your linked project has not been replaced.");
  return projectId;
}

export async function prepareLinkedDraft(
  editable: EditableGalleryProject,
  stored: StoredGalleryDraft | null,
  keepLocal: boolean,
) {
  const { target, draft } = editable;
  const projectId = stored?.projectId ?? publishedGalleryProjectId(target.id);
  const selected = keepLocal && stored ? stored.draft : draft;
  const signature = keepLocal && stored?.publishedDraftSignature || galleryDraftSignature(draft);
  if (!keepLocal || !stored || JSON.stringify(stored.publication) !== JSON.stringify(target)) {
    const saved = await saveGalleryDraft(projectId, selected, (stored?.revision ?? 0) + 1, target, signature, stored);
    const persisted = await loadGalleryDraft(projectId);
    if (!persisted || persisted.savedAt !== saved.savedAt || persisted.revision !== saved.revision ||
        persisted.publication?.revision !== target.revision || JSON.stringify(persisted.draft) !== JSON.stringify(selected))
      throw new Error("The local project could not be verified. Please reopen My Spaces before editing.");
  }
  return projectId;
}
