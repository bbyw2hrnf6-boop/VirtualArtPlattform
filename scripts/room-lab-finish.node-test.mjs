import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downlights, frameQueue, shellKey } from '../room-lab/finish.mjs';

const room = {
  width: 5.4, depth: 4, height: 2.8, walls: ['a', 'b', 'c', 'd'], floor: 'e', ceiling: 'f',
  openings: [{ wall: 0, x: .9, width: 1.4 }], art: [],
};

test('only architectural changes invalidate the baked room and reflection', () => {
  const key = shellKey(room);
  const updated = structuredClone(room);
  updated.art.push({ wall: 2, x: .9 });
  assert.equal(shellKey(updated), key);
  updated.openings[0].x += .25;
  assert.notEqual(shellKey(updated), key);
  for (const field of ['width', 'depth', 'height', 'floor', 'ceiling', 'walls']) {
    assert.notEqual(shellKey({ ...room, [field]: null }), key);
  }
});

test('lamp coordinates follow the longest walls, omit openings and stay inside narrow rooms', () => {
  assert.deepEqual(downlights(room, 0).map(light => Math.round(light.x * 10)), [27, 45]);
  assert.deepEqual(downlights(room, 1), []);
  assert.equal(downlights(room, 2).length, 3);
  for (const width of [1.5, 5, 30]) for (const depth of [1.5, 5, 30]) {
    const plan = { ...room, width, depth, openings: [] };
    const lights = [0, 1, 2, 3].flatMap(wall => downlights(plan, wall));
    assert.ok(lights.length >= 2 && lights.length <= 20);
    for (const { x, offset } of lights) {
      assert.ok(x > 0 && x < Math.max(width, depth));
      assert.ok(offset > 0 && offset < Math.min(width, depth) / 2);
    }
  }
});

test('a stalled animation frame draws once, without stealing the next refresh after resume', () => {
  const frames = new Map(), timers = new Map(), drawn = [];
  let id = 0;
  const queue = frameQueue(time => drawn.push(time), {
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(key) { frames.delete(key); },
    setTimeout(fn) { timers.set(++id, fn); return id; },
    clearTimeout(key) { timers.delete(key); },
    performance: { now: () => 250 },
  });
  queue.schedule();
  queue.schedule();
  assert.equal(frames.size, 1);
  assert.equal(timers.size, 1);
  const [delayed] = frames.values();
  const [fallback] = timers.values();
  fallback();
  assert.deepEqual(drawn, [250]);
  assert.equal(frames.size + timers.size, 0);
  queue.schedule();
  delayed(251);
  const [next] = frames.values();
  next(267);
  assert.deepEqual(drawn, [250, 267]);
  assert.equal(frames.size + timers.size, 0);
  queue.schedule();
  queue.cancel();
  assert.equal(frames.size + timers.size, 0);
});
