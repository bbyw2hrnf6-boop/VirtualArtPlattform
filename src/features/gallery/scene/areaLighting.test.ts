import { afterEach, expect, it, vi } from "vitest";
import { HalfFloatType, UniformsLib } from "three";
import { installAreaLighting, prepareAreaLighting } from "./areaLighting";

afterEach(() => vi.unstubAllGlobals());

it("rejects a truncated area-light pair before touching the renderer", () => {
  expect(() => installAreaLighting(new ArrayBuffer(32768))).toThrow("Invalid area light");
});

it("recovers from a failed lookup and reuses both tables for all active renderers", async () => {
  const values = new Uint16Array(32768);
  values[0] = 45;
  values[16384] = 98;
  const fetchLighting = vi.fn().mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(new Response(new ArrayBuffer(65536), { status: 500 }))
    .mockResolvedValue(new Response(values.buffer));
  vi.stubGlobal("fetch", fetchLighting);
  await prepareAreaLighting();
  await prepareAreaLighting();
  await Promise.all([prepareAreaLighting(), prepareAreaLighting()]);
  expect(fetchLighting).toHaveBeenCalledTimes(3);
  const a = Reflect.get(UniformsLib, "LTC_HALF_1");
  const b = Reflect.get(UniformsLib, "LTC_HALF_2");
  expect(a.type).toBe(HalfFloatType);
  expect(a.image.data[0]).toBe(45);
  expect(b.image.data[0]).toBe(98);
  expect(Reflect.get(UniformsLib, "LTC_FLOAT_1")).toBe(a);
  expect(Reflect.get(UniformsLib, "LTC_FLOAT_2")).toBe(b);
});
