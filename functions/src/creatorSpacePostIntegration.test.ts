import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLieuvaCreatorPost, getLieuvaCreatorPostComments, getMyLieuvaCreatorHome } from "./index.js";
import { creatorDeliveryForHandle } from "./publicDelivery.js";

// Exercise the actual callable handlers against isolated document snapshots.
// Nothing in this test connects to an Admin SDK client or a live project.
const memory = vi.hoisted(() => {
  const documents = new Map<string, Record<string, unknown>>();
  const reads: string[] = [];
  class Reference {
    constructor(readonly path: string) {}
    get id() { return this.path.split("/").at(-1)!; }
    collection(name: string) { return new Collection(this.path + "/" + name); }
    async get() {
      const data = documents.get(this.path);
      return { id: this.id, exists: Boolean(data), data: () => data };
    }
  }
  class Collection {
    private count = Infinity;
    private predicates: Array<[string, unknown]> = [];
    constructor(readonly path: string) {}
    doc(id = "fresh") { return new Reference(this.path + "/" + id); }
    where(key: string, op: string, value: unknown) {
      if (op !== "==") throw Error("Unhandled test operator");
      this.predicates.push([key, value]);
      return this;
    }
    limit(count: number) { this.count = count; return this; }
    select() { return this; }
    orderBy() { return this; } // Fixtures are inserted newest first.
    async get() {
      const docs = [...documents].filter(([key, data]) =>
        key.slice(0, key.lastIndexOf("/")) === this.path && this.predicates.every(([k, v]) => data[k] === v));
      return { docs: await Promise.all(docs.slice(0, this.count).map(([path]) => new Reference(path).get())) };
    }
  }
  const database = {
    collection: (name: string) => new Collection(name),
    getAll: (...refs: Reference[]) => Promise.all(refs.map((ref) => ref.get())),
    runTransaction: (execute: (transaction: unknown) => Promise<unknown>) => execute({
      get(ref: Reference) { reads.push(ref.path); return ref.get(); },
      create(ref: Reference, data: Record<string, unknown>) {
        if (documents.has(ref.path)) throw Error("Duplicate write");
        documents.set(ref.path, { ...data, createdAt: new Date() });
      },
      set(ref: Reference, data: Record<string, unknown>) {
        documents.set(ref.path, { ...documents.get(ref.path), ...data, lastPostAt: new Date() });
      },
    }),
  };
  return { documents, database, reads };
});

vi.mock("firebase-admin/firestore", async (importOriginal) => ({
  ...await importOriginal<typeof import("firebase-admin/firestore")>(),
  getFirestore: () => memory.database,
}));

const space = { id: "gallery-01", revision: 3, artworkId: "blue" };
const input = { body: "Which height works?", space };
const room = {
  ownerId: "mara-id", title: "Light", artist: "Mara", revision: 3, lifecycleStatus: "active",
  publishedAt: new Date(500), expiresAt: new Date("2100-01-01"), visibility: "public",
  creatorProfileListed: true, discoverEligible: false,
  artworks: [{ id: "blue", title: "Blue", storagePath: "server-only" }],
};
const request = (uid: string, data: Record<string, unknown>) =>
  ({ auth: { uid, token: { firebase: { sign_in_provider: "password" } } }, data }) as Parameters<typeof createLieuvaCreatorPost.run>[0];
const create = () => createLieuvaCreatorPost.run(request("mara-id", input));
const load = (data = {}) => getMyLieuvaCreatorHome.run(request("sam-id", data));
const docs = memory.documents;

beforeEach(() => {
  memory.reads.length = 0;
  docs.clear();
  for (const handle of ["mara", "sam"]) {
    docs.set("creatorAccountOwners/" + handle + "-id", { creatorId: handle });
    docs.set("creatorHandles/" + handle, { creatorId: handle });
    docs.set("creatorAccounts/" + handle, { ownerId: handle + "-id" });
    docs.set("creatorProfiles/" + handle, { profilePublic: true, handle, displayName: handle, links: [], bio: "" });
  }
  docs.set("galleries/gallery-01", { ...room });
  docs.set("creatorFollows/sam_mara", { followerCreatorId: "sam", followedCreatorId: "mara" });
});

