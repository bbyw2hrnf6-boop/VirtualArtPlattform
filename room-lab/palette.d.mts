import type { GalleryDraft } from '../src/features/gallery/types';
import type { RoomPlan } from '../src/services/roomPlans';

type Finishes = Pick<GalleryDraft, 'wall' | 'floor'>;
export function studioFinishes(plan: Pick<RoomPlan, 'walls' | 'floor'>, overrides?: Partial<Finishes>): Finishes;
type Portable = Extract<RoomPlan, {version: 2}>;
export function portableFinishes(plan: Pick<RoomPlan, 'walls' | 'floor'>): {
  wall: Portable['wallFinish'];
  floor: Portable['floorFinish'];
};
