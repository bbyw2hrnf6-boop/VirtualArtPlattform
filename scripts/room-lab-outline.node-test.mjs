import test from 'node:test';
import assert from 'node:assert/strict';
import { detectOutline } from '../room-lab/outline.mjs';
import { analyzePhoto, estimateRoom } from '../room-lab/measure.mjs';

function frame(pixel, w = 640, h = 480) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = pixel((x + .5) / w, (y + .5) / h);
      const n = (x + w * y) * 4;
      data[n] = data[n + 1] = data[n + 2] = c;
      data[n + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

function wall(x, y) {
  const outside = Math.max(0, .1 - x, x - .9);
  if (y < .2 - .8 * outside) return 232;
  if (y > .8 + .8 * outside) return 107;
  if (y > .78 + .8 * outside) return 212;
  if (x < .1) return 132;
  if (x > .9) return 175;
  if (x > .3 && x < .55 && y > .32 && y < .63) return 245;
  if (x > .68 && x < .85 && y > .34) return 53;
  return 156;
}

test('wall outline follows the room junctions outside the window, door and skirting', () => {
  const image = frame(wall);
  const { quad, front, corner } = detectOutline(image);
  assert.ok(front >= .65 && corner < .65);
  const expected = [[.1, .2], [.9, .2], [.9, .8], [.1, .8]];
  assert.ok(quad?.every((point, i) => point.every((v, j) => Math.abs(v - expected[i][j]) < .01)));
  const analysis = analyzePhoto(image, quad);
  assert.ok(analysis.aspect);
  const room = estimateRoom([analysis], { height: 2.7 });
  assert.ok(Math.abs(room.width - 4.8) < .05);
  assert.equal(room.sources.width, 'photo');
});

test('exposure change and a small camera roll preserve a usable wall', () => {
  const a = .04, sin = Math.sin(a), cos = Math.cos(a);
  const image = frame((x, y) => .58 * wall(
    .5 + (x - .5) * cos - .75 * (y - .5) * sin,
    .5 + (y - .5) * cos + (x - .5) * sin / .75,
  ));
  const { quad } = detectOutline(image);
  assert.ok(quad);
  assert.ok(Math.abs(analyzePhoto(image, quad).aspect - 16 / 9) < .05);
});

test('two converging ceiling and floor lines identify a corner, without suggesting a flat wall', () => {
  for (const x0 of [.33, .5, .61]) {
    const image = frame((x, y) => {
      const side = Math.abs(x - x0);
      if (y < .32 - .3 * side) return 237;
      if (y > .7 + .28 * side) return 90;
      return x < x0 ? 140 : 178;
    });
    const { quad, front, corner, seam } = detectOutline(image);
    assert.equal(quad, null);
    assert.ok(corner >= .65 && front < .65);
    assert.ok(Math.abs(seam - x0) < .01);
  }
});

test('blank photos, furniture, rectangular art and noise do not produce outlines', () => {
  let seed = 25;
  for (const image of [
    null, frame(() => 123, 32, 24), frame(() => 101),
    frame((x, y) => x > .12 && x < .88 && y > .18 && y < .79 ? 61 : 174),
    frame((x, y) => y < .25 ? 231 : y > .8 ? 82 : x < .5 ? 165 : 129),
    frame(() => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24), 320, 240),
  ]) {
    const { quad, front, corner, seam } = detectOutline(image);
    assert.equal(quad, null);
    assert.ok(front >= 0 && front < .65 && corner >= 0 && corner < .65);
    assert.equal(seam, .5);
  }
});
