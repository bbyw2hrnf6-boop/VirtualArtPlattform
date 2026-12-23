import { httpsCallable } from 'firebase/functions';
import { firebaseAuth, firebaseFunctions } from './firebase';
import { currentAccountSession } from './accountService';

type Placement = { wall: number; x: number; y: number; width: number; height: number };
export type RoomPlan = {
  version: 1;
  width: number;
  depth: number;
  height: number;
  walls: string[];
  floor: string;
  ceiling: string;
  art: (Placement & { color: string })[];
  openings: (Placement & { kind: 'window' | 'door' })[];
};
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
    [room.plan.width, room.plan.depth, room.plan.height].every(Number.isFinite) &&
    [...room.plan.openings, ...room.plan.art].every(item => Number.isInteger(item?.wall))
  )) throw new Error('Invalid Room Lab response');
  return data.rooms;
}
