import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { artworkPresentationMetrics, ARTWORK_FRAME_OPTIONS, ARTWORK_MAT_OPTIONS } from "../artworkPresentation";
import { TEMPLATES } from "../templates";
import { DECOR_CATALOG } from "../designCatalog";
import { createGalleryDraft } from "../editor/draftDefaults";
import { DECOR_FOOTPRINTS, findAvailableDecorPlacement } from "../editor/placementValidation";
import type { DecorId } from "../types";
import { createDesignObject } from "./designObjects";
import { createMountGeometry } from "./artworkMount";
import { planarCollidersFromObjects } from "./runtimeQuality";

describe("Studio furnishings in local metres", () => {
  for (const type of Object.keys(DECOR_FOOTPRINTS) as DecorId[]) {
    it(`${type} sits on the floor and fits the footprint and rendering budget`, () => {
      const group = createDesignObject(type);
      const box = new THREE.Box3().setFromObject(group, true);
      const [width, depth] = DECOR_FOOTPRINTS[type];
      const center = type === "arc-lamp" ? .5 : 0;
      expect(box.min.x).toBeGreaterThanOrEqual(center - width / 2);
      expect(box.max.x).toBeLessThanOrEqual(center + width / 2);
      expect(box.min.z).toBeGreaterThanOrEqual(-depth / 2);
      expect(box.max.z).toBeLessThanOrEqual(depth / 2);
      expect(box.min.y).toBeCloseTo(0, 6);
      let triangles = 0;
      const materials = new Set<THREE.Material>();
      const meshes = group.children.filter(child => child instanceof THREE.Mesh);
      for (const mesh of meshes) {
        expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
        expect(mesh.material).toBeInstanceOf(THREE.Material);
        materials.add(mesh.material);
        const {attributes, index} = mesh.geometry;
        for (const key of ["position", "normal", "uv", ...(mesh.material.vertexColors ? ["color"] : [])]) {
          expect(attributes[key].count).toBe(attributes.position.count);
          expect(attributes[key].array.every(Number.isFinite)).toBe(true);
        }
        expect(index?.array.every((i: number) => i < attributes.position.count) ?? true).toBe(true);
        triangles += (index?.count ?? attributes.position.count) / 3;
      }
      expect(materials.size).toBe(meshes.length);
      expect(materials.size).toBeLessThanOrEqual(4);
      expect(triangles).toBeLessThan(6000);
      expect(triangles).toBeGreaterThan(0);
    });
  }

  for (const template of TEMPLATES) {
    it(`keeps every placed object grounded inside ${template.name} at minimum, default and maximum size`, () => {
      const draft = createGalleryDraft(template.id);
      for (const {id} of DECOR_CATALOG) {
        const group = createDesignObject(id);
        for (const [scale, rotation] of [[.5, 0], [1, Math.PI / 4], [1.8, Math.PI / 2]]) {
          const item = findAvailableDecorPlacement(draft, {id, type: id, x: 2, z: 3, rotation, scale});
          expect(item, id).toBeTruthy();
          group.position.set(item!.x, 0, item!.z);
          group.rotation.y = rotation;
          group.scale.setScalar(scale);
          const box = new THREE.Box3().setFromObject(group, true);
          expect(box.min.y, id).toBeCloseTo(0, 6);
          expect(box.max.y, id).toBeLessThan(template.height);
          expect(Math.max(-box.min.x, box.max.x), id).toBeLessThan(template.dimensions[0] / 2);
          expect(Math.max(-box.min.z, box.max.z), id).toBeLessThan(template.dimensions[1] / 2);
        }
      }
    });
  }

  it("connects the arc lamp bulb to the internal shade with a physical socket", () => {
    const lamp = createDesignObject("arc-lamp");
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,0,-1), 0, .09);
    for (const height of [2.50, 2.58, 2.64]) {
      ray.ray.origin.set(1.05, height, .09);
      expect(ray.intersectObject(lamp).length).toBeGreaterThan(0);
    }
  });

  it("carries smooth shading and veining across the stone loop's mesh seams", () => {
    const sculpture = createDesignObject("stone-sculpture", "light", () => new THREE.Texture());
    const stone = sculpture.children.find(child => child instanceof THREE.Mesh && child.material.map) as THREE.Mesh;
    const {position, normal, uv} = stone.geometry.attributes;
    const seen = new Map<string, number>();
    let joins = 0;
    for (let i = 0; i < position.count; i++) {
      if (position.getY(i) < .6) continue;
      const key = new THREE.Vector3().fromBufferAttribute(position, i).toArray().map(c => Math.round(c * 1e5)).join();
      const last = seen.get(key);
      if (last !== undefined) {
        const n = new THREE.Vector3().fromBufferAttribute(normal, i);
        expect(n.dot(new THREE.Vector3().fromBufferAttribute(normal, last))).toBeCloseTo(1, 5);
        expect(uv.getX(i)).toBeCloseTo(uv.getX(last), 5);
        expect(uv.getY(i)).toBeCloseTo(uv.getY(last), 5);
        joins++;
      }
      seen.set(key, i);
    }
    expect(joins).toBeGreaterThan(0);
  });

  it("uses only the physical furniture for Walk collision, even with its selection indicator mounted", () => {
    const bench = new THREE.Group();
    bench.userData.decorId = "bench";
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.32));
    ring.rotation.x = -Math.PI / 2;
    ring.userData.noWalkCollision = true;
    bench.add(createDesignObject("leather-bench"), ring);
    bench.position.set(1,0,-1);
    bench.rotation.y = Math.PI / 2;
    for (const visible of [false, true]) {
      ring.visible = visible;
      const [box] = planarCollidersFromObjects([bench]);
      expect(box.minX).toBeCloseTo(1 - .781 / 2);
      expect(box.maxX).toBeCloseTo(1 + .781 / 2);
      expect(box.maxZ).toBeCloseTo(-1 + 1.125);
    }
  });

  it("owns separate maps and materials for independently disposable objects", () => {
    const objects = ["black", "light"].map(color =>
      createDesignObject("monstera", color as "black" | "light", () => new THREE.Texture()));
    const pots = objects.map(obj => obj.children.find(child =>
      child instanceof THREE.Mesh && child.material.name === "plant-pot") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>);
    expect(pots[0].material).not.toBe(pots[1].material);
    expect(pots[0].material.map).toBeInstanceOf(THREE.Texture);
    expect(pots[0].material.map).not.toBe(pots[1].material.map);
  });
});

