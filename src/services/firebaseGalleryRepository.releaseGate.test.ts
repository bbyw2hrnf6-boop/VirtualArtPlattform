import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GalleryDraft } from "../features/gallery/types";
import type { GalleryEditTarget } from "./galleryAccess";

type MockUser = {
  uid: string;
  email: string | null;
  displayName: string | null;
  isAnonymous: boolean;
  emailVerified: boolean;
  providerData: Array<{ providerId: string }>;
  getIdToken: () => Promise<string>;
};

type MockReference = { path: string };
type QueryClause = { kind: "where" | "orderBy" | "limit" | "startAfter"; field?: string; op?: string; value?: unknown };
type MockQuery = { path: string; group?: string; clauses: QueryClause[] };

const mock = vi.hoisted(() => {
  class Timestamp {
    constructor(readonly date: Date) {}
    static fromDate(date: Date) { return new Timestamp(new Date(date)); }
    static fromMillis(value: number) { return new Timestamp(new Date(value)); }
    toDate() { return new Date(this.date); }
  }

  const state = {
    documents: new Map<string, Record<string, unknown>>(),
    objects: new Map<string, Blob>(),
    currentUser: null as MockUser | null,
    uploadCount: 0,
    failUploadAt: 0,
    directUploadCount: 0,
    assetUploadResponseLosses: 0,
    assetUploadRequestIds: [] as string[],
    failSetDoc: false,
    failTransaction: false,
    initialFinalizeResponseLosses: 0,
    revisionFinalizeResponseLosses: 0,
    approveInitialBeforeRecovery: false,
    approveRevisionBeforeRecovery: false,
    callableFailure: null as Error | null,
    denyMemberGroup: false,
    deletedObjects: [] as string[],
    abortedGalleryIds: [] as string[],
    abortedRevisions: [] as Array<{ galleryId: string; revisionId: string }>,
    publicationPermits: new Map<string, { ownerId: string; visibility: string; expiresAt: string; guestPublication: boolean }>(),
    revisionPermits: new Map<string, { ownerId: string; uploaderId: string; expiresAt: string }>(),
    clock: new Date("2026-08-23T10:00:00.000Z"),
  };

  return { Timestamp, state };
});

function firebaseError(code: string, message = code) {
  return Object.assign(new Error(message), { code });
}

function snapshot(path: string, data?: Record<string, unknown>) {
  const id = path.split("/").at(-1) ?? path;
  return {
    id,
    ref: { path, parent: { parent: path.includes("/members/")
      ? { path: path.split("/members/")[0] }
      : null } },
    exists: () => Boolean(data),
    data: () => data,
  };
}

function currentEmail() {
  return mock.state.currentUser?.email?.toLowerCase() ?? "";
}

function canReadGallery(data: Record<string, unknown> | undefined, galleryId: string) {
  if (!data) return true;
  const user = mock.state.currentUser;
  if (user && data.ownerId === user.uid) return true;
  const active = data.lifecycleStatus === "active"
    && data.expiresAt instanceof mock.Timestamp
    && (data.expiresAt as InstanceType<typeof mock.Timestamp>).toDate() > mock.state.clock;
  if (!active) return false;
  if (data.visibility === "public" || data.visibility === "unlisted") return true;
  return Boolean(currentEmail() && mock.state.documents.has(`galleries/${galleryId}/members/${currentEmail()}`));
}

function queryDocuments(input: MockQuery) {
  let entries: Array<[string, Record<string, unknown>]>;
  if (input.group === "members") {
    if (mock.state.denyMemberGroup) throw firebaseError("permission-denied");
    entries = [...mock.state.documents.entries()].filter(([path]) => path.includes("/members/"));
  } else {
    const prefix = `${input.path}/`;
    entries = [...mock.state.documents.entries()].filter(([path]) => {
      if (!path.startsWith(prefix)) return false;
      return !path.slice(prefix.length).includes("/");
    });
  }
  for (const clause of input.clauses) {
    if (clause.kind !== "where") continue;
    entries = entries.filter(([, data]) => {
      const actual = data[clause.field!];
      if (clause.op === "==") return actual === clause.value;
      if (clause.op === "in") return Array.isArray(clause.value) && clause.value.includes(actual);
      if (clause.op === ">") {
        const left = actual instanceof mock.Timestamp ? actual.toDate().getTime() : Number(actual);
        const right = clause.value instanceof mock.Timestamp
          ? clause.value.toDate().getTime()
          : Number(clause.value);
        return left > right;
      }
      return true;
    });
  }
  const maximum = input.clauses.find((clause) => clause.kind === "limit")?.value;
  const cursor = input.clauses.find((clause) => clause.kind === "startAfter")?.value;
  if (typeof cursor === "string") entries = entries.slice(entries.findIndex(([path]) => path === cursor) + 1);
  if (typeof maximum === "number") entries = entries.slice(0, maximum);
  return entries.map(([path, data]) => snapshot(path, data));
}

vi.mock("firebase/auth", () => ({
  signInAnonymously: vi.fn(async () => {
    const user = makeUser("anonymous", null, "anonymous", false);
    mock.state.currentUser = user;
    return { user };
  }),
  signOut: vi.fn(async () => { mock.state.currentUser = null; }),
}));

