import * as THREE from 'three';
import { expect, it } from 'vitest';
import { TEMPLATES } from '../templates';
import { addCoffers } from './cofferedCeiling';

it.each(TEMPLATES)('keeps all $name coffer joints flush inside the shell in two batches', ({ dimensions: [w, d], height }) => {
  const group = new THREE.Group();
  addCoffers(group, new THREE.MeshStandardMaterial(), w, d, height);
  expect(group.children).toHaveLength(2);
  const [rails, ribs] = group.children as THREE.InstancedMesh[];
  const bounds = (mesh: THREE.InstancedMesh, index: number) => {
    mesh.geometry.computeBoundingBox();
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(index, matrix);
    return mesh.geometry.boundingBox!.clone().applyMatrix4(matrix);
  };
  const perBay = ribs.count / (rails.count - 1);
  expect(perBay).toBeGreaterThan(2);
  for (let i = 0; i < ribs.count; i++) {
    const column = Math.floor(i / perBay);
    const rib = bounds(ribs, i);
    expect(rib.min.x).toBeCloseTo(bounds(rails, column).max.x, 5);
    expect(rib.max.x).toBeCloseTo(bounds(rails, column + 1).min.x, 5);
  }
  expect(new THREE.Box3(new THREE.Vector3(-w/2, height - .2, -d/2),
    new THREE.Vector3(w/2, height, d/2)).containsBox(new THREE.Box3().setFromObject(group))).toBe(true);
});
