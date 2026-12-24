import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzePhoto, estimateRoom, isDuplicate, parseDimensions, rectifyPhoto, suggestOpening,
} from '../room-lab/measure.mjs';

function frame(draw, width = 320, height = 200) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = draw((x + .5) / width, (y + .5) / height);
      data.set([...color, 255], 4 * (y * width + x));
    }
  }
  return { data, width, height };
}
const wall = [[.1, .2], [.9, .2], [.9, .8], [.1, .8]];
const front = frame((x, y) => y < .2 ? [220, 220, 220] :
  y > .8 ? [121, 92, 75] :
  x > .35 && x < .55 && y > .3 && y < .6 ? [248, 248, 249] : [162, 153, 143]);

test('Room Lab extracts written measurements without guessing unknown units', () => {
  const expected = { width: 4.5, depth: 5, height: 2.7 };
  for (const text of [
    'Mein Zimmer ist ca. 4,5 x 5 x 2,7 m groß.',
    '450 cm breit 5 m lang 2,70 m hoch',
    '450 × 500 × 270 cm',
    '4500mm * 500cm * 2.7m',
    '4,5 Meter auf 5 m, Deckenhöhe 270 cm',
    '4,5 × 5 m Decke 2,7 m',
    '4,5 × 5 m Höhe 270cm',
    'Breite: ca. 4,5 m, Tiefe 5 Meter, Höhe 2,7',
    '4.5m wide, 5 metres deep and 2.7m high',
    '4.5 by 5 with a ceiling height of 2.7m',
    'Breedte 4,5 m, lengte ongeveer 5 meter, plafondhoogte is 270 cm',
    '4,5 bij 5, 270 cm hoog',
    'Door 90 x 205 cm; room 4.5x5x2.7m',
  ]) assert.deepEqual(parseDimensions(text), expected, text);
  assert.deepEqual(parseDimensions('3 doors, 4 walls, 25m², 2026'), {});
  assert.deepEqual(parseDimensions('width 12 ft, depth 15 ft'), {});
  assert.deepEqual(parseDimensions('Breite: -4m, Höhe 55 cm, Tiefe: 35m'), {});
  assert.deepEqual(parseDimensions('2.5 high'), { height: 2.5 });
  assert.deepEqual(parseDimensions('4m x 6m'), { width: 4, depth: 6 });
});

test('Room Lab samples wall, floor and ceiling independently of a bright object', () => {
  for (const photo of [analyzePhoto(front), analyzePhoto(front, wall)]) {
    assert.equal(photo.ceiling, '#dcdcdc');
    assert.equal(photo.wall, '#a2998f');
    assert.equal(photo.floor, '#795c4b');
    assert.deepEqual(photo.flags, []);
  }
  assert.equal(analyzePhoto(front).aspect, null);
});

test('Room Lab flags image quality, duplicates and invalid marks without guessing dimensions', () => {
  const dark = analyzePhoto(frame(() => [10, 10, 10]));
  const bright = analyzePhoto(frame(() => [252, 252, 252]));
  const blurred = analyzePhoto(frame(x => [x * 255, x * 255, x * 255]));
  assert.deepEqual(dark.flags, ['dark', 'flat']);
  assert.deepEqual(bright.flags, ['bright', 'flat']);
  assert.ok(blurred.flags.includes('blurry'));
  assert.equal(isDuplicate(analyzePhoto(front), analyzePhoto(front, wall)), true);
  assert.equal(isDuplicate(dark, bright), false);
  assert.equal(isDuplicate(null, dark), false);
  assert.throws(() => analyzePhoto({ ...front, data: [] }), /RGBA/);
  for (const invalid of [[wall[0]], [...wall].reverse(), [wall[0], wall[0], wall[2], wall[3]],
    [[0, 0], [1, 0], [1, .7], [0, 1]]]) {
    const result = analyzePhoto(front, invalid);
    assert.equal(result.aspect, null);
    assert.ok(result.flags.includes('invalid-quad'));
    assert.equal(rectifyPhoto(front, invalid), null);
    assert.equal(suggestOpening(front, invalid), null);
  }
});

