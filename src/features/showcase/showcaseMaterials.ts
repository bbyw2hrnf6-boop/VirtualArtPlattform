import { FrontSide, MeshBasicMaterial, MeshStandardMaterial, type Material } from 'three';

/** Solid glass panes already have two opposing faces. Composite just the
 * surface facing the eye. Use two air/glass interfaces at normal incidence
 * and keep the live reflection instead of adding diffuse plastic shading. */
export function prepareGlazing(material: MeshStandardMaterial) {
  if (material.name !== 'M08 Architectural glass' || !material.transparent) return;
  material.metalness = 0;
  material.roughness = .055;
  material.depthWrite = false;
  material.side = FrontSide;
  material.customProgramCacheKey = () => 'forest-clear-pane';
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float edge = 1. - saturate(dot(normal, geometryViewDir));
      diffuseColor.a = .067 + .80 * pow(edge, 5.);
      outgoingLight = totalSpecular / diffuseColor.a + .025 * diffuseColor.rgb;
      #include <opaque_fragment>`);
  };
}

/** The Pavilion's nine black-base, emissive-only materials already contain
 * the complete Cycles transport. No need for light loops on each pixel of
 * the walls in the direct, refraction and reflected views. */
export function pavilionSurface(material: Material) {
  if (!(material instanceof MeshStandardMaterial) || !material.emissiveMap ||
      !material.name.endsWith('_transport') || material.color.getHex() !== 0) return material;
  return new MeshBasicMaterial({
    name: material.name, map: material.emissiveMap, side: material.side,
    color: material.emissive.clone().multiplyScalar(material.emissiveIntensity),
  });
}