vi.mock("firebase/firestore", () => ({
  Timestamp: mock.Timestamp,
  collection: (_db: unknown, ...segments: string[]) => ({ path: segments.join("/"), clauses: [] }),
  collectionGroup: (_db: unknown, group: string) => ({ path: "", group, clauses: [] }),
  doc: (_db: unknown, ...segments: string[]) => ({ path: segments.join("/") }),
  where: (field: string, op: string, value: unknown) => ({ kind: "where", field, op, value }),
  orderBy: (field: string) => ({ kind: "orderBy", field }),
  limit: (value: number) => ({ kind: "limit", value }),
  startAfter: (value: ReturnType<typeof snapshot>) => ({ kind: "startAfter", value: value.ref.path }),
  query: (base: MockQuery, ...clauses: QueryClause[]) => ({ ...base, clauses: [...base.clauses, ...clauses] }),
  serverTimestamp: () => mock.Timestamp.fromDate(mock.state.clock),
  getDoc: vi.fn(async (reference: MockReference) => {
    const data = mock.state.documents.get(reference.path);
    const match = /^galleries\/([^/]+)$/.exec(reference.path);
    if (match && data && !canReadGallery(data, match[1]))
      throw firebaseError("permission-denied", "Private room");
    return snapshot(reference.path, data);
  }),
  getDocs: vi.fn(async (input: MockQuery) => ({ docs: queryDocuments(input) })),
  setDoc: vi.fn(async (reference: MockReference, data: Record<string, unknown>) => {
    mock.state.documents.set(reference.path, data);
  }),
  deleteDoc: vi.fn(async (reference: MockReference) => { mock.state.documents.delete(reference.path); }),
  runTransaction: vi.fn(async (_db: unknown, operation: (transaction: {
    get: (reference: MockReference) => Promise<ReturnType<typeof snapshot>>;
    set: (reference: MockReference, data: Record<string, unknown>) => void;
  }) => Promise<void>) => {
    const staged = new Map<string, Record<string, unknown>>();
    await operation({
      get: async (reference) => snapshot(reference.path, mock.state.documents.get(reference.path)),
      set: (reference, data) => staged.set(reference.path, data),
    });
    staged.forEach((data, path) => mock.state.documents.set(path, data));
  }),
}));

