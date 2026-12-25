import * as THREE from 'three';
import { furnish, stucco, wallFace, windowSky } from '../../../../room-lab/furnish.mjs';
import type { RoomPlan } from '../../../services/roomPlans';
import { SCAN_WALLS, scanFootprints } from '../scanGeometry';
import type { GalleryDraft, WallId } from '../types';
import { wallColors } from './roomFinishes';
import type { PlanarCollisionSystem, SceneBounds } from './runtimeQuality';

/** Keep the wall's local hanging coordinates unchanged while cutting real openings. */
export function scannedWall(plan: RoomPlan, id: WallId) {
  const index = SCAN_WALLS.findIndex(wall => wall === id);
  const length = index % 2 ? plan.depth : plan.width;
  const openings = plan.openings.filter(o => o.wall === index);
  return wallFace(length, plan.height, openings).translate(-length / 2, -plan.height / 2, 0);
}

/** Walls and floor use the Studio palette unchanged. Colour swatches are
 * not texture means: dividing by a dark oak swatch clipped the natural grain. */
export function scanTint(draft: GalleryDraft, mesh: THREE.Mesh) {
  const { scan } = draft;
  const material = mesh.material;
  if (!scan || !(material instanceof THREE.MeshPhysicalMaterial)) return;
  if (material.userData.surfaceRole !== 'ceiling' || draft.ceiling !== 'gallery') return;
  const c = new THREE.Color(wallColors.chalk);
  const tint = new THREE.Color(scan.ceiling);
  material.color.setRGB(tint.r / c.r, tint.g / c.g, tint.b / c.b);
}

// Bake a single soft contact layer in metres. It remains visible without
// shadow maps on phones and is replaced with the furniture on clear/undo.
function floorShade(plan: RoomPlan, compact: boolean) {
  const { width, depth } = plan;
  const size = compact ? 128 : 256;
  const data = new Uint8Array(size * size * 4);
  const items = scanFootprints(plan).filter(o => o.kind !== 'door');
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = ((i + .5) / size - .5) * width, z = (.5 - (j + .5) / size) * depth;
    const edge = Math.min(width / 2 - Math.abs(x), depth / 2 - Math.abs(z));
    let alpha = .34 / (1 + edge * 14);
    for (const o of items) {
      const gap = Math.max(0, Math.abs(x - o.center.x) - o.halfWidth + .06,
        Math.abs(z - o.center.z) - o.halfDepth + .06);
      alpha = Math.max(alpha, (o.kind === 'table' ? .22 : .64) / (1 + gap * gap * 95));
    }
    data[4 * (j * size + i) + 3] = 255 * alpha;
  }
  const map = new THREE.DataTexture(data, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  mesh.name = 'scan-contact';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = .002;
  mesh.userData.noWalkCollision = true;
  mesh.raycast = () => {};
  return mesh;
}

