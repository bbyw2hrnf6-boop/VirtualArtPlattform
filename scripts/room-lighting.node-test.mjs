import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { REVISION, ShaderChunk } from "three";
import { RectAreaLightTexturesLib } from "three/addons/lights/RectAreaLightTexturesLib.js";
import { compactInstalledShader } from "./lib/compact-shader-source.mjs";

test("Studio's half-float light data matches the pinned Three.js area-light library", () => {
  const { LTC_HALF_1, LTC_HALF_2 } = RectAreaLightTexturesLib.init();
  const data = readFileSync(new URL(`../public/assets/materials/premium-v3/ltc-r${REVISION}.bin`, import.meta.url));
  assert.equal(data.length, 65536);
  let index = 0;
  for (const table of [LTC_HALF_1, LTC_HALF_2]) {
    for (const value of table.image.data) {
      assert.equal(data.readUInt16LE(index), value);
      index += 2;
    }
  }
});

test("production GLSL retains the calibrated room reflection hook", () => {
  const compact = compactInstalledShader(ShaderChunk.envmap_physical_pars_fragment);
  assert.match(compact, /envMapRotation\s*\*\s*reflectVec/);
});
