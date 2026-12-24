import { httpsCallable } from 'firebase/functions';
import { firebaseAuth, firebaseFunctions } from './firebase';
import { currentAccountSession } from './accountService';

type Placement = { wall: number; x: number; y: number; width: number; height: number };
type Furnishing = Omit<Placement, 'y' | 'wall'> & {
  wall: 0 | 1 | 2 | 3;
  kind: 'sofa' | 'cabinet' | 'table' | 'bed';
  depth: number;
  color: string;
};
export type RoomPlan = {
  width: number;
  depth: number;
  height: number;
  walls: string[];
  floor: string;
  ceiling: string;
  art: (Placement & { color: string })[];
  openings: (Placement & { kind: 'window' | 'door' })[];
} & ({ version: 1 } | {
  version: 2;
  furnishings: Furnishing[];
  stucco: boolean;
  floorFinish: 'oak' | 'walnut' | 'parquet' | 'concrete' | 'marble' | 'terrazzo';
  wallFinish: 'chalk' | 'limestone' | 'warm' | 'travertine' | 'charcoal';
});
export type SavedRoom = { id: string; revision: number; title: string; updatedAt: number; plan: RoomPlan };
type Request = { action: 'list' }
  | ({ action: 'delete' } & Pick<SavedRoom, 'id' | 'revision'>)
  | ({ action: 'save' } & Omit<SavedRoom, 'updatedAt'>);

export async function roomOwner() {
  // Match the account page's persistence, including sign-in in another tab.
  const user = await currentAccountSession();
  if (!user || user.isAnonymous || !user.emailVerified) return null;
  return { uid: user.uid, label: user.email || user.displayName || 'Your account' };
}

export async function roomPlans(ownerUid: string, request: Request): Promise<SavedRoom[]> {
  function checkOwner() {
    const current = firebaseAuth.currentUser;
    if (!current || current.uid !== ownerUid || current.isAnonymous || !current.emailVerified)
      throw Object.assign(new Error('Account changed'), { code: 'functions/unauthenticated' });
  }
  await firebaseAuth.authStateReady();
  checkOwner();
  const manage = httpsCallable<Request & { ownerUid: string }, { rooms: SavedRoom[] }>(
    firebaseFunctions, 'manageMyLieuvaRoomPlans', { timeout: 20000 },
  );
  const { data } = await manage({ ...request, ownerUid });
  checkOwner();
  // Keep the rest of My Spaces usable if a response cannot populate the cards.
  if (!Array.isArray(data?.rooms) || !data.rooms.every(room =>
    typeof room?.id === 'string' && typeof room.title === 'string' &&
    Number.isInteger(room.revision) && Number.isFinite(room.updatedAt) &&
    Array.isArray(room.plan?.walls) && Array.isArray(room.plan.openings) && Array.isArray(room.plan.art) &&
    (room.plan.version === 1 || (room.plan.version === 2 && Array.isArray(room.plan.furnishings) &&
      room.plan.furnishings.every(item => Number.isInteger(item?.wall)) && typeof room.plan.stucco === 'boolean' &&
      typeof room.plan.floorFinish === 'string' && typeof room.plan.wallFinish === 'string')) &&
    [room.plan.width, room.plan.depth, room.plan.height].every(Number.isFinite) &&
    [...room.plan.openings, ...room.plan.art].every(item => Number.isInteger(item?.wall))
  )) throw new Error('Invalid Room Lab response');
  return data.rooms;
}
