import type { RoomPlan } from '../../services/roomPlans';
import type { WallId } from './types';

export const SCAN_WALLS = ['north', 'east', 'south', 'west'] as const satisfies readonly WallId[];

// Room Lab measures clockwise from the left edge of each wall. Studio
// measures along world +X or +Z, relative to the centre of that wall.
function along(plan: RoomPlan, item: { wall: number; x: number }) {
  return (item.wall < 2 ? 1 : -1) * (item.x - (item.wall % 2 ? plan.depth : plan.width) / 2);
}

export function scanFootprints(plan: RoomPlan) {
  const furniture = plan.version === 2 ? plan.furnishings : [];
  const doors = plan.openings.filter(o => o.kind === 'door').map(o => ({ ...o, depth: .4 }));
  return [...furniture, ...doors].map(item => {
    const { wall, width, depth } = item;
    const axis = along(plan, item);
    const inset = (wall < 2 ? -1 : 1) * ((wall % 2 ? plan.width : plan.depth) - depth) / 2;
    return {
      center: wall % 2 ? { x: -inset, z: axis } : { x: axis, z: inset },
      halfWidth: (wall % 2 ? depth : width) / 2,
      halfDepth: (wall % 2 ? width : depth) / 2,
      rotation: 0,
      height: item.height,
      label: 'the scanned ' + item.kind,
      kind: item.kind,
    };
  });
}

export function scanExclusions(plan: RoomPlan) {
  const excluded = [...plan.openings, ...plan.art].map(item => ({
    wall: SCAN_WALLS[item.wall],
    centerX: along(plan, item), width: item.width,
    bottom: item.y - item.height / 2, top: item.y + item.height / 2,
    label: 'kind' in item ? 'the scanned ' + item.kind : 'the colour study',
  }));
  // A corner sofa may touch an adjacent wall as well as its own.
  for (const { center, halfWidth, halfDepth, height, label, kind } of scanFootprints(plan)) {
    if (kind === 'door') continue;
    const gap = [plan.depth / 2 + center.z - halfDepth, plan.width / 2 - center.x - halfWidth,
      plan.depth / 2 - center.z - halfDepth, plan.width / 2 + center.x - halfWidth];
    SCAN_WALLS.forEach((wall, index) => {
      if (gap[index] <= .1 + 1e-6) excluded.push({ wall, centerX: index % 2 ? center.z : center.x,
        width: 2 * (index % 2 ? halfDepth : halfWidth), bottom: 0, top: height, label });
    });
  }
  return excluded;
}
