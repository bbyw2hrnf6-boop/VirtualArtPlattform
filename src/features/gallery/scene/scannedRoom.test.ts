import { describe, expect, it } from 'vitest';
import { Box3, DataTexture, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, Raycaster, Vector3 } from 'three';
import type { RoomPlan } from '../../../services/roomPlans';
import { EMPTY_DRAFT } from '../types';
import { mountScannedRoom, openWalkPosition, scannedColliders, scannedWall, scanTint } from './scannedRoom';
import { createPlanarCollisionSystem } from './runtimeQuality';

const plan: RoomPlan = {
  version: 2, width: 5.4, depth: 4.65, height: 2.92,
  walls: Array(4).fill('#91a583'), ceiling: '#f6f7f5', floor: '#d5b285',
  wallFinish: 'chalk', floorFinish: 'oak', stucco: true, art: [],
  openings: [{ wall: 1, x: 2.325, y: 1.46, width: 1.8, height: 1.4, kind: 'window' }],
  furnishings: [{ wall: 2, x: 2.7, width: 2.4, depth: .9, height: .85, color: '#738273', kind: 'sofa' }],
};

describe('Studio scan shell', () => {
  it('cuts the window from the actual raycasting surface and keeps the remaining wall editable', () => {
    const mesh = new Mesh(scannedWall(plan, 'east'), new MeshPhysicalMaterial());
    mesh.userData.wallId = 'east';
    const ray = new Raycaster(new Vector3(0, 0, 1), new Vector3(0, 0, -1));
    expect(ray.intersectObject(mesh)).toHaveLength(0);
    ray.ray.origin.x = 1.5;
    expect(ray.intersectObject(mesh)).toHaveLength(1);
    for (const role of ['wall','floor']) {
      mesh.material.userData.surfaceRole = role;
      scanTint({ ...EMPTY_DRAFT, wall: 'chalk', floor: 'oak', scan: plan }, mesh);
      expect(mesh.material.color.toArray()).toEqual([1, 1, 1]);
    }
  });
  it('grounds the measured furniture and removes its shadow when cleared', () => {
    function opacity(withSofa: boolean) {
      const root = new Group();
      mountScannedRoom(!withSofa && plan.version === 2 ? {...plan, furnishings: []} : plan, root, true);
      const floor = root.getObjectByName('scan-contact') as Mesh;
      expect(floor.userData.noWalkCollision).toBe(true);
      const map = (floor.material as MeshBasicMaterial).map as DataTexture;
      const data = map.image.data as Uint8Array;
      return data[(12 * 128 + 64) * 4 + 3];
    }
    expect(opacity(true)).toBeGreaterThan(opacity(false) + 80);
  });
  it('preserves the cutaway, moulding, furniture and collision bounds in Studio', () => {
    const root = new Group();
    const scan = mountScannedRoom(plan, root, true);
    const moulding = root.getObjectByName('scan-stucco')!;
    const sofa = root.getObjectByName('scan-furniture')!;
    expect(moulding.children).toHaveLength(1);
    const bounds = new Box3().setFromObject(sofa);
    expect(bounds.min.z).toBeGreaterThan(1.3);
    expect(bounds.max.z).toBeLessThan(2.33);
    scan.cutaway(true, 'gallery');
    scan.face('east', false);
    expect(root.getObjectByName('scan-east')?.visible).toBe(false);
    expect(moulding.visible).toBe(false);
    scan.cutaway(false, 'gallery');
    expect(root.getObjectByName('scan-east')?.visible).toBe(true);
    expect(moulding.visible).toBe(true);
    const limits = { minX: -2.25, maxX: 2.25, minZ: -1.875, maxZ: 1.875 };
    const collision = createPlanarCollisionSystem(scannedColliders(plan), .36, limits);
    const camera = openWalkPosition(new Vector3(0, 1.75, 1.75), limits, collision);
    expect(camera.z).toBeLessThan(1.065);
    expect(collision.findPath(camera, camera)).not.toBeNull();
  });
});
