import { describe, expect, it } from 'vitest';
import { DoubleSide, FrontSide, MeshBasicMaterial, MeshStandardMaterial, ShaderLib, Texture, type WebGLRenderer } from 'three';
import { pavilionSurface, prepareGlazing } from './showcaseMaterials';

describe('showcase surface response', () => {
  it('keeps Cycles transport and UVs intact and leaves artwork on the PBR path', () => {
    const panel = new MeshStandardMaterial({ color: 0, emissive: 0xffffff, emissiveIntensity: 2,
      emissiveMap: new Texture(), side: DoubleSide });
    expect(pavilionSurface(panel)).toBe(panel);
    panel.name = 'A_floor_transport';
    const baked = pavilionSurface(panel) as MeshBasicMaterial;
    expect(baked.isMeshBasicMaterial).toBe(true);
    expect(baked.map).toBe(panel.emissiveMap);
    expect(baked.color.r).toBe(2);
    expect(baked.side).toBe(DoubleSide);
    panel.color.set(0x887766);
    expect(pavilionSurface(panel)).toBe(panel);
  });

  it('uses a single Fresnel-weighted glass interface only on transparent house panes', () => {
    const glass = new MeshStandardMaterial({ side: DoubleSide, metalness: .3, transparent: true });
    prepareGlazing(glass);
    expect(glass.side).toBe(DoubleSide);
    glass.name = 'M08 Architectural glass';
    prepareGlazing(glass);
    expect(glass.side).toBe(FrontSide);
    expect(glass.depthWrite).toBe(false);
    expect(glass.metalness).toBe(0);
    const shader = { ...ShaderLib.standard };
    glass.onBeforeCompile(shader as Parameters<typeof glass.onBeforeCompile>[0], {} as WebGLRenderer);
    expect(shader.fragmentShader).toContain('pow(edge, 5.)');
    expect(shader.fragmentShader).toContain('totalSpecular / diffuseColor.a');
  });
});
