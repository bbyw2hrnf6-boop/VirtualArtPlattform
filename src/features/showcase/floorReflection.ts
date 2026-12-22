import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

/** A horizontal mirror reverses X but keeps the projected floor's Y.
 * The highest possible floor ray is the horizon, padded by the maximum
 * six-texel polish radius plus filtering. Never crop an unfamiliar view. */
export function obsidianReflectionRows(camera: THREE.Camera, size: number) {
  const m = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
  if (p[11] !== -1 || m[5] <= 0 || Math.abs(m[1]) > 1e-6) return size;
  const horizon = p[5] * m[9] / m[5] - p[9];
  return Math.min(size, Math.max(0, Math.ceil((1 + horizon) * size / 2)) + 8);
}

/** One clipped planar pass for the continuous floor. Diffuse transport and
 * contact shadows stay in the Cycles bake; only the moving glossy lobe is added. */
export function createFloorReflection(compact: boolean, options?: { geometry: THREE.BufferGeometry; center: THREE.Vector3; seamless: boolean; water?: boolean; polished?: boolean }) {
  const size = compact ? 1024 : 2048;
  const floor = new Reflector(options?.geometry ?? new THREE.PlaneGeometry(33.98, 7.98), {
    textureWidth: size, textureHeight: size, multisample: compact ? 0 : 2,
    clipBias: .001,
    shader: {
      name: 'Obsidian honed stone reflection',
      uniforms: {
        color: { value: new THREE.Color(1, 1, 1) },
        seamless: { value: Boolean(options?.seamless) },
        water: { value: Boolean(options?.water) },
        polished: { value: Boolean(options?.polished) },
        tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() },
        texel: { value: new THREE.Vector2(1 / size, 1 / size) },
      },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 reflectionUv;
        varying vec3 floorWorld;
        void main() {
          reflectionUv = textureMatrix * vec4(position, 1.0);
          floorWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      // World-anchored polishing variation keeps highlights attached to stone.
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform bool seamless;
        uniform bool water;
        uniform bool polished;
        uniform vec2 texel;
        varying vec4 reflectionUv;
        varying vec3 floorWorld;
        void main() {
          vec2 uv = reflectionUv.xy / reflectionUv.w;
          vec3 eye = normalize(cameraPosition - floorWorld);
          float grazing = 1.0 - clamp(eye.y, 0.0, 1.0);
          float polish = .5 + .5 * sin(floorWorld.x * 3.7 + sin(floorWorld.z * 2.1)) * sin(floorWorld.z * 4.3);
          if (water) {
            // Wind ripples in metres, attenuated below the pixel footprint.
            vec2 p = floorWorld.xz;
            float fade = 1.0 - smoothstep(.015, .09, length(fwidth(p)));
            uv += fade * vec2(sin(dot(p, vec2(19.,7.)) + polish * 3.),
                              sin(dot(p, vec2(5.,33.)) + sin(p.x * 9.))) * vec2(.0007,.00135);
          }
          vec3 light;
          if (water) {
            // Use the prefiltered pyramid instead of nine distinct sharp
            // copies of every branch at the courtyard's glancing angles.
            light = texture2D(tDiffuse, uv, mix(.6, 1.3, grazing)).rgb;
          } else {
            vec2 radius = texel * mix(2.0, 5.0, grazing) * mix(.8, 1.2, polish);
            if (polished) radius *= clamp(.00053 / texel.x, .25, .75);
            light = texture2D(tDiffuse, uv).rgb * .28;
            light += texture2D(tDiffuse, uv + vec2(radius.x, 0.0)).rgb * .12;
            light += texture2D(tDiffuse, uv - vec2(radius.x, 0.0)).rgb * .12;
            light += texture2D(tDiffuse, uv + vec2(0.0, radius.y)).rgb * .12;
            light += texture2D(tDiffuse, uv - vec2(0.0, radius.y)).rgb * .12;
            light += texture2D(tDiffuse, uv + radius).rgb * .06;
            light += texture2D(tDiffuse, uv - radius).rgb * .06;
            light += texture2D(tDiffuse, uv + vec2(radius.x, -radius.y)).rgb * .06;
            light += texture2D(tDiffuse, uv + vec2(-radius.x, radius.y)).rgb * .06;
          }
          // Each metre contains a 2 mm recessed joint. Filter its coverage
          // along each axis so a distant seam cannot darken an entire pixel.
          float joint = .72;
          if (!seamless) {
            vec2 grid = abs(fract(floorWorld.xz + .5) - .5);
            vec2 footprint = max(fwidth(floorWorld.xz), vec2(.0001));
            vec2 covered = clamp((.001 - grid) / footprint + .5, vec2(0.), min(vec2(1.), .002 / footprint));
            joint = (1. - covered.x) * (1. - covered.y);
          }
          float fresnel = water ? .0204 + .9796 * pow(grazing, 5.0) : (.08 + .65 * pow(grazing, 4.0)) * mix(.94, 1.0, polish);
          // A polished dark stone retains a sharper and brighter grazing reflection.
          if (polished) fresnel = .19 + .52 * pow(grazing, 3.8);
          gl_FragColor = vec4(light, fresnel * ((water || polished) ? 1.0 : joint));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    },
  });
  if (options?.water) {
    // Minified woodland reflections need a mip chain, especially on mobile.
    // The existing floor passes retain their original filtering and Fresnel.
    const texture = floor.getRenderTarget().texture;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  if (!options) {
    // Obsidian's 2048² planar pass only needs rows the floor can sample.
    // Keep the entire viewport and projection so the gloss stays registered.
    const target = floor.getRenderTarget();
    const draw = floor.onBeforeRender;
    target.scissorTest = true;
    floor.onBeforeRender = function (...args) {
      target.scissor.set(0, 0, target.width, obsidianReflectionRows(args[2], target.height));
      draw.apply(this, args);
    };
  }
  floor.name = 'Obsidian planar floor reflection';
  floor.rotation.x = -Math.PI / 2;
  floor.position.copy(options?.center ?? new THREE.Vector3(17,.002,-4));
  const material = floor.material as THREE.ShaderMaterial;
  material.transparent = true;
  material.depthWrite = false;
  return floor;
}

/** The overview cuts away the ceiling and only the exterior sides facing the
 * camera. Walking uses the original closed Blender envelope and its baked light. */
export function installOverviewCutaway(material: THREE.Material, overview: { value: boolean }, cutHeight?: number) {
  const exterior = cutHeight === undefined ? ` ||
    (cameraPosition.z > -4. ? obsidianWorld.z > -.2 : obsidianWorld.z < -7.8) ||
    (cameraPosition.x > 17. ? obsidianWorld.x > 33.8 : obsidianWorld.x < .2)` : '';
  material.onBeforeCompile = shader => {
    shader.uniforms.obsidianOverview = overview;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 obsidianWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nobsidianWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform bool obsidianOverview;\nvarying vec3 obsidianWorld;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (obsidianOverview && (obsidianWorld.y > ${(cutHeight ?? 3.7).toFixed(2)}${exterior})) discard;`);
  };
  material.customProgramCacheKey = () => `showcase-cutaway-${cutHeight ?? 'obsidian'}`;
}
