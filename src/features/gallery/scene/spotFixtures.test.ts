import { describe, expect, it } from "vitest";
import { DirectionalLight, Group, InstancedMesh, Matrix4, SpotLight, Vector3 } from "three";
import { TEMPLATES } from "../templates";
import { createGalleryDraft } from "../editor/draftDefaults";
import { createSpotFixtures, fitRoomKey } from "./spotFixtures";

describe.each(TEMPLATES)("lighting in $name", template => {
  const { id, dimensions: [w, d], height: h } = template;
  const draft = createGalleryDraft(id);

  for (const authored of [true, false]) {
    it(`keeps the entire ${authored ? "authored" : "fallback"} volume inside the directional shadow map`, () => {
      const key = new DirectionalLight();
      const direction = authored && id !== "nocturne"
        ? new Vector3((id === "pavilion" ? 6 : 4.8) + w * .15, id === "pavilion" ? 8.6 : 6.6, d * .5)
        : new Vector3(-w * .33, h - .67, d * .3);
      for (const size of [512, 1024, 2048]) {
        fitRoomKey(key, draft, w, d, h, authored, size);
        key.updateMatrixWorld();
        key.target.updateMatrixWorld();
        key.shadow.updateMatrices(key);
        const camera = key.shadow.camera;
        expect(camera.near).toBeGreaterThan(0);
        expect(key.shadow.mapSize.toArray()).toEqual([size, size]);
        expect(key.position.clone().sub(key.target.position).normalize().dot(direction.normalize())).toBeCloseTo(1, 8);
        const ceiling = authored && id === "pavilion" ? 8.9 : h;
        for (const x of [-w / 2, w / 2]) for (const y of [0, ceiling]) for (const z of [-d / 2, d / 2]) {
          const point = new Vector3(x, y, z).project(camera);
          expect(Math.max(...point.toArray().map(Math.abs))).toBeLessThan(1);
        }
      }
    });
  }

  it("repositions a full track repeatedly without allocating new geometry or GPU attributes", () => {
    const rig = new Group();
    const count = template.maxArtworks;
    const place = createSpotFixtures(rig, count, draft, "#fff", false);
    const batches = rig.children as InstancedMesh[];
    const geometry = batches.map(batch => batch.geometry);
    const matrices = batches.map(batch => batch.instanceMatrix);
    const spots = Array.from({ length: count }, () => new SpotLight());
    const matrix = new Matrix4();
    for (let pass = 0; pass < 48; pass++) {
      const side = pass % 2 ? 1 : -1;
      spots.forEach((spot, i) => {
        const x = w * ((i + .5) / count - .5);
        const target = new Vector3(x, 1.65, side * d / 2);
        place(i, spot, new Vector3(x, h - .35, side * (d / 2 - 2.25)), target);
      });
      batches.forEach(batch => batch.computeBoundingSphere());
    }
    expect(rig.children).toHaveLength(5);
    batches.forEach((batch, i) => {
      expect(batch.geometry).toBe(geometry[i]);
      expect(batch.instanceMatrix).toBe(matrices[i]);
      expect(batch.instanceMatrix.version).toBe(48 * count);
    });
    spots.forEach((spot, i) => {
      batches[4].getMatrixAt(i, matrix);
      expect(new Vector3().setFromMatrixPosition(matrix).distanceTo(spot.position)).toBeLessThan(.00001);
      const opticalAxis = new Vector3(0, -1, 0).transformDirection(matrix);
      expect(opticalAxis.dot(spot.target.position.clone().sub(spot.position).normalize())).toBeCloseTo(1, 7);
    });
  });
});
