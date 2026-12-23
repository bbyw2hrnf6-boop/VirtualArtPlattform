// The shell owns the wall cuts, baked light, floor and fixtures. Artwork is a
// separate layer. Compare by value because a restored plan has fresh objects.
export function shellKey({ width, depth, height, walls, floor, ceiling, openings }) {
  return JSON.stringify([width, depth, height, walls, floor, ceiling, openings]);
}

// Keep the wash lights over the two longest walls and out of window recesses.
// Both the emitters and the baked pools of light use these metre coordinates.
export function downlights(room, wall) {
  const { width, depth, height } = room;
  if (wall % 2 !== Number(depth > width)) return [];
  const length = Math.max(width, depth);
  const offset = Math.min(.82, height * .27, Math.min(width, depth) * .23);
  const count = Math.min(10, Math.max(1, Math.round(length / (height * .64))));
  const lights = [];
  for (let i = 0; i < count; i++) {
    const x = length * (i + .5) / count;
    if (room.openings.some(o => o.wall === wall && Math.abs(o.x - x) < o.width / 2 + .12)) continue;
    lights.push({ x, offset });
  }
  return lights;
}

// WebKit can pause animation frames when a tab loses focus. Keep just one
// pending draw and let a timer finish it if the frame callback is suspended.
export function frameQueue(draw, clock = window) {
  let pending = null;
  function cancel() {
    if (!pending) return;
    clock.cancelAnimationFrame(pending.frame);
    clock.clearTimeout(pending.timer);
    pending = null;
  }
  function schedule() {
    if (pending) return;
    const task = pending = {};
    function run(now) {
      if (pending !== task) return;
      cancel();
      draw(now);
    }
    task.frame = clock.requestAnimationFrame(run);
    task.timer = clock.setTimeout(() => run(clock.performance.now()), 250);
  }
  return { schedule, cancel };
}