vi.mock("firebase/storage", () => ({
  ref: (_storage: unknown, path: string) => ({ path }),
  uploadBytes: vi.fn(async (reference: MockReference, blob: Blob) => {
    mock.state.directUploadCount += 1;
    mock.state.uploadCount += 1;
    if (mock.state.failUploadAt > 0 && mock.state.uploadCount >= mock.state.failUploadAt)
      throw firebaseError("storage/retry-limit-exceeded", "upload failed");
    mock.state.objects.set(reference.path, blob);
    return { ref: reference };
  }),
  getBlob: vi.fn(async (reference: MockReference) => {
    const galleryId = reference.path.split("/")[2];
    const gallery = mock.state.documents.get(`galleries/${galleryId}`);
    if (gallery && !canReadGallery(gallery, galleryId))
      throw firebaseError("storage/unauthorized", "Private media");
    const blob = mock.state.objects.get(reference.path);
    if (!blob) throw firebaseError("storage/object-not-found", reference.path);
    return blob;
  }),
  deleteObject: vi.fn(async (reference: MockReference) => {
    mock.state.deletedObjects.push(reference.path);
    mock.state.objects.delete(reference.path);
  }),
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => async (payload: Record<string, unknown>) => {
    const {
      galleryId,
      visibility,
      email,
      role,
      inviteId,
      action,
      exploreListed,
      creatorProfileListed,
      revisionId,
      expectedRevision,
    } = payload;
    if (mock.state.callableFailure) throw mock.state.callableFailure;
    const user = mock.state.currentUser;
    if (name === "beginAuraGalleryPublication") {
      if (!user || (!user.isAnonymous && !user.emailVerified) || (user.isAnonymous && visibility !== "public"))
        throw firebaseError("functions/unauthenticated", "Verified account required");
      const expiresAt = "2027-08-23T10:00:00.000Z";
      mock.state.publicationPermits.set(String(galleryId), {
        ownerId: user.uid,
        visibility: String(visibility),
        expiresAt,
        guestPublication: user.isAnonymous,
      });
      return { data: { expiresAt, retention: "account-preview", guestPublication: user.isAnonymous } };
    }
    if (name === "uploadAuraGalleryAsset") {
      mock.state.assetUploadRequestIds.push(String(payload.requestId));
      mock.state.uploadCount += 1;
      if (mock.state.failUploadAt > 0 && mock.state.uploadCount >= mock.state.failUploadAt)
        throw firebaseError("functions/unavailable", "upload failed");
      const id = String(galleryId);
      const revision = revisionId === undefined ? undefined : String(revisionId);
      const initialPermit = mock.state.publicationPermits.get(id);
      const revisionPermit = revision === undefined
        ? undefined
        : mock.state.revisionPermits.get(`${id}:${revision}`);
      const ownerId = initialPermit?.ownerId ?? revisionPermit?.ownerId;
      if (!user || !ownerId)
        throw firebaseError("functions/failed-precondition", "Upload permit unavailable");
      const kind = payload.kind;
      const index = Number(payload.index);
      const root = `published/${ownerId}/${id}${revision ? `/revisions/${revision}` : ""}`;
      const path = kind === "cover"
        ? `${root}/cover.webp`
        : `${root}/artworks/${index + 1}.webp`;
      const binary = atob(String(payload.bytesBase64));
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const existing = mock.state.objects.get(path);
      if (existing) {
        const existingBytes = new Uint8Array(await existing.arrayBuffer());
        if (
          existingBytes.length !== bytes.length
          || existingBytes.some((value, position) => value !== bytes[position])
        ) throw firebaseError("functions/already-exists", "Different immutable bytes");
      } else {
        mock.state.objects.set(path, new Blob([bytes], { type: String(payload.contentType) }));
      }
      if (mock.state.assetUploadResponseLosses > 0) {
        mock.state.assetUploadResponseLosses -= 1;
        throw firebaseError("functions/unavailable", "response lost after create");
      }
      return { data: { path, bytes: bytes.length, idempotent: Boolean(existing) } };
    }
    if (name === "finalizeAuraGalleryPublication") {
      if (mock.state.failSetDoc) throw firebaseError("firestore/unavailable", "write failed");
      const id = String(galleryId);
      const permit = mock.state.publicationPermits.get(id);
      const existing = mock.state.documents.get(`galleries/${id}`);
      if (existing && existing.ownerId === user?.uid && existing.revision === 1) {
        const publishedAt = existing.publishedAt as InstanceType<typeof mock.Timestamp>;
        const expiresAt = existing.expiresAt as InstanceType<typeof mock.Timestamp>;
        const updatedAt = existing.updatedAt as InstanceType<typeof mock.Timestamp>;
        const result = { data: {
          publishedAt: publishedAt.toDate().toISOString(),
          expiresAt: expiresAt.toDate().toISOString(),
          updatedAt: updatedAt.toDate().toISOString(),
          revision: 1,
          guestPublication: existing.guestPublication,
          discoverEligible: existing.discoverEligible === true,
        } };
        if (mock.state.initialFinalizeResponseLosses > 0) {
          mock.state.initialFinalizeResponseLosses -= 1;
          throw firebaseError("functions/unavailable", "response lost after commit");
        }
        return result;
      }
      if (!user || !permit || permit.ownerId !== user.uid)
        throw firebaseError("functions/permission-denied", "Publication permit unavailable");
      const publishedAt = mock.Timestamp.fromDate(mock.state.clock);
      const expiresAt = mock.Timestamp.fromDate(new Date(permit.expiresAt));
      const draft = payload.draft as GalleryDraft;
      const distribution = payload.distribution as { exploreListed: boolean; creatorProfileListed: boolean };
      if (permit.guestPublication && distribution.creatorProfileListed)
        throw firebaseError("functions/invalid-argument", "Guest profile placement denied");
      mock.state.documents.set(`galleries/${id}`, {
        ...draft,
        coverPath: `published/${permit.ownerId}/${id}/cover.webp`,
        ownerId: permit.ownerId,
        publishedAt,
        expiresAt,
        schemaVersion: 3,
        visibility: permit.visibility,
        retention: "account-preview",
        accessVersion: 1,
        ...distribution,
        guestPublication: permit.guestPublication,
        discoverEligible: false,
        revision: 1,
        updatedAt: publishedAt,
        lifecycleStatus: "active",
      });
      mock.state.publicationPermits.delete(id);
      if (mock.state.initialFinalizeResponseLosses > 0) {
        mock.state.initialFinalizeResponseLosses -= 1;
        if (mock.state.approveInitialBeforeRecovery) {
          const committed = mock.state.documents.get(`galleries/${id}`);
          if (committed) committed.discoverEligible = true;
          mock.state.approveInitialBeforeRecovery = false;
        }
        throw firebaseError("functions/unavailable", "response lost after commit");
      }
      return { data: {
        publishedAt: publishedAt.toDate().toISOString(),
        expiresAt: expiresAt.toDate().toISOString(),
        updatedAt: publishedAt.toDate().toISOString(),
        revision: 1,
        guestPublication: permit.guestPublication,
        discoverEligible: false,
      } };
    }
    if (name === "abortAuraGalleryPublication") {
      const id = String(galleryId);
      const permit = mock.state.publicationPermits.get(id);
      const prefix = `published/${permit?.ownerId ?? user?.uid}/${id}/`;
      for (const path of [...mock.state.objects.keys()]) {
        if (!path.startsWith(prefix)) continue;
        mock.state.deletedObjects.push(path);
        mock.state.objects.delete(path);
      }
      mock.state.publicationPermits.delete(id);
      mock.state.abortedGalleryIds.push(id);
      return { data: { status: "clean" } };
    }
    if (name === "beginAuraGalleryRevision") {
      const id = String(galleryId);
      const revision = String(revisionId);
      const current = mock.state.documents.get(`galleries/${id}`);
      if (!user || !current || current.revision !== expectedRevision)
        throw firebaseError("functions/failed-precondition", "Revision changed");
      const ownerId = String(current.ownerId);
      const expiresAt = (current.expiresAt as InstanceType<typeof mock.Timestamp>).toDate().toISOString();
      mock.state.revisionPermits.set(`${id}:${revision}`, {
        ownerId,
        uploaderId: user.uid,
        expiresAt,
      });
      return { data: { ownerId, expiresAt, retention: "account-preview" } };
    }
    if (name === "finalizeAuraGalleryRevision") {
      if (mock.state.failTransaction)
        throw firebaseError("firestore/unavailable", "transaction failed");
      const id = String(galleryId);
      const revision = String(revisionId);
      const current = mock.state.documents.get(`galleries/${id}`);
      const permit = mock.state.revisionPermits.get(`${id}:${revision}`);
      const expectedCoverPath = `published/${String(current?.ownerId)}/${id}/revisions/${revision}/cover.webp`;
      if (
        user
        && current
        && current.revision === Number(expectedRevision) + 1
        && current.coverPath === expectedCoverPath
      ) {
        const result = { data: {
          publishedAt: (current.publishedAt as InstanceType<typeof mock.Timestamp>).toDate().toISOString(),
          expiresAt: (current.expiresAt as InstanceType<typeof mock.Timestamp>).toDate().toISOString(),
          updatedAt: (current.updatedAt as InstanceType<typeof mock.Timestamp>).toDate().toISOString(),
          revision: Number(expectedRevision) + 1,
          discoverEligible: current.discoverEligible === true,
        } };
        if (mock.state.revisionFinalizeResponseLosses > 0) {
          mock.state.revisionFinalizeResponseLosses -= 1;
          throw firebaseError("functions/unavailable", "response lost after commit");
        }
        return result;
      }
      if (!user || !current || !permit || permit.uploaderId !== user.uid || current.revision !== expectedRevision)
        throw firebaseError("functions/failed-precondition", "Revision permit unavailable");
      const updatedAt = mock.Timestamp.fromDate(mock.state.clock);
      const draft = payload.draft as GalleryDraft;
      mock.state.documents.set(`galleries/${id}`, {
        ...draft,
        coverPath: `published/${permit.ownerId}/${id}/revisions/${revision}/cover.webp`,
        ownerId: permit.ownerId,
        publishedAt: current.publishedAt,
        expiresAt: current.expiresAt,
        schemaVersion: 3,
        visibility: current.visibility,
        retention: current.retention,
        accessVersion: current.accessVersion,
        exploreListed: current.exploreListed,
        creatorProfileListed: current.creatorProfileListed,
        guestPublication: current.guestPublication,
        discoverEligible: false,
        revision: Number(expectedRevision) + 1,
        updatedAt,
        lifecycleStatus: "active",
      });
      mock.state.revisionPermits.delete(`${id}:${revision}`);
      if (mock.state.revisionFinalizeResponseLosses > 0) {
        mock.state.revisionFinalizeResponseLosses -= 1;
        if (mock.state.approveRevisionBeforeRecovery) {
          const committed = mock.state.documents.get(`galleries/${id}`);
          if (committed) committed.discoverEligible = true;
          mock.state.approveRevisionBeforeRecovery = false;
        }
        throw firebaseError("functions/unavailable", "response lost after commit");
      }
      return { data: {
        publishedAt: (current.publishedAt as InstanceType<typeof mock.Timestamp>).toDate().toISOString(),
        expiresAt: (current.expiresAt as InstanceType<typeof mock.Timestamp>).toDate().toISOString(),
        updatedAt: updatedAt.toDate().toISOString(),
        revision: Number(expectedRevision) + 1,
        discoverEligible: false,
      } };
    }
    if (name === "abortAuraGalleryRevision") {
      const id = String(galleryId);
      const revision = String(revisionId);
      const permit = mock.state.revisionPermits.get(`${id}:${revision}`);
      const prefix = `published/${permit?.ownerId}/${id}/revisions/${revision}/`;
      for (const path of [...mock.state.objects.keys()]) {
        if (!path.startsWith(prefix)) continue;
        mock.state.deletedObjects.push(path);
        mock.state.objects.delete(path);
      }
      mock.state.revisionPermits.delete(`${id}:${revision}`);
      mock.state.abortedRevisions.push({ galleryId: id, revisionId: revision });
      return { data: { status: "clean" } };
    }
    if (name === "createAuraGalleryInvite") {
      const id = `invite-${String(galleryId)}-${String(email)}`;
      mock.state.documents.set(`galleryInvites/${id}`, {
        galleryId, galleryTitle: mock.state.documents.get(`galleries/${galleryId}`)?.title,
        ownerId: user?.uid, email, role, status: "pending",
        createdAt: mock.Timestamp.fromDate(mock.state.clock),
        expiresAt: mock.Timestamp.fromDate(new Date(mock.state.clock.getTime() + 7 * 86_400_000)),
      });
      return { data: { status: "pending" } };
    }
    if (name === "acceptAuraGalleryInvite") {
      const path = `galleryInvites/${inviteId}`;
      const invite = mock.state.documents.get(path)!;
      mock.state.documents.set(`galleries/${String(invite.galleryId)}/members/${String(invite.email)}`, {
        email: invite.email, role: invite.role, status: "active",
        addedAt: mock.Timestamp.fromDate(mock.state.clock),
      });
      mock.state.documents.set(path, { ...invite, status: "accepted" });
      return { data: { status: "accepted" } };
    }
    if (name === "revokeAuraGalleryAccess") {
      mock.state.documents.delete(`galleries/${String(galleryId)}/members/${String(email)}`);
      for (const [path, data] of mock.state.documents) {
        if (path.startsWith("galleryInvites/") && data.galleryId === galleryId && data.email === email)
          mock.state.documents.delete(path);
      }
      return { data: { status: "removed" } };
    }
    if (name === "manageAuraGalleryLifecycle") {
      const path = `galleries/${String(galleryId)}`;
      const current = mock.state.documents.get(path)!;
      mock.state.documents.set(path,
        action === "visibility"
          ? {
              ...current,
              visibility,
              discoverEligible: visibility === current.visibility && current.discoverEligible === true,
            }
          : action === "distribution"
            ? {
                ...current,
                exploreListed,
                creatorProfileListed,
              }
            : current,
      );
      return { data: { status: "ok" } };
    }
    return { data: { status: "ok" } };
  },
}));

