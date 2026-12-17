import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { CEILING_OPTIONS, FLOOR_OPTIONS, WALL_OPTIONS } from "../designCatalog";
import { createGalleryDraft } from "../editor/draftDefaults";
import { prepareRoomMaterial, projectRoomUv, roomFinish } from "./roomFinishes";
import { createSpotFixtures } from "./spotFixtures";
import { projectRoomProbe } from "./roomProbe";

beforeEach(() => {
  vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation(() => new THREE.Texture<HTMLImageElement>());
  const context = {
    fillRect() {}, moveTo() {}, lineTo() {}, beginPath() {}, closePath() {}, stroke() {}, fill() {},
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("editable metric finishes", () => {
  it("uses an independent linear mipmapped RG map for each of the 36 choices", () => {
    const draft = createGalleryDraft("nocturne");
    const surfaces = [
      ...WALL_OPTIONS.map(([wall]) => roomFinish({ ...draft, wall }, "wall", 4)),
      ...FLOOR_OPTIONS.map(([floor]) => roomFinish({ ...draft, floor }, "floor", 4)),
      ...CEILING_OPTIONS.map(([ceiling]) => roomFinish({ ...draft, ceiling }, "ceiling", 4)),
    ];
    expect(surfaces).toHaveLength(36);
    for (const { map, bumpMap, roughnessMap, bumpScale, roughness } of surfaces) {
      expect(map.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(map.anisotropy).toBe(4);
      expect(bumpMap).not.toBe(map);
      expect(bumpMap).toBe(roughnessMap);
      expect(bumpMap.format).toBe(THREE.RGFormat);
      expect(bumpMap.colorSpace).toBe(THREE.NoColorSpace);
      expect(bumpMap.generateMipmaps).toBe(true);
      expect(bumpMap.rotation).toBe(map.rotation);
      expect(bumpScale).toBeGreaterThan(0);
      expect(bumpScale).toBeLessThanOrEqual(.003);
      expect(roughness).toBeGreaterThan(.18);
      expect(roughness).toBeLessThan(1);
    }
  });

  it("shares only CPU samples across mounts and keeps relief aligned with grout", () => {
    const draft = createGalleryDraft("white-cube");
    const a = roomFinish(draft, "floor", 8);
    const b = roomFinish(draft, "floor", 4);
    expect(a.bumpMap).not.toBe(b.bumpMap);
    expect(a.bumpMap.image.data).toBe(b.bumpMap.image.data);
    expect(a.bumpMap.repeat.x).toBe(a.map.repeat.x * 4);
    const tile = roomFinish({ ...draft, floor: "terracotta" }, "floor", 8);
    expect(tile.bumpMap.repeat).toEqual(tile.map.repeat);
    const samples = tile.bumpMap.image.data!;
    const edge = (3 * 256 + 64) * 2;
    expect(samples[edge]).toBeLessThan(samples[edge + 2]);
    expect(samples[edge + 1]).toBeGreaterThan(samples[edge + 3]);
  });

  it.each(["white-cube", "nocturne", "pavilion"] as const)("preserves %s AO and uses the selected swatch on the imported shell", id => {
    const draft = createGalleryDraft(id);
    const finishes = {
      wall: roomFinish(draft, "wall", 8),
      floor: roomFinish(draft, "floor", 8),
      ceiling: roomFinish(draft, "ceiling", 8),
    };
    for (const role of ["wall", "floor"] as const) {
      const geometry = new THREE.PlaneGeometry(12, 12);
      const uv = geometry.attributes.uv;
      const tile = id === "nocturne" && role === "floor" ? 2.6 : 3;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 12 / tile, uv.getY(i) * 12 / tile);
      const ao = new THREE.Texture();
      ao.channel = 1;
      const uv1 = uv.clone();
      geometry.setAttribute("uv1", uv1);
      const original = uv1.array.slice();
      const material = new THREE.MeshPhysicalMaterial({ aoMap: ao, map: new THREE.Texture() });
      material.userData = { tile_metres: tile, surfaceRole: role };
      prepareRoomMaterial(material, geometry, finishes, 8);
      expect(material.aoMap).toBe(ao);
      expect(material.aoMap?.channel).toBe(1);
      expect(uv1.array).toEqual(original);
      expect(uv.getX(1) - uv.getX(0)).toBeCloseTo(12);
      expect(material.map).toBe(finishes[role].map);
      expect(material.roughness).toBe(finishes[role].roughness);
      expect(material.bumpMap).toBe(finishes[role].bumpMap);
    }
  });

  it("keeps procedural dimensions and placement geometry independent of texture density", () => {
    const geometry = new THREE.PlaneGeometry(40, 60);
    const positions = geometry.attributes.position.array.slice();
    projectRoomUv(geometry);
    const uv = geometry.attributes.uv;
    expect(geometry.attributes.position.array).toEqual(positions);
    expect(uv.getX(1) - uv.getX(0)).toBe(40);
    expect(uv.getY(0) - uv.getY(2)).toBe(60);
  });
});

describe("Studio lighting", () => {
  it("batches all 14 fixtures into five draws and tracks light edits independently", () => {
    const rig = new THREE.Group();
    const place = createSpotFixtures(rig, 14, createGalleryDraft("pavilion"), "#ffffff", true);
    const firstSpot = new THREE.SpotLight();
    const target = new THREE.Vector3(3, 1.75, -9);
    place(0, firstSpot, new THREE.Vector3(3, 5, -6), target);
    const firstPosition = firstSpot.position.clone();
    const spot = new THREE.SpotLight();
    place(13, spot, new THREE.Vector3(7, 5, -6), target);
    const meshes = rig.children as THREE.InstancedMesh[];
    expect(meshes).toHaveLength(5);
    meshes.forEach(mesh => {
      expect(mesh.count).toBe(14);
      expect(mesh.visible).toBe(false);
      expect(mesh.userData.hideInCutaway).toBe(true);
      mesh.computeBoundingSphere();
    });
    place(13, spot, new THREE.Vector3(-3, 5, -6), target);
    expect(meshes.every(mesh => !mesh.boundingSphere)).toBe(true);
    expect(firstSpot.position).toEqual(firstPosition);
    expect(spot.target.position).toEqual(target);
    const lens = new THREE.Matrix4();
    meshes[4].getMatrixAt(13, lens);
    expect(new THREE.Vector3().setFromMatrixPosition(lens).distanceTo(spot.position)).toBeLessThan(.00001);
  });

  it("projects only the radiance direction, without adding texture samples", () => {
    const material = new THREE.MeshPhysicalMaterial();
    const bounds = new THREE.Vector3(20, 8.9, 30);
    projectRoomProbe(material, new THREE.Vector3(0, 2.68, 9), bounds);
    const shader = { uniforms: {}, fragmentShader: THREE.ShaderLib.physical.fragmentShader } as Parameters<typeof material.onBeforeCompile>[0];
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.uniforms.roomBounds.value).toBe(bounds);
    expect(shader.fragmentShader).toContain("roomRay(reflectVec)");
    expect(shader.fragmentShader).toContain("envMapRotation * worldNormal");
    expect(shader.fragmentShader.match(/textureCubeUV\(/g)).toHaveLength(2);
  });
});
