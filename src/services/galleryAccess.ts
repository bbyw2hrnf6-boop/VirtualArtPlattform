export type GalleryVisibility = "public" | "unlisted" | "private";
export type GalleryRole = "owner" | "editor" | "viewer";
export type GalleryRetention = "guest-10-days" | "account-preview";
export type GalleryLifecycleStatus = "active" | "archived" | "trashed";

export type GalleryPublishOptions = {
  visibility: GalleryVisibility;
  /** List this public Space in the homepage Explore Spaces surface. */
  exploreListed?: boolean;
  /** Also show this public Space on the owner's public Creator profile. */
  creatorProfileListed?: boolean;
};

export type GallerySettingGuard = {
  expectedRevision?: number;
  expectedVisibility?: GalleryVisibility;
};

export type GalleryDistribution = GallerySettingGuard & {
  exploreListed: boolean;
  creatorProfileListed: boolean;
  /** Single-placement edits leave the other server-side value untouched. */
  field?: "exploreListed" | "creatorProfileListed";
};

export type GalleryMember = {
  email: string;
  role: Exclude<GalleryRole, "owner">;
  addedAt: string;
  status?: "active" | "pending";
  inviteId?: string;
};

export type GalleryInvite = {
  id: string;
  galleryId: string;
  galleryTitle: string;
  email: string;
  role: Exclude<GalleryRole, "owner">;
  expiresAt: string;
};

export type GalleryEditTarget = {
  id: string;
  ownerId: string;
  /** Account that created this device-local edit link; not a public ACL field. */
  accountUid?: string;
  publishedAt: string;
  expiresAt: string;
  visibility: GalleryVisibility;
  guestPublication?: boolean;
  retention: GalleryRetention;
  accessVersion: number;
  revision: number;
  exploreListed?: boolean;
  creatorProfileListed?: boolean;
  role: Extract<GalleryRole, "owner" | "editor">;
};

export const visibilityLabel: Record<GalleryVisibility, string> = {
  public: "Public",
  unlisted: "Unlisted",
  private: "Private",
};