vi.mock("./firebase", () => ({
  firebaseAuth: {
    authStateReady: async () => undefined,
    get currentUser() { return mock.state.currentUser; },
  },
  firebaseDb: {},
  firebaseFunctions: {},
  firebaseStorage: {},
  FIREBASE_PROJECT_ID: "release-gate-test",
}));

import { getDocs } from "firebase/firestore";
import { getBlob } from "firebase/storage";
import { FirebaseGalleryRepository } from "./firebaseGalleryRepository";
import { GalleryAccessDeniedError } from "./galleryRepository";

function makeUser(uid: string, email: string | null, provider = "password", verified = true): MockUser {
  return {
    uid,
    email,
    displayName: uid,
    isAnonymous: provider === "anonymous",
    emailVerified: verified,
    providerData: [{ providerId: provider }],
    getIdToken: async () => "test-token",
  };
}

const media = {
  png: "data:image/png;base64,iVBORw0KGgo=",
  jpg: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
  webp: "data:image/webp;base64,UklGRgAAAABXRUJQVlA4",
};

function draft(title = "WP1 release gate"): GalleryDraft {
  return {
    title,
    artist: "Release Gate",
    templateId: "white-cube",
    wall: "chalk",
    floor: "concrete",
    ceiling: "gallery",
    lighting: "daylight",
    decor: [],
    artworks: [
      { id: "png", title: "PNG", src: media.png, aspect: 1, wall: "north", x: -2, y: 1.5, scale: .8 },
      { id: "jpg", title: "JPG", src: media.jpg, aspect: 1, wall: "north", x: 0, y: 1.5, scale: .8 },
      { id: "webp", title: "WebP", src: media.webp, aspect: 1, wall: "north", x: 2, y: 1.5, scale: .8 },
    ],
  };
}

