import { ShaderChunk, type MeshPhysicalMaterial, type Vector3 } from "three";

/**
 * Correct the parallax of the existing floor reflection. Trace a ray to the
 * room envelope, then sample that point from the probe's point of view. UV1
 * occlusion, diffuse irradiance and both reflection lobes stay in Three's PBR
 * shader. There is no mirror pass. A zero ceiling selects the light cards.
 */
export function projectRoomProbe(material: MeshPhysicalMaterial, probe: Vector3, bounds: Vector3) {
  material.onBeforeCompile = shader => {
    shader.uniforms.roomProbe = { value: probe };
    shader.uniforms.roomBounds = { value: bounds };
    const env = ShaderChunk.envmap_physical_pars_fragment.replace(
      /envMapRotation\s*\*\s*reflectVec/, "envMapRotation * roomRay(reflectVec)",
    );
    shader.fragmentShader = shader.fragmentShader.replace("#include <envmap_physical_pars_fragment>", `
      uniform vec3 roomProbe, roomBounds;
      vec3 roomRay(vec3 ray) {
        if (roomBounds.y <= 0.) return ray;
        vec3 p = cameraPosition - vViewPosition * mat3(viewMatrix);
        vec3 face = mix(vec3(-roomBounds.x, 0., -roomBounds.z), roomBounds, step(vec3(0.), ray));
        vec3 t = abs(face - p) / max(abs(ray), vec3(.0001));
        return normalize(p + ray * min(min(t.x,t.z), t.y) - roomProbe);
      }
      ${env}`);
  };
  material.customProgramCacheKey = () => "room-probe-v1";
  material.needsUpdate = true;
}