describe("Studio artwork mounts", () => {
  for (const [frame] of ARTWORK_FRAME_OPTIONS) {
    it(`${frame} mount matches placement dimensions, clears the print and keeps front faces visible`, () => {
      const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1));
      for (const [mat] of ARTWORK_MAT_OPTIONS) for (const [scale, aspect] of [[.5, .33], [1, .8], [1.8, 3]]) {
        const metrics = artworkPresentationMetrics({frame, mat, scale, aspect});
        for (const paper of [false,true]) {
          if (paper && mat === "none") continue;
          const geometry = createMountGeometry(metrics, paper);
          const box = new THREE.Box3().setFromBufferAttribute(geometry.getAttribute("position") as THREE.BufferAttribute);
          const offset = paper ? 2 * metrics.frameBorder : 0;
          expect(box.max.x - box.min.x).toBeCloseTo(metrics.outerWidth - offset, 5);
          expect(box.max.y - box.min.y).toBeCloseTo(metrics.outerHeight - offset, 5);
          expect(box.max.z).toBeCloseTo(paper ? 0 : metrics.depth / 2, 5);
          expect(geometry.index!.count / 3).toBeLessThan(50);
          // A wooden backing must sample a full surface, not a single grain line.
          const uv = geometry.attributes.uv;
          expect(uv.getY(uv.count - 1)).not.toBe(uv.getY(uv.count - 3));
          const mount = new THREE.Mesh(geometry);
          for (const [x,y] of [[0,0],[box.max.x-.005,0],[0,box.max.y-.005],[-box.max.x+.005,0],[0,-box.max.y+.005]]) {
            ray.ray.origin.set(x,y,1);
            expect(ray.intersectObject(mount).length).toBeGreaterThan(0);
          }
        }
      }
    });
  }
});
