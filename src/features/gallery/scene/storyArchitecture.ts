import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Mesh, Plane, Vector3, type Object3D, type WebGLRenderer } from 'three';

/** Reveal existing geometry without stretching its authored UVs or rebuilding it. */
export function createStoryArchitecture(scene: Object3D, renderer: WebGLRenderer, floor: Mesh, walls: Object3D[], width: number, depth: number, height: number) {
  renderer.localClippingEnabled = true;
  const exposure = renderer.toneMappingExposure;
  // Start with a solid scale model, even if the visitor never scrolls.
  const wallPlane = new Plane(new Vector3(0, -1, 0), height * .58);
  const points: number[] = [];
  const corners = [[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [-width / 2, depth / 2]];
  const x = width / 2, z = depth / 2;
  for (const [cx, cz] of corners) {
    // Extension lines and the two open front edges of the cutaway.
    points.push(cx, 0, cz, cx * 1.12, 0, cz, cx, 0, cz, cx, 0, cz * 1.14);
    if (cz > 0) points.push(cx, 0, cz, cx, height, cz);
  }
  for (const side of [-1, 1]) {
    const edge = side * (x + .63);
    points.push(edge, 0, -z, edge, 0, z, side * x, height, -z, side * x, height, z);
    for (let i = -z; i <= z; i++) {
      const tick = i % 2 ? .045 : .095;
      points.push(edge - tick, 0, i, edge + tick, 0, i);
    }
  }
  points.push(-x, height, -z, x, height, -z, -x, 0, -z - .6, x, 0, -z - .6);
  const ink = new LineBasicMaterial({ color: '#ddcba4', transparent: true });
  const outline = new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3)), ink);
  outline.userData.noWalkCollision = true; scene.add(outline);
  const bind = () => {
    for (const root of walls) root.traverse(object => {
      if (!(object instanceof Mesh)) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material.clippingPlanes || object === floor || material.userData.surfaceRole === 'floor') continue;
        material.clippingPlanes = [wallPlane];
        material.clipShadows = true; material.needsUpdate = true;
      }
    });
  };
  return { bind, update(floorReveal: number, wallsReveal: number, light: number) {
    wallPlane.constant = height * (.58 + .12 * floorReveal + .3 * wallsReveal) + .8 * wallsReveal;
    outline.visible = wallsReveal < 1; ink.opacity = .78 * (1 - wallsReveal);
    // Exposure brings the daylight in gently without changing the comparison shots.
    renderer.toneMappingExposure = exposure * (.66 + .14 * floorReveal + .2 * light);
  } };
}
