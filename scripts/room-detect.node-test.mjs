import assert from 'node:assert/strict';
import test from 'node:test';
import { detectScene } from '../room-lab/detect.mjs';
import { analyzePhoto } from '../room-lab/measure.mjs';
import { detectOutline } from '../room-lab/outline.mjs';

const room = { width: 4, depth: 5, height: 2.7, ceiling: '#cecac0' };
const wall = [164, 159, 152], dark = [63, 45, 37], sky = [237, 247, 254];
const full = [[0, 0], [1, 0], [1, 1], [0, 1]];
function frame(draw, width = 400, height = 270) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    data.set([...draw(x, y), 255], 4 * (y * width + x));
  return { data, width, height };
}
const close = (val, target) => assert.ok(Math.abs(val - target) < .04, val + ' ≈ ' + target);

test('several openings share a wall and use the measured wall plane, not the camera frame', () => {
  const image = frame((x, y) => {
    if (y < 40 || y >= 310 || x < 40 || x >= 540) return dark;
    if (x >= 75 && x < 165 && y >= 100) return dark;
    if (x >= 250 && x < 410 && y >= 90 && y < 220) return Math.abs(x - 330) < 3 ? dark : sky;
    return wall;
  }, 580, 350);
  const quad = [[40, 40], [540, 40], [540, 310], [40, 310]].map(([x, y]) => [x / 580, y / 350]);
  const slot = { image, quad, analysis: analyzePhoto(image, quad) };
  const proposal = detectScene(room, [null, slot]);
  assert.equal(proposal.openings.length, 2);
  assert.deepEqual(proposal.furniture, []);
  const door = proposal.openings.find(o => o.kind === 'door');
  const window = proposal.openings.find(o => o.kind === 'window');
  assert.equal(door.wall, 1);
  close(door.x, .8); close(door.height, 2.1); close(door.width, .9);
  assert.equal(door.y, door.height / 2);
  close(window.x, 2.9); close(window.y, 1.55); close(window.width, 1.6); close(window.height, 1.3);
});

test('a tilted, dimmer view keeps two windows separate and strips the skirting below the door', () => {
  const image = frame((x, y) => {
    const u = x - .04 * (y - 240), v = y + .04 * (x - 320);
    const outside = Math.max(0, 64 - u, u - 576);
    if (v < 96 - outside * .6) return [137, 137, 142];
    if (v > 384 + outside * .6) return [65, 62, 60];
    if (v > 374 + outside * .6) return [125, 125, 125];
    if (u < 64 || u > 576) return [72, 72, 72];
    if (u > 435 && u < 540 && v > 164) return [34, 33, 32];
    if (v > 150 && v < 280 && ((u > 140 && u < 235) || (u > 260 && u < 355))) return [148, 151, 155];
    return [91, 91, 91];
  }, 640, 480);
  const { quad } = detectOutline(image);
  const analysis = analyzePhoto(image, quad);
  const result = detectScene({ ...room, width: 4.8 }, [{ image, quad, analysis }]);
  assert.deepEqual(result.openings.map(o => o.kind).sort(), ['door', 'window', 'window']);
  close(result.openings.find(o => o.kind === 'door').width, .984);
  assert.deepEqual(result.furniture, []);
});

test('floor silhouettes produce editable colour and geometry only, with depth defaults', () => {
  const scene = [
    frame((x, y) => x >= 75 && x < 295 && y >= 183 ? [44, 91, 124] : wall),
    frame((x, y) => x >= 120 && x < 228 && y >= 126 ? dark : wall, 500),
    frame((x, y) => x >= 88 && x < 224 && y >= 192 && (y < 204 || x < 98 || x >= 214) ? dark : wall),
    frame((x, y) => x >= 50 && x < 220 && y >= 211 ? dark : wall, 500),
  ];
  const slots = scene.map(image => ({ image, quad: full }));
  const { furniture, openings } = detectScene(room, slots);
  assert.deepEqual(openings, []);
  assert.deepEqual(furniture.map(f => f.kind), ['sofa', 'cabinet', 'table', 'bed']);
  assert.deepEqual(furniture.map(f => f.wall), [0, 1, 2, 3]);
  assert.deepEqual(furniture.map(f => f.depth), [.88, .45, .8, 2]);
  assert.deepEqual(Object.keys(furniture[0]).sort(), ['color', 'depth', 'height', 'kind', 'wall', 'width', 'x']);
  close(furniture[0].x, 1.85); close(furniture[0].height, .87); close(furniture[0].width, 2.2);
  assert.equal(furniture[0].color, '#2c5b7c');
  assert.deepEqual(detectScene(room, slots).furniture, furniture);
});

