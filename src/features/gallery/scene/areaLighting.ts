import { DataTexture, HalfFloatType, LinearFilter, RGBAFormat, UniformsLib } from "three";
import { publicAssetUrl } from "../../../services/publicAssetUrl";

// Three's WebGL RectAreaLight needs both LTC textures before the first probe
// capture. The half-float pair works on both renderer capability branches.
export function installAreaLighting(buffer: ArrayBuffer) {
  if (buffer.byteLength !== 65536) throw new Error("Invalid area light lookup.");
  const tables = [0, 32768].map(offset => {
    const data = new Uint16Array(buffer, offset, 16384);
    const texture = new DataTexture(data, 64, 64, RGBAFormat, HalfFloatType);
    texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
  });
  Object.assign(UniformsLib, {
    LTC_FLOAT_1: tables[0], LTC_HALF_1: tables[0],
    LTC_FLOAT_2: tables[1], LTC_HALF_2: tables[1],
  });
}

let lighting: Promise<void> | undefined;
export function prepareAreaLighting() {
  // Start alongside the room GLB. The diffuse lighting, environment and
  // shadows still work offline. A later mount can retry a failed lookup.
  if (lighting) return lighting;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  return lighting = fetch(publicAssetUrl("assets/materials/premium-v3/ltc-r185.bin"), {
    signal: controller.signal,
  }).then(response => {
    if (!response.ok) throw new Error("Area light lookup unavailable.");
    return response.arrayBuffer();
  }).then(installAreaLighting).finally(() => clearTimeout(timer))
    .catch(() => { lighting = undefined; });
}
