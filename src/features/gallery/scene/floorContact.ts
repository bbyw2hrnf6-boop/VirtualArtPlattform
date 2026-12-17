import * as THREE from 'three';
import { DECOR_FOOTPRINTS } from '../editor/placementValidation';
import type { DecorId } from '../types';

// Movable objects aren't in the shell's baked occlusion. Feather their bases
// under diffuse lighting without another texture or a shadow-map pass.
export function addFloorContact(group: THREE.Group, type: DecorId) {
  const [width, depth] = DECOR_FOOTPRINTS[type];
  const geometry = new THREE.RingGeometry(0, 1, 24);
  const count = geometry.attributes.position.count;
  const rgba = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
  for (let i = 0; i < count / 2; i++) rgba.setW(i, .42);
  geometry.setAttribute('color', rgba);
  const barrier = type === 'rope-barrier';
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  for (const x of barrier ? [-.872, .872] : [0]) {
    const shade = new THREE.Mesh(geometry, material);
    shade.rotation.x = -Math.PI / 2;
    shade.position.set(x, .004, 0);
    shade.scale.set((barrier || type === 'arc-lamp' ? depth : width) * .68, depth * .68, 1);
    shade.userData.noWalkCollision = true;
    shade.raycast = () => {};
    group.add(shade);
  }
}
