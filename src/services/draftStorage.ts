import type { GalleryDraft, TemplateId } from "../features/gallery/types";
import type { GalleryEditTarget } from "./galleryAccess";

const DATABASE_NAME = "aura-gallery-editor";
const DATABASE_VERSION = 2;
const LEGACY_STORE_NAME = "drafts";
const STORE_NAME = "projects";
const SCHEMA_VERSION = 2;
const FALLBACK_PREFIX = "aura-gallery-project-v2:";
const LEGACY_FALLBACK_PREFIX = "aura-gallery-draft-v1:";

export interface StoredGalleryDraft {
  projectId: string;
  templateId: TemplateId;
  schemaVersion: typeof SCHEMA_VERSION;
  revision: number;
  savedAt: string;
  draft: GalleryDraft;
  publication?: GalleryEditTarget;
  publishedDraftSignature?: string;
}

type LegacyStoredGalleryDraft = Omit<StoredGalleryDraft, "projectId" | "schemaVersion"> & {
  schemaVersion: 1;
};

const isTemplateId = (value: unknown): value is TemplateId =>
  value === "white-cube" || value === "nocturne" || value === "pavilion";

function isGalleryEditTarget(value: unknown): value is GalleryEditTarget {
  if (!value || typeof value !== "object") return false;
  const target = value as Partial<GalleryEditTarget>;
  return (
    typeof target.id === "string" &&
    typeof target.ownerId === "string" &&
    (target.accountUid === undefined || typeof target.accountUid === "string") &&
    typeof target.publishedAt === "string" &&
    typeof target.expiresAt === "string" &&
    (target.guestPublication === undefined || typeof target.guestPublication === "boolean") &&
    (target.visibility === "public" || target.visibility === "unlisted" || target.visibility === "private") &&
    (target.retention === "guest-10-days" || target.retention === "account-preview") &&
    target.accessVersion === 1 &&
    typeof target.revision === "number" &&
    Number.isInteger(target.revision) &&
    target.revision >= 1 &&
    (target.role === "owner" || target.role === "editor")
  );
}

function isStoredDraft(
  value: unknown,
  projectId?: string,
): value is StoredGalleryDraft {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<StoredGalleryDraft>;
  return (
    item.schemaVersion === SCHEMA_VERSION &&
    typeof item.projectId === "string" &&
    (!projectId || item.projectId === projectId) &&
    isTemplateId(item.templateId) &&
    typeof item.revision === "number" &&
    typeof item.savedAt === "string" &&
    (item.publication === undefined || isGalleryEditTarget(item.publication)) &&
    (item.publishedDraftSignature === undefined ||
      typeof item.publishedDraftSignature === "string") &&
    Boolean(
      item.draft &&
        item.draft.templateId === item.templateId &&
        Array.isArray(item.draft.artworks) &&
        Array.isArray(item.draft.decor),
    )
  );
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB is unavailable."));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      const transaction = request.transaction;
      let projects: IDBObjectStore;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        projects = database.createObjectStore(STORE_NAME, { keyPath: "projectId" });
        projects.createIndex("templateId", "templateId", { unique: false });
        projects.createIndex("savedAt", "savedAt", { unique: false });
      } else projects = transaction!.objectStore(STORE_NAME);

      if (!transaction || !database.objectStoreNames.contains(LEGACY_STORE_NAME)) return;
      const legacy = transaction.objectStore(LEGACY_STORE_NAME);
      const cursor = legacy.openCursor();
      cursor.onsuccess = () => {
        const entry = cursor.result;
        if (!entry) return;
        const value = entry.value as Partial<LegacyStoredGalleryDraft>;
        if (
          value.schemaVersion === 1 &&
          isTemplateId(value.templateId) &&
          value.draft?.templateId === value.templateId
        ) {
          projects.put({
            projectId: `legacy-${value.templateId}`,
            templateId: value.templateId,
            schemaVersion: SCHEMA_VERSION,
            revision: Number(value.revision) || 0,
            savedAt: value.savedAt || new Date().toISOString(),
            draft: value.draft,
          } satisfies StoredGalleryDraft);
        }
        entry.continue();
      };
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Draft storage could not be opened."));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  operation: (
    store: IDBObjectStore,
    finish: (value: T) => void,
    fail: (error: Error) => void,
  ) => void,
): Promise<T> {
  const database = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    let result: T;
    transaction.onabort = transaction.onerror = () =>
      reject(transaction.error ?? new Error("Draft storage failed."));
    // Request success precedes transaction completion. Only then may
    // the Studio report Saved or a caller safely navigate/reload.
    transaction.oncomplete = () => resolve(result);
    operation(store, (value) => { result = value; }, reject);
  }).finally(() => database.close());
}

