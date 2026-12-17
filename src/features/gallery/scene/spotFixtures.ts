import * as THREE from "three";
import type { GalleryDraft } from "../types";

// A directional light's position only sets its direction. Back the shadow
// camera away along that same axis, then fit the transformed room, including
// the authored skylights. A square centred on the target cut off the entrance
// of the Forum and wasted most of its vertical shadow-map resolution.
export function fitRoomKey(main: THREE.DirectionalLight, draft: GalleryDraft,
  w: number, d: number, h: number, authored: boolean, shadowMapSize: number) {
  main.position.set(-w * 0.28, Math.max(1.8, h - 0.32), d * 0.22);
  main.target.position.set(w * 0.05, 0.35, -d * 0.08);
  if (authored && draft.templateId !== "nocturne") {
    main.position.set(draft.templateId === "pavilion" ? 6 : 4.8,
      draft.templateId === "pavilion" ? 8.6 : 6.6, d * 0.3);
    main.target.position.set(-w * 0.15, 0, -d * 0.2);
  }
  // Nocturne's timber ceiling is excluded from shadow casting. Let the
  // directional key ground the plinth, artwork frames and custom objects too.
  main.castShadow = true;
  main.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  main.shadow.bias = -0.00018;
  // Keep the shadow attached to feet, plinths and frames. The previous large
  // normal bias hid acne but visibly floated contact shadows on pale floors.
  main.shadow.normalBias = 0.018;
  main.shadow.radius = shadowMapSize >= 1024 ? 3 : 1.5;
  const bounds = new THREE.Box3(
    new THREE.Vector3(-w / 2, 0, -d / 2),
    new THREE.Vector3(w / 2, Math.max(h, main.position.y), d / 2),
  );
  main.position.sub(main.target.position).setLength(Math.hypot(w, d)).add(main.target.position);
  const camera = main.shadow.camera;
  camera.position.copy(main.position);
  camera.lookAt(main.target.position);
  camera.updateMatrixWorld();
  const { min, max } = bounds.applyMatrix4(camera.matrixWorldInverse).expandByScalar(.5);
  camera.left = min.x;
  camera.right = max.x;
  camera.bottom = min.y;
  camera.top = max.y;
  camera.near = -max.z;
  camera.far = -min.z;
  camera.updateProjectionMatrix();
}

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
