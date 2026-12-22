import { describe, expect, it } from 'vitest';
import { LinearFilter, LinearMipmapLinearFilter, PerspectiveCamera, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { createFloorReflection, obsidianReflectionRows } from './floorReflection';
import { applyFlight } from './cameraFlight';
import { ENTRY_FLIGHTS } from './showcaseFlights';

describe('planar reflection surface isolation', () => {
  it('scissors only the Obsidian floor and keeps a full target when looking down', () => {
    const camera = new PerspectiveCamera(60, 1.6);
    const floor = createFloorReflection(false);
    expect(floor.getRenderTarget().scissorTest).toBe(true);
    expect(obsidianReflectionRows(camera, 2048)).toBe(1032);
    camera.rotation.x = -1;
    camera.updateMatrixWorld();
    expect(obsidianReflectionRows(camera, 2048)).toBe(2048);
    floor.dispose(); floor.geometry.dispose();
  });

  it.each([1440 / 1000, 390 / 844])('retains the floor and polish kernel throughout the Obsidian flight at %s', aspect => {
    const camera = new PerspectiveCamera(60, aspect);
    const point = new Vector3();
    for (let frame = 0; frame <= 260; frame++) {
      applyFlight(camera, ENTRY_FLIGHTS.obsidian, frame / 260);
      camera.updateMatrixWorld();
      const size = aspect < 1 ? 1024 : 2048;
      const rows = obsidianReflectionRows(camera, size);
      expect(rows).toBeLessThan(size * .6);
      let highest = 0;
      for (let x = 0; x <= 34; x++) for (let z = -8; z <= 0; z++) {
        point.set(x, .002, z).project(camera);
        if (Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && Math.abs(point.z) <= 1)
          highest = Math.max(highest, (point.y + 1) * size / 2);
      }
      expect(highest + 7).toBeLessThanOrEqual(rows);
    }
  });

  it('uses the sharper polished surface only when requested', () => {
    const floor = createFloorReflection(true, { geometry: new PlaneGeometry(), center: new Vector3(0, .036, 4.15), seamless: true, polished: true });
    const uniforms = (floor.material as ShaderMaterial).uniforms;
    expect(uniforms.polished.value).toBe(true);
    expect(uniforms.water.value).toBe(false);
    expect(floor.position.y).toBe(.036);
    floor.dispose(); floor.geometry.dispose();
  });

  it.each([false, true])('keeps existing stone filtering unchanged (compact=%s)', compact => {
    for (const seamless of [false, true]) {
      const reflection = createFloorReflection(compact, { geometry: new PlaneGeometry(), center: new Vector3(), seamless });
      const texture = reflection.getRenderTarget().texture;
      expect(reflection.getRenderTarget().scissorTest).toBe(false);
      expect(texture.generateMipmaps).toBe(false);
      expect(texture.minFilter).toBe(LinearFilter);
      expect((reflection.material as ShaderMaterial).uniforms.water.value).toBe(false);
      expect((reflection.material as ShaderMaterial).uniforms.polished.value).toBe(false);
      reflection.dispose(); reflection.geometry.dispose();
    }
  });

  it.each([false, true])('mip-filters only water with its own Fresnel (compact=%s)', compact => {
    const reflection = createFloorReflection(compact, { geometry: new PlaneGeometry(), center: new Vector3(0, -.176, 0), seamless: true, water: true });
    const texture = reflection.getRenderTarget().texture;
    expect(reflection.getRenderTarget().scissorTest).toBe(false);
    expect(texture.generateMipmaps).toBe(true);
    expect(texture.minFilter).toBe(LinearMipmapLinearFilter);
    expect((reflection.material as ShaderMaterial).uniforms.water.value).toBe(true);
    expect(reflection.getRenderTarget().width).toBe(compact ? 1024 : 2048);
    expect(reflection.position.y).toBe(-.176);
    reflection.dispose(); reflection.geometry.dispose();
  });
});