describe("Hub Space callable integration", () => {
  it("checks current access in the cooldown transaction and stores IDs only", async () => {
    const result = await create();
    expect(result.post.space).toMatchObject({ title: "Light", artworkTitle: "Blue", revision: 3 });
    expect(memory.reads).toEqual(expect.arrayContaining(["creatorAccounts/mara", "creatorProfiles/mara", "galleries/gallery-01"]));
    expect(docs.get("creatorAccounts/mara/posts/fresh")?.space).toEqual(space);
    await expect(create()).rejects.toMatchObject({ code: "resource-exhausted" });
  });

  it("rejects foreign, private, stale and hidden selections without publishing any text", async () => {
    for (const patch of [{ ownerId: "sam-id" }, { visibility: "private" }, { revision: 4 }, { artworks: [] }]) {
      docs.set("galleries/gallery-01", { ...room, ...patch });
      await expect(create()).rejects.toMatchObject({ code: "failed-precondition" });
    }
    expect(docs.has("creatorAccounts/mara/posts/fresh")).toBe(false);
  });

  it("distinguishes direct follower shares from a reviewed profile card and honors revocation", async () => {
    await create();
    expect((await load()).posts).toHaveLength(1);
    expect(await creatorDeliveryForHandle("mara")).toMatchObject({ posts: [], spaces: [] });
    docs.set("galleries/gallery-01", { ...room, discoverEligible: true });
    expect(await creatorDeliveryForHandle("mara")).toMatchObject({ posts: [{ space: { artworkTitle: "Blue" } }] });
    docs.set("galleries/gallery-01", { ...room, visibility: "unlisted" });
    expect((await load()).posts).toEqual([]);
    expect(await creatorDeliveryForHandle("mara")).toMatchObject({ posts: [], spaces: [] });
  });

  it("does not grant access to follower-only discussions on the strength of a post ID", async () => {
    await create();
    const readComments = (uid = "sam-id") =>
      getLieuvaCreatorPostComments.run(request(uid, { handle: "mara", postId: "fresh" }));
    await expect(readComments()).resolves.toMatchObject({ comments: [] });
    docs.delete("creatorFollows/sam_mara");
    await expect(readComments()).rejects.toMatchObject({ code: "not-found" });
    await expect(readComments("mara-id")).resolves.toMatchObject({ comments: [] });
    docs.set("galleries/gallery-01", { ...room, discoverEligible: true });
    await expect(readComments()).resolves.toMatchObject({ comments: [] });
    docs.set("galleries/gallery-01", { ...room, discoverEligible: true, visibility: "unlisted" });
    await expect(readComments()).rejects.toMatchObject({ code: "not-found" });
  });

  it("recovers a discussion outside the visible set, then filters blocks in both directions", async () => {
    for (let i = 0; i < 13; i++) docs.set("creatorAccounts/mara/posts/new-" + i, { body: "A", createdAt: new Date() });
    await create();
    docs.set("creatorNotifications/sam/items/reply", {
      kind: "comment", actorCreatorId: "mara", postCreatorId: "mara", postId: "fresh", createdAt: new Date(),
      actorHandle: "old-name", actorDisplayName: "old name", bodyPreview: "cached message",
    });
    expect((await load()).posts).toHaveLength(12);
    const target = await load({ postId: "fresh" });
    expect(target.posts).toHaveLength(13);
    expect(target.notifications[0]).toMatchObject({ postHandle: "mara", actorHandle: "mara" });
    expect(target.notifications[0]).not.toHaveProperty("bodyPreview");
    for (const key of ["sam_mara", "mara_sam"]) {
      docs.set("creatorBlocks/" + key, {});
      expect(await load({ postId: "fresh", postHandle: "mara" })).toMatchObject({ posts: [], notifications: [], following: [] });
      docs.delete("creatorBlocks/" + key);
    }
    docs.delete("creatorFollows/sam_mara");
    expect((await load({ postId: "fresh", postHandle: "mara" })).posts).toEqual([]);
  });
});