test('only guided unmarked photos allow the near-frontal fallback, with visible floor and ceiling', () => {
  const pixels = frame((x, y) => y < 35 ? sky : y >= 305 ? dark :
    x >= 125 && x < 300 && y >= 220 ? [67, 93, 93] : wall, 400, 340);
  const image = { width: pixels.width, height: pixels.height, getContext: () => ({ getImageData: () => pixels }) };
  const slot = { image, quad: [] };
  assert.deepEqual(detectScene(room, [slot]).furniture, []);
  const proposal = detectScene(room, [{ ...slot, guided: true }]);
  assert.equal(proposal.furniture.length, 1);
  close(proposal.furniture[0].height, .85);
  close(proposal.furniture[0].width, 1.75);
  assert.equal(proposal.stucco, false);
});

test('ceiling colour resists a central light and only repeated perimeter relief suggests stucco', () => {
  function ceiling(bands) {
    return frame((x, y) => Math.hypot(x - 200, y - 135) < 36 ? [255, 255, 255] :
      x < 15 || (bands && x >= 22 && x < 28) ? [171, 168, 155] : [228, 223, 215]);
  }
  const plain = detectScene(room, [], { image: ceiling(false) });
  assert.equal(plain.ceiling, '#e4dfd7');
  assert.equal(plain.stucco, false);
  assert.equal(detectScene(room, [], ceiling(true)).stucco, true);
  assert.equal(detectScene(room, [{ image: frame((x, y) => y < 6 || y >= 12 && y < 18 ? sky : wall), quad: full }]).stucco, true);
});

test('a tilted cornice is distinct from a single seam and a large central fitting', () => {
  const ceiling = relief => frame((x, y) => {
    if (Math.hypot(x / 400 - .5, y / 270 - .5) < .25) return dark;
    const edge = y - .055 * x;
    return edge < 8 || (relief && edge >= 14 && edge < 20) ? dark : wall;
  });
  const scan = detectScene(room, [], ceiling(true));
  assert.equal(scan.ceiling, '#a49f98');
  assert.equal(scan.stucco, true);
  assert.equal(detectScene(room, [], ceiling(false)).stucco, false);
});

test('the optional floor photo supplies only its colour and never alters ceiling or geometry', () => {
  const floor = frame((x, y) => x < 82 || y > 225 || y % 30 < 4 ? dark : [191, 131, 80]);
  const before = detectScene(room);
  assert.deepEqual(detectScene(room, [], null, floor), { ...before, floor: '#bf8350' });
  for (const invalid of [frame(() => [0,0,0]), frame(() => [255,255,255]), { width: 3 }])
    assert.deepEqual(detectScene(room, [], null, invalid), before);
});

test('abstains on posters, small belongings, slow shadows, blank frames and incomplete or duplicate shots', () => {
  const expected = { openings: [], furniture: [], stucco: false, ceiling: room.ceiling };
  const image = frame((x, y) => x > 95 && x < 210 && y > 64 && y < 167 ||
    x > 240 && x < 268 && y > 247 ? dark : wall);
  const shadow = frame((x, y) => wall.map(v => v - 80 * Math.exp(-(((x - 190) / 75) ** 2 + ((y - 260) / 90) ** 2))));
  const candidate = frame((x, y) => x > 70 && x < 295 && y > 183 ? dark : wall);
  const photos = [image, shadow, frame(() => wall), frame(() => sky), candidate].map(image => ({ image, quad: full }));
  assert.deepEqual(detectScene(room, photos), expected);
  assert.deepEqual(detectScene(room, [
    { image: candidate, quad: full, duplicate: true },
    { image: candidate, quad: full.slice(0, 3), guided: true },
    { image: candidate, quad: [...full].reverse(), guided: true },
    { image: candidate, quad: full, analysis: { flags: ['dark'] } },
  ]), expected);
  assert.deepEqual(detectScene(room), expected);
});
