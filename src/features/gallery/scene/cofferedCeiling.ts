import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** Recessed bays in two batches. Short ribs stop at the faces of the long
 * rails so their bronze undersides never overlap when viewed from below. */
export function addCoffers(group: THREE.Group, material: THREE.Material, w: number, d: number, h: number) {
  const width = w * .84, depth = d * .86;
  const columns = Math.round(width / 3.4), rows = Math.round(depth / 3.4);
  const x = width / columns, z = depth / rows;
  const rails = new THREE.InstancedMesh(new RoundedBoxGeometry(.104, .16, depth + .08, 2, .012), material, columns + 1);
  const ribs = new THREE.InstancedMesh(new RoundedBoxGeometry(x - .104, .115, .08, 2, .01), material, columns * (rows + 1));
  const transform = new THREE.Matrix4();
  for (let i = 0; i <= columns; i++) {
    const left = i * x - width / 2;
    rails.setMatrixAt(i, transform.makeTranslation(left, h - .092, 0));
    if (i < columns) for (let j = 0; j <= rows; j++) {
      ribs.setMatrixAt(i * (rows + 1) + j, transform.makeTranslation(left + x / 2, h - .072, j * z - depth / 2));
    }
  }
  group.add(rails, ribs);
}