function target(record: Awaited<ReturnType<FirebaseGalleryRepository["publish"]>>, role: "owner" | "editor" = "owner"): GalleryEditTarget {
  return {
    id: record.id,
    ownerId: record.ownerId!,
    publishedAt: record.publishedAt,
    expiresAt: record.expiresAt,
    visibility: record.visibility,
    retention: record.retention,
    accessVersion: record.accessVersion,
    revision: record.revision,
    role,
  };
}

class MockImage {
  width = 1200;
  height = 800;
  src = "";
  async decode() { return undefined; }
}

class MockFileReader {
  result: string | ArrayBuffer | null = null;
  error: Error | null = null;
  private listeners = new Map<string, () => void>();
  addEventListener(type: string, listener: () => void) { this.listeners.set(type, listener); }
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((buffer) => {
      const binary = String.fromCharCode(...new Uint8Array(buffer));
      this.result = `data:${blob.type};base64,${btoa(binary)}`;
      this.listeners.get("load")?.();
    }, (error) => {
      this.error = error;
      this.listeners.get("error")?.();
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-08-23T10:00:00.000Z"));
  mock.state.documents.clear();
  mock.state.objects.clear();
  mock.state.currentUser = makeUser("wp1-owner", "owner@example.test");
  mock.state.uploadCount = 0;
  mock.state.failUploadAt = 0;
  mock.state.directUploadCount = 0;
  mock.state.assetUploadResponseLosses = 0;
  mock.state.assetUploadRequestIds = [];
  mock.state.failSetDoc = false;
  mock.state.failTransaction = false;
  mock.state.initialFinalizeResponseLosses = 0;
  mock.state.revisionFinalizeResponseLosses = 0;
  mock.state.approveInitialBeforeRecovery = false;
  mock.state.approveRevisionBeforeRecovery = false;
  mock.state.callableFailure = null;
  mock.state.denyMemberGroup = false;
  mock.state.deletedObjects = [];
  mock.state.abortedGalleryIds = [];
  mock.state.abortedRevisions = [];
  mock.state.publicationPermits.clear();
  mock.state.revisionPermits.clear();
  mock.state.clock = new Date("2026-08-23T10:00:01.000Z");
  vi.stubGlobal("Image", MockImage);
  vi.stubGlobal("FileReader", MockFileReader);
  vi.stubGlobal("location", { origin: "https://example.test" });
  vi.stubGlobal("document", {
    baseURI: "https://example.test/",
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: () => undefined }),
      toDataURL: () => media.webp,
    }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("publish → visit → edit → update release gate", () => {
  it("lists account Spaces and invitations beyond a single Firestore page", async () => {
    const repository = new FirebaseGalleryRepository();
    for (let i = 0; i < 31; i++) {
      mock.state.documents.set(`galleries/space-${i}`, {
        ...draft(), schemaVersion: 1, ownerId: "wp1-owner",
        publishedAt: mock.Timestamp.fromDate(mock.state.clock),
        expiresAt: mock.Timestamp.fromMillis(mock.state.clock.getTime() + 86_400_000),
      });
      mock.state.documents.set(`galleryInvites/invite-${i}`, {
        email: currentEmail(), galleryId: `space-${i}`, galleryTitle: "My project", status: "pending", role: "viewer",
        expiresAt: mock.Timestamp.fromMillis(mock.state.clock.getTime() + 86_400_000),
      });
    }
    expect(await repository.mine()).toHaveLength(31);
    expect(await repository.listInvites()).toHaveLength(31);
  });

  it("checks current member access when a group listing is denied, never taking the role from an invite", async () => {
    const repository = new FirebaseGalleryRepository();
    const room = await repository.publish(draft(), media.webp, { visibility: "private" });
    mock.state.currentUser = makeUser("wp1-collaborator", "collaborator@example.test");
    mock.state.denyMemberGroup = true;
    mock.state.documents.set("galleryInvites/invite", {
      galleryId: room.id, status: "accepted", role: "editor", email: currentEmail(),
    });
    expect(await repository.mine()).toEqual([]);
    mock.state.documents.set(`galleries/${room.id}/members/${currentEmail()}`, {
      email: currentEmail(), role: "viewer", status: "active",
    });
    expect(await repository.mine()).toMatchObject([{ id: room.id, effectiveRole: "viewer" }]);
  });

  it("publishes without signup, preserves guest origin on response replay, and ends only Explore after seven days", async () => {
    mock.state.currentUser = null;
    mock.state.initialFinalizeResponseLosses = 2;
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "public", creatorProfileListed: true });
    expect(published).toMatchObject({
      guestPublication: true,
      visibility: "public",
      creatorProfileListed: false,
      discoverEligible: false,
    });
    expect([...mock.state.documents.keys()].every((path) => path.startsWith("galleries/"))).toBe(true);
    mock.state.documents.set(`galleries/${published.id}`, {
      ...mock.state.documents.get(`galleries/${published.id}`),
      discoverEligible: true,
    });
    const deadline = new Date(published.publishedAt).getTime() + 7 * 86_400_000;
    vi.setSystemTime(deadline - 1);
    expect((await repository.discover()).map((record) => record.id)).toContain(published.id);
    vi.setSystemTime(deadline);
    mock.state.clock = new Date(deadline);
    mock.state.currentUser = null;
    expect((await repository.discover()).map((record) => record.id)).not.toContain(published.id);
    expect((await repository.find(published.id))?.artworks.every((artwork) => artwork.src.startsWith("blob:"))).toBe(true);
  });

  it("rejects guest restricted visibility and unverified accounts before uploads", async () => {
    const repository = new FirebaseGalleryRepository();
    mock.state.currentUser = makeUser("guest-a", null, "anonymous", false);
    await expect(repository.publish(draft(), media.webp, { visibility: "private" })).rejects.toThrow(/Guest Spaces must be public/);
    await expect(repository.publish(draft(), media.webp, { visibility: "unlisted" })).rejects.toThrow(/Guest Spaces must be public/);
    mock.state.currentUser = makeUser("unverified-a", "pending@example.test", "password", false);
    await expect(repository.publish(draft(), media.webp, { visibility: "public" })).rejects.toThrow(/verify/);
    expect(mock.state.uploadCount).toBe(0);
  });

  it("preserves guest origin and the original Explore clock when the same UID upgrades and updates", async () => {
    mock.state.currentUser = null;
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp);
    mock.state.currentUser = makeUser(published.ownerId!, "new-owner@example.test");
    mock.state.clock = new Date(new Date(published.publishedAt).getTime() + 8 * 86_400_000);
    vi.setSystemTime(mock.state.clock);
    mock.state.revisionFinalizeResponseLosses = 2;
    const updated = await repository.updatePublished(target(published), { ...draft(), title: "Updated Guest Study" }, media.webp);
    expect(updated).toMatchObject({ guestPublication: true, publishedAt: published.publishedAt, creatorProfileListed: false, revision: 2 });
    expect((await repository.findManifest(updated.id))?.guestPublication).toBe(true);
    expect((await repository.discover()).map((record) => record.id)).not.toContain(updated.id);
  });

