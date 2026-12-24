import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { furnish, stucco, walkTarget } from '../room-lab/furnish.mjs';

const room = { width: 5, depth: 4, height: 2.8 };
const walls = [[-2.5, -2], [2.5, -2], [2.5, 2], [-2.5, 2]].map(([x, z], i) => {
  const wall = new THREE.Group();
  wall.position.set(x, 0, z);
  wall.rotation.y = -i * Math.PI / 2;
  wall.updateMatrixWorld();
  return wall;
});
const layer = {
  use(resource) { return resource; },
  add(group, shape, material) {
    for (const attr of Object.values(shape.attributes)) assert.ok(attr.array.every(Number.isFinite));
    group.add(new THREE.Mesh(shape, material));
  },
};
const pieces = ['sofa', 'cabinet', 'bed', 'table'].map((kind, wall) => ({
  kind, wall, x: 1.4, width: 1.7, height: .85, depth: [.88, .45, 2, .8][wall], color: '#887059',
}));

test('measured envelopes, skirting and walk obstacles follow the same four wall transforms', () => {
  for (const compact of [false, true]) for (const piece of pieces) {
    const group = new THREE.Group();
    const [bounds] = furnish([piece], walls, group, layer, compact);
    const actual = new THREE.Box3().setFromObject(group, true);
    assert.ok(bounds.containsBox(actual));
    const local = actual.applyMatrix4(walls[piece.wall].matrixWorld.clone().invert());
    assert.ok(Math.abs((local.min.x + local.max.x) / 2 - piece.x) < .001);
    assert.ok(Math.abs(local.max.x - local.min.x - piece.width) < .001);
    assert.ok(local.min.z >= .029 && local.max.z <= piece.depth + .001);
    assert.ok(local.min.y >= -.001 && local.max.y <= piece.height + .001);
    assert.ok(local.max.y >= piece.height - .02);
  }
});

test('one plaster batch belongs to the ceiling, two furniture batches stay visible in cutaway', () => {
  const scene = new THREE.Group(), ceiling = new THREE.Group();
  stucco(room, walls, ceiling, layer);
  assert.equal(ceiling.children.length, 1);
  const relief = new THREE.Box3().setFromObject(ceiling);
  assert.ok(relief.max.y <= room.height + .001 && relief.min.y > room.height - .17);
  assert.ok(relief.max.x <= room.width / 2 + .001 && relief.max.z <= room.depth / 2 + .001);
  assert.deepEqual(furnish([], walls, scene, layer, true), []);
  assert.equal(scene.children.length, 0);
  furnish(pieces, walls, scene, layer, true);
  assert.equal(scene.children.length, 2);
  assert.ok(scene.children.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0) < 10000);
});

test('walk stops before a low piece, accepts a clear path and recovers a blocked spawn', () => {
  const low = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, .5, 0));
  const enter = (x, z, from) => walkTarget(new THREE.Vector3(x, 1.56, z), from, [low], 2.31, 1.81);
  const hit = enter(0, -1.5, enter(0, 1));
  assert.ok(hit.z > 0 && hit.z < .01);
  assert.equal(hit.y, 1.56);
  assert.equal(enter(2, -1.5, enter(2, 1)).z, -1.5);
  assert.ok(enter(.99, -.6).x > 1);
});
