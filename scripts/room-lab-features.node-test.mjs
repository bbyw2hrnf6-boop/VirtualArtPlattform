import assert from 'node:assert/strict';
import test from 'node:test';
import { describeView, overlap } from '../room-lab/features.mjs';

function image(pixel, width = 384, height = 256) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = 4 * (y * width + x);
      data[k] = data[k + 1] = data[k + 2] = pixel(x, y);
      data[k + 3] = 255;
    }
  }
  return { data, width, height };
}

function random(seed) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

// Build a continuous gallery with similar frames and distinct geometric art.
// Render perspective views of it using a pinhole camera. No image files,
// EXIF, colour differences, filename hints or view indices reach the matcher.
function gallery(seed = 21) {
  const rnd = random(seed), width = 1536, height = 256;
  const pixels = new Uint8ClampedArray(width * height);
  function rect(x, y, w, h, shade) {
    for (let row = y; row < y + h; row++) pixels.fill(shade, row * width + x, row * width + x + w);
  }
  rect(0, 0, width, 45, 213);
  rect(0, 45, width, 175, 160);
  rect(0, 212, width, 8, 228);
  rect(0, 220, width, 36, 95);
  for (let x = 2; x < width - 64; x += 64) {
    const y = 55 + Math.floor(rnd() * 26), h = 40 + Math.floor(rnd() * 64);
    rect(x, y, 56, h, 42);
    rect(x + 3, y + 3, 50, h - 6, 227);
    for (let i = 0; i < 8; i++) {
      rect(x + 6 + Math.floor(rnd() * 23), y + 5 + Math.floor(rnd() * (h - 30)),
        6 + Math.floor(rnd() * 21), 5 + Math.floor(rnd() * 18), 24 + Math.floor(rnd() * 168));
    }
  }
  return (turn, zoom = 1, pitch = 0, exposure = 1) => image((x, y) => {
    const theta = Math.atan((x - 192) / (245 * zoom));
    const u = Math.round(width * (turn + theta / (2 * Math.PI)) + width) % width;
    const v = Math.round(128 + (y - 128 + pitch) * Math.cos(theta) / zoom);
    return exposure * pixels[Math.min(255, Math.max(0, v)) * width + u] + (rnd() - .5) * 16;
  });
}

test('Room Lab finds clockwise neighbours in eight overlapping views despite varying zoom, pitch and light', () => {
  const camera = gallery();
  const views = Array.from({ length: 8 }, (_, i) => describeView(
    camera(i / 8, 1 + Math.sin(i) * .07, 8 * Math.cos(i), 1 + .12 * Math.sin(i))));
  for (const i of [6, 1, 0, 3, 7, 4, 2, 5]) {
    for (const [j, v] of views.entries()) {
      const score = overlap(views[i], v);
      assert.ok(score >= 0 && score <= 1);
      if (j === (i + 1) % 8) assert.ok(score > .5, `${i} → ${j} scored ${score}`);
      else assert.equal(score, 0, `Unexpected match ${i} → ${j}`);
    }
  }
});

test('Room Lab rejects duplicates, camera jitter and a different gallery with the same palette', () => {
  const camera = gallery();
  const photo = camera(.25), a = describeView(photo);
  assert.ok(a.length >= 4);
  assert.equal(overlap(a, describeView(photo)), 0);
  assert.equal(overlap(a, describeView(camera(.256, 1.03, -5, .82))), 0);
  assert.equal(overlap(a, describeView(gallery(77)(.25))), 0);
});

test('Room Lab abstains on blank surfaces, lone edges, repeated tiles and independent noise', () => {
  const rnd = random(42);
  const blank = describeView(image(() => 138));
  assert.deepEqual(blank, []);
  assert.equal(overlap(blank, describeView(image(() => 184))), 0);
  const stripe = offset => describeView(image(x => x > offset ? 194 : 72));
  assert.equal(overlap(stripe(230), stripe(100)), 0);
  const tiles = offset => describeView(image((x, y) =>
    ((Math.floor((x + offset) / 32) + Math.floor(y / 32)) % 2) * 210 + 20 + 12 * rnd()));
  assert.equal(overlap(tiles(0), tiles(45)), 0);
  const noise = () => describeView(image(() => rnd() * 255));
  const a = noise();
  assert.ok(a.length > 0 && a.length <= 140);
  assert.equal(overlap(a, noise()), 0);
  assert.deepEqual(describeView(image(() => 255, 8, 8)), []);
  assert.equal(overlap(null, a), 0);
});
