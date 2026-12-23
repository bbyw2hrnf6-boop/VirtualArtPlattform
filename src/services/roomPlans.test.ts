import { beforeEach, describe, expect, it, vi } from 'vitest';
import { roomOwner, roomPlans } from './roomPlans';

const { auth, call, callable } = vi.hoisted(() => {
  const call = vi.fn();
  const auth = {
    currentUser: { uid: 'a', email: 'example@test.invalid', emailVerified: true, isAnonymous: false },
    authStateReady: vi.fn().mockResolvedValue(undefined),
  };
  return { auth, call, callable: vi.fn(() => call) };
});
vi.mock('./firebase', () => ({ firebaseAuth: auth, firebaseFunctions: {} }));
vi.mock('./accountService', () => ({ currentAccountSession: async () => auth.currentUser }));
vi.mock('firebase/functions', () => ({ httpsCallable: callable }));

describe('Room Lab account access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(auth.currentUser, { uid: 'a', emailVerified: true, isAnonymous: false });
  });

  it('uses the verified owner and the named App Check callable', async () => {
    call.mockResolvedValueOnce({ data: { rooms: [] } });
    expect(await roomOwner()).toEqual({ uid: 'a', label: 'example@test.invalid' });
    expect(await roomPlans('a', { action: 'list' })).toEqual([]);
    expect(callable).toHaveBeenCalledWith({}, 'manageMyLieuvaRoomPlans', { timeout: 20000 });
    expect(call).toHaveBeenCalledWith({ action: 'list', ownerUid: 'a' });
  });

  it.each([{ isAnonymous: true }, { emailVerified: false }])('keeps guest or unverified access local', async state => {
    Object.assign(auth.currentUser, state);
    expect(await roomOwner()).toBeNull();
    await expect(roomPlans('a', { action: 'list' })).rejects.toMatchObject({code: 'functions/unauthenticated'});
    expect(call).not.toHaveBeenCalled();
  });

  it('checks identity before a mutation and after the network round trip', async () => {
    await expect(roomPlans('b', { action: 'delete', id: 'foreign', revision: 1 })).rejects.toThrow();
    expect(call).not.toHaveBeenCalled();
    call.mockImplementationOnce(async () => {
      auth.currentUser.uid = 'b';
      return { data: { rooms: [{ title: 'Private' }] } };
    });
    await expect(roomPlans('a', { action: 'list' })).rejects.toMatchObject({code: 'functions/unauthenticated'});
  });
});
