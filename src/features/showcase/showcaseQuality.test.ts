import { describe, expect, it } from 'vitest';
import { createShowcaseQuality, slowHouseConnection } from './showcaseQuality';

it('uses lighter Forest textures only on known slow downlinks', () => {
  expect([0.75, 3, 5].every(speed => slowHouseConnection(speed))).toBe(true);
  expect([undefined, 0, NaN, 5.1, 10].some(speed => slowHouseConnection(speed))).toBe(false);
  const slow = {transferSize:500300, encodedBodySize:500000, responseStart:2000, responseEnd:2800};
  expect(slowHouseConnection(3, slow)).toBe(true);
  expect(slowHouseConnection(3, {...slow, responseEnd:2100})).toBe(false);
  expect(slowHouseConnection(3, {...slow, transferSize:0})).toBe(false);
});

function calibrated(full = true) {
  const policy = createShowcaseQuality();
  policy.sample(0, 400, 200, 16);
  policy.sample(16, 20, 1, 16);
  policy.sample(32, full ? 20 : 200, full ? 1 : 100, 16);
  return policy;
}

describe('showcase raster quality', () => {
  it('excludes first-draw preparation and calibrates before declaring readiness', () => {
    const policy = createShowcaseQuality();
    expect(policy.warming()).toBe(true);
    expect(policy.sample(0, 800, 800, 16)).toBeUndefined();
    expect(policy.sample(16, 20, 1, 16)).toBeUndefined();
    expect(policy.warming()).toBe(true);
    expect(policy.sample(32, 20, 1, 16)).toBe(true);
    expect(policy.warming()).toBe(false);
  });

  it('ignores an isolated stall and downgrades after sustained slow draws', () => {
    const policy = calibrated();
    expect(policy.sample(200, 180, 120, 16)).toBeUndefined();
    expect(policy.sample(216, 20, 1, 16)).toBeUndefined();
    expect(policy.sample(400, 180, 120, 16)).toBeUndefined();
    expect(policy.full()).toBe(true);
    expect(policy.sample(600, 180, 120, 16)).toBe(false);
  });

  it('adapts the Obsidian mirror to sustained 30 fps and avoids bouncing back at the same speed', () => {
    const policy = calibrated();
    for (const t of [65, 98, 131, 9000, 9033, 9066, 9099]) expect(policy.sample(t, 33, 2, 16)).toBeUndefined();
    expect(policy.sample(9132, 33, 2, 16)).toBe(false);
    for (let t = 20_000; t < 23_000; t += 33) expect(policy.sample(t, 33, 2, 16)).toBeUndefined();
    expect(policy.full()).toBe(false);
  });

  it('holds full quality on a fast Obsidian flight and delays a mid-flight recovery until Walk', () => {
    const policy = calibrated();
    for (let t = 48; t <= 1500; t += 16) policy.sample(t, 16, 1, 16, false);
    expect(policy.full()).toBe(true);
    for (let t = 1533; t <= 1700; t += 33) policy.sample(t, 33, 2, 16, false);
    for (let t = 1716; t <= 26_000; t += 16) policy.sample(t, 16, 1, 16, false);
    expect(policy.full()).toBe(false);
    for (let t = 26_016; t <= 27_000; t += 16) policy.sample(t, 16, 1, 16);
    expect(policy.full()).toBe(true);
  });

  it('recovers from transient overload only after cooldown and a sustained fast run', () => {
    const policy = calibrated(false);
    for (let t = 48; t < 5000; t += 16) expect(policy.sample(t, 20, 1, 16)).toBeUndefined();
    expect(policy.full()).toBe(false);
    for (let t = 11_000; t < 11_752; t += 16) expect(policy.sample(t, 20, 1, 16)).toBeUndefined();
    expect(policy.sample(11_752, 20, 1, 16)).toBe(true);
    expect(policy.full()).toBe(true);
  });

  it('requires draw-cost headroom for the larger canvas and reflection', () => {
    const policy = calibrated(false);
    for (let t = 11_000; t < 13_000; t += 16) policy.sample(t, 25, 6, 16);
    expect(policy.full()).toBe(false);
    for (let t = 13_000; t <= 13_768; t += 16) policy.sample(t, 20, 1, 16);
    expect(policy.full()).toBe(true);
  });

  it('does not count idle gaps or isolated input events as fast-render recovery', () => {
    const policy = calibrated(false);
    for (let t = 11_000; t < 11_700; t += 16) policy.sample(t, 20, 1, 16);
    expect(policy.full()).toBe(false);
    for (let t = 20_000; t < 40_000; t += 1000) policy.sample(t, 20, 1, 16);
    expect(policy.full()).toBe(false);
    expect(policy.warming()).toBe(false);
  });
});

describe('Forest motion budget', () => {
  it('holds a stable opening-flight raster then allows normal walk recovery', () => {
    const policy = createShowcaseQuality(true);
    for (let t = 0; t < 38_000; t += 16) policy.sample(t, 16, 3, 4, false);
    expect(policy.full()).toBe(false);
    for (let t = 38_000; t < 39_000; t += 16) policy.sample(t, 16, 3, 4);
    expect(policy.full()).toBe(true);
  });

  it('keeps the lighter pass for slow calibration and recovers after sustained headroom', () => {
    const policy = createShowcaseQuality(true);
    for(const t of [0,50,100]) policy.sample(t,50,15,4);
    expect(policy.full()).toBe(false);
    for(let t=11000;t<12500;t+=16)policy.sample(t,16,8,4);
    expect(policy.full()).toBe(false);
    for(let t=12500;t<14000;t+=16)policy.sample(t,16,3,4);
    expect(policy.full()).toBe(true);
  });

  it('responds to four slow walking frames but ignores a gap between visits', () => {
    const policy = createShowcaseQuality(true);
    for(const t of [0,16,32])policy.sample(t,16,4,4);
    for(const t of [80,128,176,9000,9048,9096,9144])policy.sample(t,48,20,4);
    expect(policy.full()).toBe(true);
    expect(policy.sample(9192,48,20,4)).toBe(false);
  });
});