test('Room Lab rectifies only the marked wall, keeps orientation and caps texture size', () => {
  const gradient = frame((x, y) => [x * 255, y * 255, 128]);
  const { width, height, data } = rectifyPhoto(gradient, wall);
  assert.deepEqual([width, height], [256, 120]);
  assert.ok(data instanceof Uint8ClampedArray);
  assert.equal(data.length, width * height * 4);
  assert.deepEqual(data.slice(0, 4), gradient.data.slice((40 * 320 + 32) * 4, (40 * 320 + 33) * 4));
  assert.deepEqual(data.slice(-4), gradient.data.slice((159 * 320 + 287) * 4, (159 * 320 + 288) * 4));
  const large = { width: 1280, height: 320, data: new Uint8ClampedArray(1280 * 320 * 4).fill(255) };
  const capped = rectifyPhoto(large, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  assert.deepEqual([capped.width, capped.height], [1024, 256]);
  assert.ok(capped.data.every(c => c === 255));
  assert.equal(rectifyPhoto(null, wall), null);
});

test('Room Lab recovers ratios under a known perspective and scales against a measurement', () => {
  // A 4 × 2.5 m wall rotated about two axes and projected by a pinhole camera.
  const a = .44, b = .28;
  const quad = [[-2, -1.25], [2, -1.25], [2, 1.25], [-2, 1.25]].map(([x, y]) => {
    const X = Math.cos(a) * x + Math.sin(a) * Math.sin(b) * y;
    const Y = Math.cos(b) * y;
    const Z = 5 - Math.sin(a) * x + Math.cos(a) * Math.sin(b) * y;
    return [.5 + 230 * X / (320 * Z), .5 + 230 * Y / (200 * Z)];
  });
  const view = analyzePhoto(front, quad);
  assert.ok(Math.abs(view.aspect - 1.6) < 1e-6);
  const texture = rectifyPhoto(frame((x, y) => [x * 255, y * 255, 0]), quad);
  assert.ok(Math.abs(texture.width / texture.height - 1.6) < .02);
  const centre = 4 * (Math.floor(texture.height / 2) * texture.width + Math.floor(texture.width / 2));
  assert.ok(Math.abs(texture.data[centre] - 127.5) <= 2);
  assert.ok(Math.abs(texture.data[centre + 1] - 127.5) <= 2);
  const other = analyzePhoto(front, wall);
  const room = estimateRoom([view, null, null, other], { width: 4 });
  assert.equal(room.height, 2.5);
  assert.equal(room.depth, 5.33);
  assert.deepEqual(room.sources, { width: 'entered', height: 'photo', depth: 'photo' });
  assert.equal(estimateRoom([view], { height: 2.5 }).width, 4);
  assert.equal(estimateRoom([view], { height: 2.5, width: 6 }).width, 6);
});

test('Room Lab labels assumed values and excludes corner views from geometry', () => {
  const marked = analyzePhoto(front, wall);
  const room = estimateRoom([null, null, null, null, marked], { width: NaN, depth: 37, height: 0 });
  assert.deepEqual([room.width, room.depth, room.height], [4.5, 5.5, 2.7]);
  assert.deepEqual(room.sources, { width: 'default', depth: 'default', height: 'default' });
  assert.equal(room.walls.length, 4);
  assert.ok(!room.walls.includes(marked.wall));
  assert.equal(room.floor, marked.floor);
  assert.equal(room.ceiling, marked.ceiling);
  assert.equal(estimateRoom([marked, null, { ...marked, aspect: 1 }]).sources.width, 'default');
});

test('Room Lab opening hints use marked wall coordinates and reject ambiguous shapes', () => {
  const hint = suggestOpening(front, wall);
  assert.equal(hint.kind, 'window');
  assert.ok(Math.abs(hint.x - .3125) <= .013);
  assert.ok(Math.abs(hint.width - .25) <= .013);
  assert.ok(Math.abs(hint.height - .5) <= .013);
  const door = frame((x, y) => x > .2 && x < .33 && y > .35 && y < .81 ? [40, 40, 40] : [145, 145, 145]);
  const doorway = suggestOpening(door, wall);
  assert.equal(doorway.kind, 'door');
  assert.equal(doorway.y + doorway.height, 1);
  const pair = frame((x, y) => y > .3 && y < .6 && ((x > .2 && x < .4) ||
    (x > .5 && x < .7)) ? [245, 245, 245] : [135, 135, 135]);
  assert.equal(suggestOpening(pair, wall), null);
  assert.equal(suggestOpening(front, null), null);
});

test('reopening a measured room retains millimetres at its boundaries',()=>{
  const sizes={width:4.004,depth:3.895,height:2.776};
  const room=estimateRoom([],sizes);
  for (const key of Object.keys(sizes)) assert.equal(room[key],sizes[key]);
});
