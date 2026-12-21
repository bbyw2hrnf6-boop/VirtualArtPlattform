import { useState } from "react";
import { isValidSpaceIdentifier } from "../../services/spaceRoutes";

const key = (viewer: string) => `lieuva:hub:saved-spaces:v1:${viewer}`;

export function readSavedSpaces(viewer: string): string[] {
  if (!viewer) return [];
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key(viewer)) ?? "[]");
    return Array.isArray(saved)
      ? [...new Set(saved.filter((id) => typeof id === "string" && isValidSpaceIdentifier(id)))]
      : [];
  } catch {
    return [];
  }
}

export function changeSavedSpace(viewer: string, id: string, save: boolean) {
  if (!viewer || !isValidSpaceIdentifier(id)) throw new Error("Missing account or Space.");
  const others = readSavedSpaces(viewer).filter((value) => value !== id);
  const ids = save ? [id, ...others] : others;
  if (ids.length) localStorage.setItem(key(viewer), JSON.stringify(ids));
  else localStorage.removeItem(key(viewer));
  return ids;
}

/** Saved links are device-local. Titles, thumbnails and access grants are never stored. */
export function useSavedSpaces(viewer: string) {
  const [snapshot, setSnapshot] = useState(() => ({ viewer, ids: readSavedSpaces(viewer), error: "" }));
  const current = snapshot.viewer === viewer ? snapshot : { ids: readSavedSpaces(viewer), error: "" };
  const change = (id: string, save: boolean) => {
    try {
      setSnapshot({ viewer, ids: changeSavedSpace(viewer, id, save), error: "" });
    } catch {
      setSnapshot({ viewer, ids: current.ids, error: "Couldn’t update saved links. Check storage access on this device." });
    }
  };
  return { ...current, change };
}
