import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { manageMyLieuvaRoomPlans } from "./index.js";

// Exercise the real callable without credentials, network or live documents.
const memory = vi.hoisted(() => {
  const docs = new Map<string, unknown>();
  const writes: string[] = [];
  class Reference {
    constructor(readonly path: string) {}
    collection(name: string) { return new Reference(this.path + "/" + name); }
    doc(name: string) { return new Reference(this.path + "/" + name); }
  }
  const database = {
    collection: (name: string) => new Reference(name),
    runTransaction: (execute: (transaction: unknown) => Promise<unknown>) => execute({
      get: async ({ path }: Reference) => ({ exists: docs.has(path), data: () => docs.get(path) }),
      set({ path }: Reference, data: unknown) { writes.push(path); docs.set(path, data); },
      delete({ path }: Reference) { writes.push(path); docs.delete(path); },
    }),
  };
  return { docs, writes, database };
});

vi.mock("firebase-admin/firestore", async (importOriginal) => ({
  ...await importOriginal<typeof import("firebase-admin/firestore")>(),
  getFirestore: () => memory.database,
}));

const opening = { wall: 1, x: 2, y: 1, width: 1, height: 2, kind: "door" };
const art = { wall: 0, x: 0.25, y: 1, width: 0.5, height: 0.75, color: "#cc99cc" };
const plan = {
  version: 1, width: 5, depth: 3, height: 2.8,
  walls: ["#ffeedd", "#dddddd", "#0ab1CD", "#fff333"], ceiling: "#eeeeee", floor: "#ddccaa",
  openings: [opening], art: [art],
};
const save = { action: "save", id: randomUUID(), revision: 0, title: " Loft ", plan };
const list = { action: "list" };
const remove = { action: "delete", id: save.id, revision: 1 };
const ownerUid = "sam";
const roomPath = "profiles/sam/private/roomPlans";
function run(input: object, uid = ownerUid, verified = true, provider = "password") {
  const token = { firebase: { sign_in_provider: provider }, email: "sam@example.test", email_verified: verified };
  return manageMyLieuvaRoomPlans.run({
    auth: { uid, token }, data: { ownerUid: uid, ...input },
  } as Parameters<typeof manageMyLieuvaRoomPlans.run>[0]);
}

beforeEach(() => {
  memory.docs.clear();
  memory.writes.length = 0;
});

describe("private Room Lab profile rooms", () => {
  it("saves a named plan in a private child document and lists without writing", async () => {
    const profile = { nickname: "sam" };
    memory.docs.set("profiles/sam", profile);
    const result = await run(save);
    expect(result.rooms).toEqual([{ id: save.id, title: "Loft", revision: 1, updatedAt: expect.any(Number), plan }]);
    expect(memory.docs.get(roomPath)).toEqual(result);
    expect(memory.docs.get("profiles/sam")).toEqual(profile);
    expect(await run(list)).toEqual(result);
    expect(await run(list, "mara")).toEqual({ rooms: [] });
    expect(memory.writes).toEqual([roomPath]);
  });

  it("requires a verified account and a matching owner even when switching accounts", async () => {
    await expect(run(list, ownerUid, true, "anonymous")).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(run(save, ownerUid, false)).rejects.toMatchObject({ code: "failed-precondition" });
    for (const action of [save, list, remove]) {
      await expect(run({ ...action, ownerUid }, "mara")).rejects.toMatchObject({ code: "permission-denied" });
      await expect(run({ ...action, ownerUid: undefined })).rejects.toMatchObject({ code: "invalid-argument" });
    }
    expect(memory.writes).toHaveLength(0);
  });

  it("fences writes for deletion and refuses to replace malformed stored rooms", async () => {
    memory.docs.set("accountDeletionJobs/sam", {});
    await expect(run(save)).rejects.toMatchObject({ code: "failed-precondition" });
    memory.docs.clear();
    memory.docs.set(roomPath, { rooms: [{}] });
    await expect(run(save)).rejects.toMatchObject({ code: "data-loss" });
    expect(memory.writes).toHaveLength(0);
  });

  it("requires matching revisions to create, edit and delete, removing the last document", async () => {
    await expect(run({ ...save, revision: 1 })).rejects.toMatchObject({ code: "aborted" });
    await run(save);
    await expect(run(save)).rejects.toMatchObject({ code: "aborted" });
    const edited = await run({ ...save, revision: 1, title: "Atelier" });
    expect(edited.rooms).toMatchObject([{ title: "Atelier", revision: 2 }]);
    await expect(run(remove)).rejects.toMatchObject({ code: "aborted" });
    await expect(run({ ...save, revision: 1 })).rejects.toMatchObject({ code: "aborted" });
    expect(await run(list)).toEqual(edited);
    expect(await run({ ...remove, revision: 2 })).toEqual({ rooms: [] });
    expect(memory.docs.has(roomPath)).toBe(false);
    await expect(run({ ...save, revision: 2 })).rejects.toMatchObject({ code: "aborted" });
  });

  it("limits the collection while still permitting edits at capacity", async () => {
    await run(save);
    for (let i = 1; i < 30; i++) await run({ ...save, id: randomUUID() });
    await expect(run({ ...save, id: randomUUID() })).rejects.toMatchObject({ code: "resource-exhausted" });
    const edited = await run({ ...save, revision: 1, title: "🎨".repeat(70) });
    expect(edited.rooms).toHaveLength(30);
    expect(edited.rooms[0]).toMatchObject({ id: save.id, revision: 2 });
  });

  it("rejects photos, prompts, invalid metadata and invalid geometry before writing", async () => {
    const changes = [
      { title: "   " }, { title: "a".repeat(71) }, { title: "A\nB" }, { id: "../bad" },
      { revision: 0.5 }, { revision: -1 }, { action: "delete" }, { prompt: "room" },
      ...[
        { version: 2 }, { photo: "data:image/png;base64,abc" }, { width: Infinity }, { height: 1 },
        { walls: ["#123abc"] }, { ceiling: "url(image)" }, { art: new Array(17).fill(art) },
        { art: [{ ...art, data: "photo" }] }, { art: [{ ...art, color: "#ffa" }] },
        { art: [{ ...art, x: 0.24 }] }, { art: [{ ...art, wall: 1, x: 2 }] },
        { openings: [{ ...opening, kind: "other" }] }, { openings: [{ ...opening, x: 3 }] },
        { openings: [{ ...opening, wall: 1.2 }] }, { openings: [{ ...opening, height: 0 }] },
      ].map((patch) => ({ plan: { ...plan, ...patch } })),
    ];
    for (const change of changes)
      await expect(run({ ...save, ...change })).rejects.toMatchObject({ code: "invalid-argument" });
    expect(memory.writes).toHaveLength(0);
  });
});
