import type { PublicCreatorDirectoryEntry } from "./creatorProfile";
import type { GalleryRecord } from "./galleryRepository";

function searchable(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function searchPublicDirectory(
  spaces: GalleryRecord[],
  creators: PublicCreatorDirectoryEntry[],
  query: string,
) {
  const needle = searchable(query);
  if (!needle) return { spaces, creators: [] };
  return {
    spaces: spaces.filter((space) =>
      searchable(`${space.title} ${space.artist}`).includes(needle)
      || space.artworks?.some((art) => !art.hidden
        && searchable(`${art.title ?? ""} ${art.medium ?? ""}`).includes(needle)),
    ),
    creators: creators.filter((creator) => needle.startsWith("@")
      ? needle.length > 1 && searchable(`@${creator.handle}`).startsWith(needle)
      : searchable(`${creator.displayName} ${creator.handle} ${creator.bio}`).includes(needle)),
  };
}
