import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { isVerifiedAccount, type AccountSession } from "../../services/accountTypes";
import { roomPlans, type SavedRoom } from "../../services/roomPlans";
import { RoomPlanCard } from "./PrivateRoomPlans";
import account from "./AccountRooms.tsx?raw";
import hub from "../creator/CreatorHubPage.tsx?raw";

vi.mock("../../services/roomPlans", () => ({ roomPlans: vi.fn() }));

const room: SavedRoom = {
  id: "509e33c4-ac9b-4228-9d89-4d82a6af54c3", title: "Home <studio>", updatedAt: 1766000000000, revision: 3,
  plan: {
    version: 1, width: 4.5, depth: 3, height: 2.7,
    walls: ["#edece5", "#f7f6f1", "#eeeeee", "#d4d7c6"], floor: "#ac9073", ceiling: "#ffffff",
    openings: [{ wall: 3, x: 1.5, y: 1.4, width: 1, height: 1, kind: "window" }],
    art: [{ wall: 0, x: 2, y: 1.6, width: 1, height: .6, color: "#cc8461" }],
  },
};

describe("private Room Lab plans", () => {
  it("only mounts in verified owner views and remounts on account switches", () => {
    const user: AccountSession = { uid: "u", isAnonymous: false, emailVerified: true, providers: [] };
    expect(isVerifiedAccount(user)).toBe(true);
    for (const session of [null, { ...user, emailVerified: false }, { ...user, isAnonymous: true }])
      expect(isVerifiedAccount(session)).toBe(false);
    for (const source of [account, hub]) {
      expect(source).toMatch(/lazy\(\(\) => import\("[^"]*\/PrivateRoomPlans"\)\)/);
      expect(source).toMatch(/isVerifiedAccount\(session\) && \(\s*<Suspense[^>]*>\s*<PrivateRoomPlans key=\{(session.uid|sessionUid)\} uid=\{\1\}/);
    }
  });

  it("links only by plan ID and builds a compact preview from geometry and colours", () => {
    const card = renderToStaticMarkup(<RoomPlanCard room={room} disabled={false} onDelete={vi.fn()} />);
    expect(card).toContain(`href="/room-lab/#${room.id}"`);
    expect(card).toContain("Home &lt;studio&gt;");
    expect(card).toContain("4.5 × 3 × 2.7 m");
    for (const color of ["#ac9073", "#d4d7c6", "#edece5", "#cc8461", "#e6f4ff"])
      expect(card).toContain(`fill="${color}"`);
    expect(card).not.toMatch(/<img|<canvas|https?:|data:image|blob:|disabled/);
    expect(roomPlans).not.toHaveBeenCalled();
  });

  it("disables deletion during synchronization without hiding the saved-room link", () => {
    const card = renderToStaticMarkup(<RoomPlanCard room={room} disabled onDelete={vi.fn()} />);
    expect(card).toContain('aria-label="Delete Home &lt;studio&gt;"');
    expect(card).toContain('disabled=""');
    expect(card).toContain(`href="/room-lab/#${room.id}"`);
  });
});
