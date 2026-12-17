import * as THREE from "three";
import type { GalleryDraft } from "../types";

// All track heads share the same five geometries, even in a full Forum.
// Spot positions and beam directions remain individually editable.
export function createSpotFixtures(
  rig: THREE.Group, count: number, draft: GalleryDraft, color: string, cutaway: boolean,
) {
  const hardware = new THREE.MeshStandardMaterial({
    color: draft.lighting === "daylight" ? "#d9d8d2" : "#232321",
    metalness: .72, roughness: .29,
  });
  const lens = new THREE.MeshStandardMaterial({
    color: "#fff7df", emissive: color, emissiveIntensity: 3.2, roughness: .18,
  });
  function batch(geometry: THREE.BufferGeometry, material = hardware) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.userData.hideInCutaway = true;
    mesh.visible = !cutaway;
    rig.add(mesh);
    return mesh;
  }
  const mount = batch(new THREE.CylinderGeometry(.13, .13, .07, 24));
  const stem = batch(new THREE.CylinderGeometry(.026, .026, .15, 14));
  const joint = batch(new THREE.SphereGeometry(.075, 18, 12));
  const head = batch(new THREE.CylinderGeometry(.09, .14, .3, 24));
  const bulb = batch(new THREE.CylinderGeometry(.108, .108, .018, 24), lens);
  const matrix = new THREE.Matrix4();
  const down = new THREE.Vector3(0, -1, 0);
  const rotation = new THREE.Quaternion();

  return (index: number, spot: THREE.SpotLight, source: THREE.Vector3, target: THREE.Vector3) => {
    const direction = target.clone().sub(source).normalize();
    const { x, y, z } = source;
    mount.setMatrixAt(index, matrix.makeTranslation(x, y + .30, z));
    stem.setMatrixAt(index, matrix.makeTranslation(x, y + .19, z));
    joint.setMatrixAt(index, matrix.makeTranslation(x, y + .11, z));
    rotation.setFromUnitVectors(down, direction);
    head.setMatrixAt(index, matrix.makeRotationFromQuaternion(rotation).setPosition(source));
    spot.position.copy(source).addScaledVector(direction, .16);
    spot.target.position.copy(target);
    bulb.setMatrixAt(index, matrix.setPosition(spot.position));
    for (const mesh of [mount, stem, joint, head, bulb]) {
      mesh.instanceMatrix.needsUpdate = true;
      // Frustum bounds must follow edits, particularly moves between walls.
      mesh.boundingSphere = null;
    }
  };
}