  it("never downgrades a broken nonanonymous session to a guest", async () => {
    const user = makeUser("owner-broken", "owner@example.test");
    user.getIdToken = async () => { throw firebaseError("auth/user-token-expired"); };
    mock.state.currentUser = user;
    await expect(new FirebaseGalleryRepository().publish(draft(), media.webp)).rejects.toThrow();
    expect(mock.state.currentUser).toBe(user);
    expect(mock.state.uploadCount).toBe(0);
  });

  it("continues past a page of ended guest placements to find current Spaces", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp);
    const data = {
      ...mock.state.documents.get(`galleries/${published.id}`)!,
      discoverEligible: true,
    };
    mock.state.documents.clear();
    for (let index = 0; index < 35; index += 1) {
      mock.state.documents.set(`galleries/old-guest-${index}`, {
        ...data, guestPublication: true,
        publishedAt: mock.Timestamp.fromDate(new Date(mock.state.clock.getTime() - 8 * 86_400_000)),
      });
    }
    mock.state.documents.set(`galleries/${published.id}`, data);
    expect((await repository.discover()).map((record) => record.id)).toEqual([published.id]);
  });

  it("never issues the broad legacy Discover query that can match explicit private records", async () => {
    mock.state.currentUser = null;
    mock.state.documents.set("galleries/legacy-private", {
      schemaVersion: 2,
      visibility: "private",
      discoverEligible: true,
      lifecycleStatus: "active",
      expiresAt: mock.Timestamp.fromDate(new Date("2027-08-23T10:00:00.000Z")),
    });
    vi.mocked(getDocs).mockClear();

    expect(await new FirebaseGalleryRepository().discover()).toEqual([]);

    const queries = vi.mocked(getDocs).mock.calls.map(([input]) => input as unknown as MockQuery);
    expect(queries).toHaveLength(1);
    expect(queries[0].clauses).toContainEqual({
      kind: "where",
      field: "visibility",
      op: "==",
      value: "public",
    });
    expect(queries[0].clauses.some((clause) => clause.field === "schemaVersion")).toBe(false);
  });

  it("publishes and hydrates public JPG, PNG, and WebP media", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "public" });
    expect(published).toMatchObject({
      visibility: "public",
      exploreListed: true,
      creatorProfileListed: false,
      discoverEligible: false,
      revision: 1,
      accessVersion: 1,
    });
    expect(mock.state.objects.size).toBe(4);
    expect(mock.state.directUploadCount).toBe(0);

    mock.state.currentUser = null;
    const visited = await repository.find(published.id);
    expect(visited?.artworks.every((artwork) => artwork.src.startsWith("blob:"))).toBe(true);
    mock.state.documents.set(`galleries/${published.id}`, {
      ...mock.state.documents.get(`galleries/${published.id}`),
      discoverEligible: true,
    });
    expect((await repository.discover()).map((record) => record.id)).toContain(published.id);
  });

  it("retries a stalled artwork transfer and ignores the old request's late failure", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "public" });
    const manifest = await repository.findManifest(published.id);
    if (!manifest) throw new Error("Expected manifest");
    let rejectOld!: (error: Error) => void;
    vi.mocked(getBlob).mockImplementationOnce(() => new Promise<Blob>((_, reject) => { rejectOld = reject; }));
    const old = expect(repository.hydrateGalleryArtworks(manifest)).rejects.toThrow("old transfer");
    await Promise.resolve();
    const retried = await repository.hydrateGalleryArtworks(manifest, undefined, true);
    expect(retried.artworks.every(artwork => artwork.src.startsWith("blob:"))).toBe(true);
    const downloads = vi.mocked(getBlob).mock.calls.length;
    rejectOld(new Error("old transfer")); await old;
    await repository.hydrateGalleryArtworks(manifest);
    expect(vi.mocked(getBlob).mock.calls.length).toBe(downloads);
  });

  it("keeps homepage and public-profile placement independent and editable by the owner", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, {
      visibility: "public",
      exploreListed: false,
      creatorProfileListed: true,
    });
    expect(published).toMatchObject({
      exploreListed: false,
      creatorProfileListed: true,
      discoverEligible: false,
    });
    expect((await repository.discover()).map((record) => record.id)).not.toContain(published.id);

    await repository.updateDistribution(published.id, {
      exploreListed: true,
      creatorProfileListed: false,
    });
    const replaced = await repository.findManifest(published.id);
    expect(replaced).toMatchObject({
      exploreListed: true,
      creatorProfileListed: false,
      discoverEligible: false,
    });
    expect((await repository.discover()).map((record) => record.id)).not.toContain(published.id);

    mock.state.documents.set(`galleries/${published.id}`, {
      ...mock.state.documents.get(`galleries/${published.id}`),
      discoverEligible: true,
    });
    await repository.updateDistribution(published.id, {
      exploreListed: true,
      creatorProfileListed: true,
    });
    expect(await repository.findManifest(published.id)).toMatchObject({
      exploreListed: true,
      creatorProfileListed: true,
      discoverEligible: true,
    });
    expect((await repository.discover()).map((record) => record.id)).toContain(published.id);
  });

  it("requires a fresh review after every visibility transition", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "public" });
    mock.state.documents.set(`galleries/${published.id}`, {
      ...mock.state.documents.get(`galleries/${published.id}`),
      discoverEligible: true,
    });

    await repository.updateLifecycle(published.id, "visibility", "public");
    expect(await repository.findManifest(published.id)).toMatchObject({
      visibility: "public",
      discoverEligible: true,
    });

    await repository.updateLifecycle(published.id, "visibility", "unlisted");
    expect(await repository.findManifest(published.id)).toMatchObject({
      visibility: "unlisted",
      discoverEligible: false,
    });

    await repository.updateLifecycle(published.id, "visibility", "public");
    expect(await repository.findManifest(published.id)).toMatchObject({
      visibility: "public",
      discoverEligible: false,
    });
  });

  it("keeps unlisted rooms direct-link accessible but out of Discover", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "unlisted" });
    mock.state.currentUser = null;
    expect((await repository.find(published.id))?.id).toBe(published.id);
    expect((await repository.discover()).map((record) => record.id)).not.toContain(published.id);
  });

  it("rejects private content before authorization and permits an accepted viewer", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, {
      visibility: "private",
      exploreListed: false,
      creatorProfileListed: true,
    });
    mock.state.documents.set(`galleries/${published.id}`, {
      ...mock.state.documents.get(`galleries/${published.id}`),
      discoverEligible: false,
    });
    mock.state.currentUser = null;
    await expect(repository.find(published.id)).rejects.toBeInstanceOf(GalleryAccessDeniedError);

    mock.state.currentUser = makeUser("wp1-owner", "owner@example.test");
    await repository.setMember(published.id, "viewer@example.test", "viewer");
    mock.state.currentUser = makeUser("wp1-viewer", "viewer@example.test");
    const [invite] = await repository.listInvites();
    await repository.acceptInvite(invite.id);
    expect((await repository.find(published.id))?.id).toBe(published.id);
    await expect(repository.editableDraft(published.id)).rejects.toThrow("Editor access");
  });

  it("updates in place, increments revision, preserves identity/access, and resolves new media", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, {
      visibility: "private",
      exploreListed: false,
      creatorProfileListed: true,
    });
    mock.state.documents.set(`galleries/${published.id}`, {
      ...mock.state.documents.get(`galleries/${published.id}`),
      discoverEligible: false,
    });
    mock.state.documents.set(`galleries/${published.id}/members/editor@example.test`, {
      email: "editor@example.test", role: "editor", status: "active",
      addedAt: mock.Timestamp.fromDate(mock.state.clock),
    });
    const beforePaths = [...mock.state.objects.keys()];
    mock.state.currentUser = makeUser("wp1-editor", "editor@example.test");
    const editable = await repository.editableDraft(published.id);
    editable.draft.title = "Updated release gate";
    editable.draft.artworks[0].src = media.jpg;
    const updated = await repository.updatePublished(editable.target, editable.draft, media.png);

    expect(updated.id).toBe(published.id);
    expect(updated.revision).toBe(2);
    expect(updated.visibility).toBe("private");
    expect(updated.accessVersion).toBe(published.accessVersion);
    expect(updated.exploreListed).toBe(false);
    expect(updated.creatorProfileListed).toBe(true);
    expect(updated.discoverEligible).toBe(false);
    expect(updated.effectiveRole).toBe("editor");
    expect(beforePaths.every((path) => mock.state.objects.has(path))).toBe(true);
    const persisted = await repository.findManifest(updated.id);
    expect(persisted?.discoverEligible).toBe(false);
    expect(persisted?.artworks.every((artwork) => artwork.storagePath?.includes("/revisions/"))).toBe(true);
    expect((await repository.find(updated.id))?.artworks.every((artwork) => artwork.src.startsWith("blob:"))).toBe(true);
  });

  it("rejects a stale revision without overwriting live data or deleting local media", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "public" });
    const staleTarget = target(published);
    const updated = await repository.updatePublished(staleTarget, draft("Current live"), media.webp);
    const pathsAfterSuccess = new Set(mock.state.objects.keys());

    await expect(repository.updatePublished(staleTarget, draft("Stale local"), media.webp))
      .rejects.toThrow("changed in another session");
    const live = await repository.findManifest(published.id);
    expect(live).toMatchObject({ id: published.id, revision: 2, title: "Current live" });
    expect([...pathsAfterSuccess].every((path) => mock.state.objects.has(path))).toBe(true);
    expect(updated.id).toBe(published.id);
    expect(updated.discoverEligible).toBe(false);
  });

  it("supports invite, editor update, revoke, and denied access after revoke", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "private" });
    await repository.setMember(published.id, "editor@example.test", "editor");
    mock.state.currentUser = makeUser("wp1-editor", "editor@example.test");
    const [invite] = await repository.listInvites();
    await repository.acceptInvite(invite.id);
    const editable = await repository.editableDraft(published.id);
    const updated = await repository.updatePublished(editable.target, editable.draft, media.webp);
    expect(updated.effectiveRole).toBe("editor");

    mock.state.currentUser = makeUser("wp1-owner", "owner@example.test");
    await repository.removeMember(published.id, "editor@example.test");
    mock.state.currentUser = makeUser("wp1-editor", "editor@example.test");
    await expect(repository.find(published.id)).rejects.toBeInstanceOf(GalleryAccessDeniedError);
  });

  it("stops returning an invite when the controlled clock reaches its expiry", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "private" });
    await repository.setMember(published.id, "viewer@example.test", "viewer");
    mock.state.currentUser = makeUser("wp1-viewer", "viewer@example.test");

    const [invite] = await repository.listInvites();
    expect(invite).toBeDefined();
    vi.setSystemTime(new Date(Date.parse(invite.expiresAt) + 1));

    await expect(repository.listInvites()).resolves.toEqual([]);
  });

  it("cleans partial uploads, preserves the manifest, and succeeds on retry", async () => {
    const repository = new FirebaseGalleryRepository();
    mock.state.failUploadAt = 2;
    await expect(repository.publish(draft(), media.webp, { visibility: "public" }))
      .rejects.toMatchObject({ code: "unavailable" });
    expect([...mock.state.documents.keys()].some((path) => path.startsWith("galleries/"))).toBe(false);
    expect(mock.state.objects.size).toBe(0);
    expect(mock.state.abortedGalleryIds).toHaveLength(1);

    mock.state.failUploadAt = 0;
    mock.state.uploadCount = 0;
    const retried = await repository.publish(draft(), media.webp, { visibility: "public" });
    expect(await repository.find(retried.id)).not.toBeNull();
  });

  it("removes uploaded fixtures when the initial Firestore manifest write fails", async () => {
    const repository = new FirebaseGalleryRepository();
    mock.state.failSetDoc = true;
    await expect(repository.publish(draft(), media.webp, { visibility: "public" }))
      .rejects.toMatchObject({ code: "unavailable" });
    expect(mock.state.objects.size).toBe(0);
    expect([...mock.state.documents.keys()].some((path) => path.startsWith("galleries/"))).toBe(false);
    expect(mock.state.deletedObjects.length).toBe(4);
  });

  it("replays an initial finalizer when its committed response is lost", async () => {
    const repository = new FirebaseGalleryRepository();
    mock.state.initialFinalizeResponseLosses = 2;

    const published = await repository.publish(draft(), media.webp, { visibility: "public" });

    expect(published.revision).toBe(1);
    expect(mock.state.documents.get(`galleries/${published.id}`)?.revision).toBe(1);
    expect(mock.state.objects.size).toBe(4);
    expect(mock.state.abortedGalleryIds).toEqual([]);
  });

  it("preserves approval granted to a committed publication before replay recovery", async () => {
    const repository = new FirebaseGalleryRepository();
    mock.state.initialFinalizeResponseLosses = 1;
    mock.state.approveInitialBeforeRecovery = true;

    const published = await repository.publish(draft(), media.webp, { visibility: "public" });

    expect(published.discoverEligible).toBe(true);
    expect(mock.state.documents.get(`galleries/${published.id}`)?.discoverEligible).toBe(true);
  });

  it("replays an exact server-owned asset upload when its response is lost", async () => {
    const repository = new FirebaseGalleryRepository();
    mock.state.assetUploadResponseLosses = 1;

    const published = await repository.publish(draft(), media.webp, { visibility: "public" });

    expect(published.revision).toBe(1);
    expect(mock.state.objects.size).toBe(4);
    expect(mock.state.directUploadCount).toBe(0);
    expect(mock.state.assetUploadRequestIds[0]).toBe(mock.state.assetUploadRequestIds[1]);
    expect(new Set(mock.state.assetUploadRequestIds).size).toBe(4);
    expect(mock.state.abortedGalleryIds).toEqual([]);
  });

  it("keeps the previous live revision after transaction failure and allows retry", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "public" });
    const editTarget = target(published);
    const originalPaths = new Set(mock.state.objects.keys());
    mock.state.failTransaction = true;
    await expect(repository.updatePublished(editTarget, draft("Failed update"), media.webp))
      .rejects.toMatchObject({ code: "unavailable" });
    expect(await repository.findManifest(published.id)).toMatchObject({ revision: 1, title: published.title });
    expect([...originalPaths].every((path) => mock.state.objects.has(path))).toBe(true);
    expect(mock.state.objects.size).toBe(originalPaths.size);
    expect(mock.state.abortedRevisions).toHaveLength(1);

    mock.state.failTransaction = false;
    const retried = await repository.updatePublished(editTarget, draft("Retry update"), media.webp);
    expect(retried).toMatchObject({ id: published.id, revision: 2, title: "Retry update" });
  });

  it("replays a revision finalizer when its committed response is lost", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "public" });
    mock.state.revisionFinalizeResponseLosses = 2;

    const updated = await repository.updatePublished(
      target(published),
      draft("Recovered update"),
      media.webp,
    );

    expect(updated).toMatchObject({ id: published.id, revision: 2, title: "Recovered update" });
    expect(mock.state.documents.get(`galleries/${published.id}`)?.revision).toBe(2);
    expect(mock.state.abortedRevisions).toEqual([]);
  });

  it("preserves approval granted to a committed revision before replay recovery", async () => {
    const repository = new FirebaseGalleryRepository();
    const published = await repository.publish(draft(), media.webp, { visibility: "public" });
    mock.state.revisionFinalizeResponseLosses = 1;
    mock.state.approveRevisionBeforeRecovery = true;

    const updated = await repository.updatePublished(
      target(published),
      draft("Reviewed recovered update"),
      media.webp,
    );

    expect(updated.discoverEligible).toBe(true);
    expect(mock.state.documents.get(`galleries/${published.id}`)?.discoverEligible).toBe(true);
  });

  it("returns actionable App Check/callable errors without leaving published state", async () => {
    const repository = new FirebaseGalleryRepository();
    mock.state.callableFailure = firebaseError("functions/unauthenticated", "App Check token rejected");
    await expect(repository.publish(draft(), media.webp, { visibility: "public" }))
      .rejects.toMatchObject({ code: "app-check" });
    expect(mock.state.documents.size).toBe(0);
    expect(mock.state.objects.size).toBe(0);

    mock.state.callableFailure = null;
    expect((await repository.publish(draft(), media.webp, { visibility: "public" })).revision).toBe(1);
  });
});
