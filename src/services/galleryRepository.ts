import type { GalleryDraft } from '../features/gallery/types';
import type {
  GalleryMember,
  GalleryEditTarget,
  GalleryPublishOptions,
  GalleryRetention,
  GalleryLifecycleStatus,
  GalleryInvite,
  GalleryRole,
  GalleryVisibility,
  GalleryDistribution,
  GallerySettingGuard,
} from './galleryAccess';
import type { AccountSession } from './accountTypes';

export interface GalleryRecord extends GalleryDraft {
  id: string;
  publishedAt: string;
  expiresAt: string;
  /** Immutable server-authored guest origin; Explore ends seven days after publishedAt. */
  guestPublication?: boolean;
  ownerId?: string;
  coverSrc?: string;
  coverPath?: string;
  visibility: GalleryVisibility;
  retention: GalleryRetention;
  accessVersion: number;
  revision: number;
  updatedAt: string;
  effectiveRole?: GalleryRole;
  lifecycleStatus: GalleryLifecycleStatus;
  trashedAt?: string;
  purgeAt?: string;
  /** Server-owned editorial approval. New, revised or lifecycle-changed Spaces fail closed until guarded review; placement-only changes preserve it. */
  discoverEligible?: boolean;
  /** User-controlled homepage placement. Missing legacy values resolve to true. */
  exploreListed: boolean;
  /** User-controlled public Creator-profile placement. Missing legacy values resolve to true. */
  creatorProfileListed: boolean;
}

/** Resolve the public image used by Discover without exposing Storage URLs. */
export function discoverCoverSource(
  record: Pick<GalleryRecord, 'id' | 'coverSrc' | 'coverPath'>,
): string | undefined {
  if (record.coverSrc) return record.coverSrc;
  return record.coverPath
    ? `/space-cards/${encodeURIComponent(record.id)}`
    : undefined;
}

export type EditableGalleryProject = {
  draft: GalleryDraft;
  target: GalleryEditTarget;
};

export class GalleryAccessDeniedError extends Error {
  readonly code = 'gallery-access-denied';

  constructor(readonly galleryId: string) {
    super('Sign in with an invited account to enter this private room.');
    this.name = 'GalleryAccessDeniedError';
  }
}

export interface GalleryRepository {
  publish(
    draft: GalleryDraft,
    roomCoverSource?: string,
    options?: GalleryPublishOptions,
  ): Promise<GalleryRecord>;
  updatePublished(
    target: GalleryEditTarget,
    draft: GalleryDraft,
    roomCoverSource?: string,
  ): Promise<GalleryRecord>;
  find(id: string): Promise<GalleryRecord | null>;
  findManifest(id: string): Promise<GalleryRecord | null>;
  hydrateGalleryArtworks(
    gallery: GalleryRecord,
    onArtwork?: (gallery: GalleryRecord, loaded: number, total: number) => void,
    retryPending?: boolean,
  ): Promise<GalleryRecord>;
  editableDraft(id: string): Promise<EditableGalleryProject>;
  discover(): Promise<GalleryRecord[]>;
  mine(onPartial?: () => void): Promise<GalleryRecord[]>;
  currentUserId(): Promise<string | null>;
  currentSession(): Promise<AccountSession | null>;
  listMembers(id: string): Promise<GalleryMember[]>;
  listInvites(): Promise<GalleryInvite[]>;
  acceptInvite(inviteId: string): Promise<void>;
  setMember(id: string, email: string, role: Exclude<GalleryRole, 'owner'>): Promise<void>;
  removeMember(id: string, email: string): Promise<void>;
  updateLifecycle(
    id: string,
    action: "archive" | "restore" | "renew" | "trash" | "visibility",
    visibility?: GalleryVisibility,
    guard?: GallerySettingGuard,
  ): Promise<void>;
  updateDistribution(id: string, distribution: GalleryDistribution): Promise<void>;
  delete(id: string): Promise<void>;
}

let repositoryPromise: Promise<GalleryRepository> | undefined;

function loadRepository(): Promise<GalleryRepository> {
  repositoryPromise ??= import('./firebaseGalleryRepository').then(
    ({ firebaseGalleryRepository }) => firebaseGalleryRepository
  );
  return repositoryPromise;
}

/**
 * Lightweight boundary used by the React bundle. Firebase, authentication,
 * Firestore, and the public-record validator are fetched only when a visitor
 * opens Discover, publishes, or follows a shared gallery link.
 */
export const galleryRepository: GalleryRepository = {
  async publish(draft, roomCoverSource, options) { return (await loadRepository()).publish(draft, roomCoverSource, options); },
  async updatePublished(target, draft, roomCoverSource) { return (await loadRepository()).updatePublished(target, draft, roomCoverSource); },
  async find(id) { return (await loadRepository()).find(id); },
  async findManifest(id) { return (await loadRepository()).findManifest(id); },
  async hydrateGalleryArtworks(gallery, onArtwork, retryPending) { return (await loadRepository()).hydrateGalleryArtworks(gallery, onArtwork, retryPending); },
  async editableDraft(id) { return (await loadRepository()).editableDraft(id); },
  async discover() { return (await loadRepository()).discover(); },
  async mine(onPartial) { return (await loadRepository()).mine(onPartial); },
  async currentUserId() { return (await loadRepository()).currentUserId(); },
  async currentSession() { return (await loadRepository()).currentSession(); },
  async listMembers(id) { return (await loadRepository()).listMembers(id); },
  async listInvites() { return (await loadRepository()).listInvites(); },
  async acceptInvite(inviteId) { return (await loadRepository()).acceptInvite(inviteId); },
  async setMember(id, email, role) { return (await loadRepository()).setMember(id, email, role); },
  async removeMember(id, email) { return (await loadRepository()).removeMember(id, email); },
  async updateLifecycle(id, action, visibility, guard) { return (await loadRepository()).updateLifecycle(id, action, visibility, guard); },
  async updateDistribution(id, distribution) { return (await loadRepository()).updateDistribution(id, distribution); },
  async delete(id) { return (await loadRepository()).delete(id); }
};
