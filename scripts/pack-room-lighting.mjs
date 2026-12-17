// Rebuild the WebGL area-light lookup from the exact npm-locked Three revision.
// Serve the two half-float tables as scene data instead of parsing 315 KB of JS.
import { writeFileSync } from 'node:fs';
import { REVISION } from 'three';
import { RectAreaLightTexturesLib } from 'three/addons/lights/RectAreaLightTexturesLib.js';

const { LTC_HALF_1, LTC_HALF_2 } = RectAreaLightTexturesLib.init();
const data = Buffer.alloc(65536);
let offset = 0;
for (const texture of [LTC_HALF_1, LTC_HALF_2]) {
  for (const value of texture.image.data) offset = data.writeUInt16LE(value, offset);
}
if (offset !== data.byteLength) throw Error('Unexpected Three.js LTC layout');
writeFileSync(new URL(`../public/assets/materials/premium-v3/ltc-r${REVISION}.bin`, import.meta.url), data);