// Share the scan's batched upholstery and plaster profiles with its preview.
// Studio has a brighter light rig and owns disposal of all maps and meshes.
const layer = {
  use: (texture: THREE.Texture) => texture,
  add(parent: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material) {
    if (material instanceof THREE.MeshStandardMaterial) material.color.setScalar(1.05);
    const mesh = new THREE.Mesh(shape, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.noWalkCollision = true;
    parent.add(mesh);
  },
};

export function mountScannedRoom(plan: RoomPlan, parent: THREE.Group, compact: boolean) {
  const { width, depth } = plan;
  let sky: THREE.MeshBasicMaterial | undefined;
  parent.add(floorShade(plan, compact));
  const walls = SCAN_WALLS.map((wall, index) => {
    const group = new THREE.Group();
    group.name = 'scan-' + wall;
    group.position.set(index === 1 || index === 2 ? width / 2 : -width / 2, 0, index < 2 ? -depth / 2 : depth / 2);
    group.rotation.y = -index * Math.PI / 2;
    parent.add(group);
    group.updateMatrixWorld();

    const trim = '#f0e9dd', bronze = '#52483e';
    const boxes: { matrix: THREE.Matrix4; color: string }[] = [];
    function box(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
      if (Math.min(w, h, d) <= .001) return;
      boxes.push({ matrix: new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z), color });
    }

    // Only the glazing is luminous. Batch the frame, door panels, handles and
    // skirting on each side so they recede with the wall in the cutaway view.
    let start = 0;
    for (const opening of plan.openings.filter(o => o.wall === index).sort((a, b) => a.x - b.x)) {
      const { x, y, width: w, height: h, kind } = opening;
      const bottom = y - h / 2;
      for (const side of [-1, 1]) box(x + side * w / 2, y, -.04, .065, h, .14, trim);
      box(x, y + h / 2, -.04, w + .065, .065, .14, trim);
      if (kind === 'window') {
        sky ??= new THREE.MeshBasicMaterial({ map: windowSky(), toneMapped: false });
        const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), sky);
        glass.position.set(x, y, -.1);
        group.add(glass);
        box(x, y, -.05, .04, h, .04, bronze);
        box(x, bottom, -.01, w + .12, .05, .22, trim);
        box(x, bottom - .04, .016, w + .08, .022, .04, '#b7ad9f');
        box(x, y, -.022, .014, h, .017, '#95785a');
        for (const sign of [-1, 1]) {
          box(x + sign * (w / 2 - .04), y, -.07, .03, h, .04, bronze);
          box(x, y + sign * (h / 2 - .04), -.07, w, .03, .04, bronze);
        }
      } else {
        const end = x - w / 2;
        box((start + end) / 2, .046, .01, end - start, .09, .022, trim);
        start = x + w / 2;
        box(x, y, -.082, w, h, .045, bronze);
        box(x, y, -.05, w - .07, h - .06, .02, '#a48166');
        box(x + .37 * w, bottom + .46 * h, -.012, .04, .055, .08, bronze);
        box(x + .37 * w - .05, bottom + .46 * h, .032, .14, .02, .02, '#be975f');
      }
    }
    const length = index % 2 ? depth : width;
    box((start + length) / 2, .046, .01, length - start, .09, .022, trim);
    for (const o of plan.art.filter(o => o.wall === index))
      box(o.x, o.y, .025, o.width, o.height, .05, o.color);
    if (boxes.length) {
      const frames = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({roughness: .58}), boxes.length);
      boxes.forEach(({ matrix, color }, j) => {
        frames.setMatrixAt(j, matrix);
        frames.setColorAt(j, new THREE.Color(color));
      });
      group.add(frames);
    }
    group.traverse(object => { object.userData.noWalkCollision = true; });
    return group;
  });
  const ceiling = new THREE.Group();
  ceiling.name = 'scan-stucco';
  const furnishings = new THREE.Group();
  furnishings.name = 'scan-furniture';
  parent.add(ceiling, furnishings);
  if (plan.version === 2) {
    if (plan.stucco) stucco(plan, walls, ceiling, layer);
    furnish(plan.furnishings, walls, furnishings, layer, compact);
  }
  return {
    cutaway(active: boolean, finish: GalleryDraft['ceiling']) {
      ceiling.visible = !active && finish === 'gallery';
      if (!active) walls.forEach(wall => { wall.visible = true; });
    },
    face(wall: WallId, visible: boolean) {
      walls[SCAN_WALLS.findIndex(id => id === wall)].visible = visible;
    },
  };
}

export function scannedColliders(plan: RoomPlan) {
  return scanFootprints(plan).filter(o => o.kind !== 'door').map(({ center, halfWidth, halfDepth, kind }) => ({
    minX: center.x - halfWidth, maxX: center.x + halfWidth,
    minZ: center.z - halfDepth, maxZ: center.z + halfDepth, name: kind,
  }));
}

/** Registration and furnishing changes can put a camera inside the sofa. */
export function openWalkPosition(point: THREE.Vector3, bounds: SceneBounds, collision: PlanarCollisionSystem) {
  if (collision.canReach(point, point) && collision.findPath(point, point)) return point;
  let best = Infinity;
  const probe = point.clone(), origin = point.clone();
  for (let x = bounds.minX; x <= bounds.maxX; x += .25) {
    for (let z = bounds.minZ; z <= bounds.maxZ; z += .25) {
      probe.set(x, point.y, z);
      const distance = probe.distanceToSquared(origin);
      if (distance < best && collision.findPath(probe, probe)) {
        best = distance;
        point.copy(probe);
      }
    }
  }
  return point;
}
