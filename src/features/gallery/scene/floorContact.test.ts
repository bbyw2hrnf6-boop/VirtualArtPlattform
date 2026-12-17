import * as THREE from 'three';
import { expect, it } from 'vitest';
import { DECOR_FOOTPRINTS } from '../editor/placementValidation';
import type { DecorId } from '../types';
import { addFloorContact } from './floorContact';

it.each(Object.keys(DECOR_FOOTPRINTS) as DecorId[])('grounds %s while leaving picking and navigation untouched', type => {
  const group = new THREE.Group();
  addFloorContact(group, type);
  expect(group.children.map(mesh => mesh.position.x)).toEqual(type === 'rope-barrier' ? [-.872, .872] : [0]);
  group.updateMatrixWorld();
  for (const mesh of group.children as THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[]) {
    expect(mesh.userData.noWalkCollision).toBe(true);
    expect(mesh.castShadow || mesh.material.depthWrite).toBe(false);
    expect(mesh.material.transparent && mesh.material.vertexColors).toBe(true);
    const {position, color} = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const point = new THREE.Vector3().fromBufferAttribute(position, i);
      expect(color.getW(i)).toBeCloseTo(point.length() < .5 ? .42 : 0, 5);
      expect(point.applyMatrix4(mesh.matrixWorld).y).toBeCloseTo(.004, 5);
    }
    const ray = new THREE.Raycaster(new THREE.Vector3(mesh.position.x, 2, 0), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(mesh)).toHaveLength(0);
  }
});