function readFallback(projectId: string): StoredGalleryDraft | null {
  try {
    const raw = localStorage.getItem(`${FALLBACK_PREFIX}${projectId}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isStoredDraft(parsed, projectId) ? parsed : null;
  } catch {
    return null;
  }
}

function readLegacyFallback(projectId: string): StoredGalleryDraft | null {
  if (!projectId.startsWith("legacy-")) return null;
  const templateId = projectId.slice("legacy-".length);
  if (!isTemplateId(templateId)) return null;
  try {
    const raw = localStorage.getItem(`${LEGACY_FALLBACK_PREFIX}${templateId}`);
    if (!raw) return null;
    const legacy = JSON.parse(raw) as Partial<LegacyStoredGalleryDraft>;
    if (
      legacy.schemaVersion !== 1 ||
      legacy.templateId !== templateId ||
      legacy.draft?.templateId !== templateId ||
      !Array.isArray(legacy.draft.artworks) ||
      !Array.isArray(legacy.draft.decor)
    )
      return null;
    return {
      projectId,
      templateId,
      schemaVersion: SCHEMA_VERSION,
      revision: Number(legacy.revision) || 0,
      savedAt: legacy.savedAt || new Date().toISOString(),
      draft: legacy.draft,
    };
  } catch {
    return null;
  }
}

function listFallback(): StoredGalleryDraft[] {
  const records: StoredGalleryDraft[] = [];
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(FALLBACK_PREFIX)) continue;
      const record = readFallback(key.slice(FALLBACK_PREFIX.length));
      if (record) records.push(record);
    }
  } catch {
    return [];
  }
  return records;
}

export function createGalleryProjectId(templateId: TemplateId): string {
  const token = globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${templateId}-${token}`;
}

export function publishedGalleryProjectId(galleryId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(galleryId))
    throw new Error("Invalid published Space Project ID.");
  return `published-${galleryId}`;
}

// A quota error can leave an older IndexedDB value behind after the
// localStorage fallback has already committed a newer publication or edit.
function latestDraft(primary: StoredGalleryDraft | null, backup: StoredGalleryDraft | null) {
  if (!primary || !backup) return primary ?? backup;
  return backup.revision > primary.revision ||
    (backup.revision === primary.revision && backup.savedAt > primary.savedAt)
    ? backup : primary;
}

class DraftChangedError extends Error {
  constructor() {
    super("This draft changed in another window. Reopen My Spaces to review the latest version.");
  }
}

function checkExpectedDraft(actual: StoredGalleryDraft | null, expected?: StoredGalleryDraft | null) {
  // Only a hand-off that explicitly inspected a previous record opts in.
  if (expected === undefined) return;
  if (actual === null && expected === null) return;
  if (!actual || !expected || actual.revision !== expected.revision || actual.savedAt !== expected.savedAt
    || actual.projectId !== expected.projectId || actual.publication?.revision !== expected.publication?.revision
    || JSON.stringify(actual.draft) !== JSON.stringify(expected.draft)) throw new DraftChangedError();
}

export async function loadGalleryDraft(
  projectId: string,
): Promise<StoredGalleryDraft | null> {
  try {
    const result = await withStore<unknown>("readonly", (store, finish, fail) => {
      const request = store.get(projectId);
      request.onsuccess = () => finish(request.result);
      request.onerror = () =>
        fail(request.error ?? new Error("Draft could not be read."));
    });
    return latestDraft(isStoredDraft(result, projectId) ? result : null, readFallback(projectId))
      ?? readLegacyFallback(projectId);
  } catch {
    return readFallback(projectId) ?? readLegacyFallback(projectId);
  }
}

export async function listGalleryDrafts(
  templateId?: TemplateId,
): Promise<StoredGalleryDraft[]> {
  let records: StoredGalleryDraft[];
  try {
    const result = await withStore<unknown[]>("readonly", (store, finish, fail) => {
      const request = store.getAll();
      request.onsuccess = () => finish(request.result);
      request.onerror = () =>
        fail(request.error ?? new Error("Draft projects could not be read."));
    });
    records = result.filter((record): record is StoredGalleryDraft => isStoredDraft(record));
  } catch {
    records = [];
  }
  const byProject = new Map(records.map((record) => [record.projectId, record]));
  listFallback().forEach((record) => {
    if (latestDraft(byProject.get(record.projectId) ?? null, record) === record)
      byProject.set(record.projectId, record);
  });
  (["white-cube", "nocturne", "pavilion"] as TemplateId[]).forEach(
    (legacyTemplate) => {
      const record = readLegacyFallback(`legacy-${legacyTemplate}`);
      if (record && !byProject.has(record.projectId))
        byProject.set(record.projectId, record);
    },
  );
  return [...byProject.values()]
    .filter((record) => !templateId || record.templateId === templateId)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function saveGalleryDraft(
  projectId: string,
  draft: GalleryDraft,
  revision: number,
  publication?: GalleryEditTarget,
  publishedDraftSignature?: string,
  expected?: StoredGalleryDraft | null,
): Promise<StoredGalleryDraft> {
  const createRecord = (
    preservedPublication?: GalleryEditTarget,
    preservedPublishedDraftSignature?: string,
  ): StoredGalleryDraft => ({
      projectId,
      templateId: draft.templateId,
      schemaVersion: SCHEMA_VERSION,
      revision,
      savedAt: new Date().toISOString(),
      draft,
      ...(publication ?? preservedPublication
        ? { publication: publication ?? preservedPublication }
        : {}),
      ...(publishedDraftSignature ?? preservedPublishedDraftSignature
        ? {
            publishedDraftSignature:
              publishedDraftSignature ?? preservedPublishedDraftSignature,
          }
        : {}),
    });
  let currentRecord: StoredGalleryDraft | null = null;
  try {
    const saved = await withStore<StoredGalleryDraft>("readwrite", (store, finish, fail) => {
      const current = store.get(projectId);
      current.onerror = () =>
        fail(current.error ?? new Error("Existing draft could not be checked."));
      current.onsuccess = () => {
        const existing = latestDraft(
          isStoredDraft(current.result, projectId) ? current.result : null,
          readFallback(projectId),
        );
        currentRecord = existing;
        try {
          checkExpectedDraft(existing, expected);
        } catch (error) {
          fail(error as Error);
          return;
        }
        if (existing && existing.revision > revision) {
          finish(existing);
          return;
        }
        const record = createRecord(
          existing?.publication,
          existing?.publishedDraftSignature,
        );
        const request = store.put(record);
        request.onsuccess = () => finish(record);
        request.onerror = () =>
          fail(request.error ?? new Error("Draft could not be saved."));
      };
    });
    try {
      const backup = readFallback(projectId);
      if (backup && latestDraft(saved, backup) === saved && backup.revision < saved.revision)
        localStorage.removeItem(`${FALLBACK_PREFIX}${projectId}`);
    } catch {
      // Storage may be disabled.
    }
    return saved;
  } catch (error) {
    if (error instanceof DraftChangedError) throw error;
    const existing = latestDraft(currentRecord, readFallback(projectId));
    checkExpectedDraft(existing, expected);
    try {
      if (existing && existing.revision > revision) return existing;
      const record = createRecord(
        existing?.publication,
        existing?.publishedDraftSignature,
      );
      localStorage.setItem(`${FALLBACK_PREFIX}${projectId}`, JSON.stringify(record));
      return record;
    } catch {
      throw new Error("This browser could not save the Project locally.");
    }
  }
}

export async function deleteGalleryDraft(projectId: string): Promise<void> {
  try {
    await withStore<void>("readwrite", (store, finish, fail) => {
      const request = store.delete(projectId);
      request.onsuccess = () => finish();
      request.onerror = () =>
        fail(request.error ?? new Error("Draft could not be deleted."));
    });
  } catch {
    // The fallback is still removed below.
  }
  try {
    localStorage.removeItem(`${FALLBACK_PREFIX}${projectId}`);
    if (projectId.startsWith("legacy-"))
      localStorage.removeItem(
        `${LEGACY_FALLBACK_PREFIX}${projectId.slice("legacy-".length)}`,
      );
  } catch {
    // Storage may be disabled.
  }
}

export type AccountLinkedDraftExport = {
  projectId: string;
  templateId: TemplateId;
  revision: number;
  savedAt: string;
  publication: GalleryEditTarget;
  draft: Omit<GalleryDraft, "artworks"> & {
    artworks: Array<Omit<GalleryDraft["artworks"][number], "src"> & {
      mediaReference: { kind: "storage" | "same-origin" | "browser-object" | "embedded-data" | "unknown"; reference?: string };
    }>;
  };
};

function localMediaReference(source: string | undefined, storagePath?: string) {
  if (storagePath) return { kind: "storage" as const, reference: storagePath };
  if (!source) return { kind: "unknown" as const };
  if (source.startsWith("blob:")) return { kind: "browser-object" as const };
  if (source.startsWith("data:")) return { kind: "embedded-data" as const };
  if (/^(?:\.\/|\/|https?:\/\/)/.test(source))
    return { kind: "same-origin" as const, reference: source };
  return { kind: "unknown" as const };
}

/** Account export includes only drafts linked to this account. Anonymous and
 * unrelated browser work remains private to the device and is not removed. */
export async function accountLinkedDraftExport(uid: string): Promise<AccountLinkedDraftExport[]> {
  const records = await listGalleryDrafts();
  return records
    .filter((record): record is StoredGalleryDraft & { publication: GalleryEditTarget } =>
      record.publication?.accountUid === uid ||
      (record.publication?.role === "owner" && record.publication.ownerId === uid),
    )
    .map((record) => ({
      projectId: record.projectId,
      templateId: record.templateId,
      revision: record.revision,
      savedAt: record.savedAt,
      publication: record.publication,
      draft: {
        ...record.draft,
        artworks: record.draft.artworks.map(({ src, ...artwork }) => ({
          ...artwork,
          mediaReference: localMediaReference(src, artwork.storagePath),
        })),
      },
    }));
}

export async function clearAccountLinkedDrafts(uid: string): Promise<number> {
  const records = await listGalleryDrafts();
  const linked = records.filter((record) =>
    record.publication?.accountUid === uid ||
    (record.publication?.role === "owner" && record.publication.ownerId === uid),
  );
  for (const record of linked) await deleteGalleryDraft(record.projectId);
  return linked.length;
}
