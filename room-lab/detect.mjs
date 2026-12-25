import { rectifyPhoto } from './measure.mjs';
import { round, span } from './plan.mjs';

// Keep only a small working grid. The proposal contains metric boxes and
// median colours, never the source image, texture patches or feature vectors.
function grid(photo) {
  const image = photo?.image ?? photo;
  const { width, height } = image ?? {};
  if (!Number.isInteger(width) || !Number.isInteger(height) || Math.min(width, height) < 48) return null;
  let source;
  try {
    source = image.data ?? image.getContext('2d').getImageData(0, 0, width, height).data;
  } catch { return null; }
  if (source.length !== 4 * width * height) return null;
  const scale = Math.min(1, 256 / Math.max(width, height));
  const w = Math.round(width * scale), h = Math.round(height * scale);
  if (Math.min(w, h) < 48) return null;
  const data = new Uint8ClampedArray(4 * w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    let r = 0, g = 0, b = 0, count = 0;
    for (let v = Math.floor(y * height / h); v < Math.floor((y + 1) * height / h); v++) {
      for (let u = Math.floor(x * width / w); u < Math.floor((x + 1) * width / w); u++) {
        const j = 4 * (v * width + u);
        if (source[j + 3] < 128) return null;
        r += source[j]; g += source[j + 1]; b += source[j + 2]; count++;
      }
    }
    data[i] = r / count; data[i + 1] = g / count; data[i + 2] = b / count; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}

const hex = rgb => '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join('');
const light = (data, p) => (data[p] + 2 * data[p + 1] + data[p + 2]) / 4;

function paint(data, indices) {
  return [0, 1, 2].map(channel => {
    const samples = [];
    for (let i = 0; i < indices.length; i += Math.ceil(indices.length / 1024))
      samples.push(data[4 * indices[i] + channel]);
    samples.sort((a, b) => a - b);
    return samples[Math.floor(samples.length / 2)];
  });
}

// Follow repeated highlight/shadow bands across the frame. Search inwards
// per ray so a slightly tilted cornice need not line up on a single row.
function trim({ width: w, height: h, data }, ceiling = false) {
  function bands(start, along, inward, length, limit) {
    let previous, matches = 0;
    for (let j = 0; j < 40; j++) {
      const base = start + Math.floor((.12 + j * .019) * length) * along;
      let last = 0, edge = 0, changes = 0, band;
      for (let row = 1; row < limit; row++) {
        const p = 4 * (base + row * inward);
        const delta = light(data, p) - light(data, p - 4 * inward);
        const sign = delta > 8 ? 1 : delta < -8 ? -1 : 0;
        if (!sign || sign === last) continue;
        changes = row - edge < limit * .45 ? changes + 1 : 1;
        if (changes >= 3) { band = sign * row; break; }
        edge = row; last = sign;
      }
      if (band && previous && Math.abs(band - previous) <= 2) matches++;
      previous = band;
    }
    return matches >= 26;
  }
  return bands(0, 1, w, w, h * (ceiling ? .2 : .13)) || (ceiling && (
    bands(w * (h - 1), 1, -w, w, h * .2) ||
    bands(0, w, 1, h, w * .2) || bands(w - 1, w, -1, h, w * .2)));
}

// For a guided, front-on capture without a recovered quad, allow a little
// floor and ceiling. Require the seam to extend to both sides of the frame.
function seam({ width: w, height: h, data }, bottom) {
  let best = bottom ? h : 0, score = 0;
  for (let i = 1; i < h * .24; i++) {
    const y = bottom ? h - i : i;
    let left = 0, right = 0;
    for (let x = 0; x < w * .22; x++) {
      const a = 4 * (y * w + x), b = 4 * (y * w + w - 1 - x);
      left += Math.min(32, Math.abs(light(data, a) - light(data, a - 4 * w)));
      right += Math.min(32, Math.abs(light(data, b) - light(data, b - 4 * w)));
    }
    const value = Math.min(left, right) / (w * .22);
    if (value > 12 && value > score) { best = y; score = value; }
  }
  return best;
}

function inspect(room, wall, frame, guided, result) {
  const { data, width: w, height: h } = frame;
  const top = guided ? seam(frame, false) : 0;
  const base = guided ? seam(frame, true) : h;
  const length = span(room, wall), rise = base - top;
  if (rise < 40 || w < 48) return;

  // Estimate paint above typical door heads. RGB contrast retains saturated
  // objects against equally bright paint. Adapt the window test to exposure.
  const strip = [];
  for (let y = top + Math.ceil(rise * .07); y < top + rise * .18; y++)
    for (let x = 0; x < w; x++) strip.push(y * w + x);
  const bg = paint(data, strip), level = light(bg, 0);
  const bright = Math.max(138, Math.min(188, level * 1.5), level + 32);
  const mask = new Uint8Array(w * h);
  // Exclude the skirting strip. It can otherwise join unrelated objects,
  // especially after resampling a tilted image.
  const cutoff = base - Math.floor(rise * .048);
  for (let i = top * w; i < cutoff * w; i++) {
    const p = 4 * i;
    const gap = Math.max(Math.abs(data[p] - bg[0]), Math.abs(data[p + 1] - bg[1]), Math.abs(data[p + 2] - bg[2]));
    if (gap > 32) mask[i] = 1;
  }

  // A thin dark mullion can blend to the colour of the wall when reduced
  // next to a bright pane. Reconnect those single-pixel gaps in either axis.
  for (let i = (top + 1) * w; i < (cutoff - 1) * w; i++) {
    if (mask[i] || i % w === 0 || i % w === w - 1) continue;
    for (const step of [1, w]) {
      if (mask[i - step] && mask[i + step] &&
          Math.max(light(data, 4 * (i - step)), light(data, 4 * (i + step))) > bright) mask[i] = 1;
    }
  }

  for (let start = top * w; start < cutoff * w; start++) {
    if (!mask[start]) continue;
    const region = [start];
    mask[start] = 0;
    let l = w, r = 0, t = h, b = 0, lit = 0;
    for (let j = 0; j < region.length; j++) {
      const i = region[j], x = i % w, y = Math.floor(i / w);
      l = Math.min(l, x); r = Math.max(r, x + 1);
      t = Math.min(t, y); b = Math.max(b, y + 1);
      if (light(data, 4 * i) > bright) lit++;
      for (const n of [i - w, i + w, x ? i - 1 : -1, x < w - 1 ? i + 1 : -1]) {
        if (mask[n]) { region.push(n); mask[n] = 0; }
      }
    }
    const dx = r - l, dy = b - t, fill = region.length / (dx * dy);
    if (l < 2 || r > w - 2 || t < top + 2 || dx < 8 || dy < 8 || fill < .14) continue;
    const width = round(length * dx / w), x = round(length * (l + r) / (2 * w));
    const floor = b >= base - .065 * rise;
    const height = round(room.height * ((floor ? base : b) - t) / rise);
    const ratio = width / height;
    if (width < .42 || width > 4.5 || height < .38 || height > 2.9) continue;

    // Reject gradual lighting changes. Most of the top edge must transition
    // sharply from wall paint to foreground, even for an open-legged table.
    let edge = 0;
    for (let i = t * w + l; i < t * w + r; i++) {
      const a = 4 * (i - 2 * w), z = 4 * (i + 2 * w);
      if (Math.max(Math.abs(data[a] - data[z]), Math.abs(data[a + 1] - data[z + 1]),
        Math.abs(data[a + 2] - data[z + 2])) > 25) edge++;
    }
    if (edge < dx * .46) continue;
    const box = { wall, x, width, height };
    if (!floor) {
      if (fill > .78 && lit > .55 * dx * dy && ratio >= .36 && ratio <= 3.2 &&
          height >= .5 && result.openings.length < 12)
        result.openings.push({ ...box, kind: 'window', y: round(room.height * (1 - (t + b - 2 * top) / (2 * rise))) });
      continue;
    }
    if (height >= 1.72 && width >= .6 && width <= 1.35 && ratio >= .26 && ratio <= .64) {
      if (fill > .84 && result.openings.length < 12)
        result.openings.push({ ...box, kind: 'door', y: height / 2 });
      continue;
    }
    if (result.furniture.length >= 12 || width > 3.8 || height > 2.5) continue;
    let kind;
    if (fill < .55 && width >= .7 && height >= .52 && height <= 1.1) {
      const feet = region.filter(i => i >= (b - Math.ceil(dy / 3)) * w);
      if (feet.some(i => i % w < l + dx * .32) && feet.some(i => i % w > r - dx * .32) &&
          !feet.some(i => Math.abs(i % w - (l + r) / 2) < dx * .15)) kind = 'table';
    } else if (fill > .72) {
      if (width >= 1.3 && height <= .65 && ratio >= 2.2) kind = 'bed';
      else if (width >= 1.35 && height <= 1.28 && ratio >= 1.48) kind = 'sofa';
      else if (height >= .65 && ratio < 2.3) kind = 'cabinet';
    }
    // A single wall image cannot measure depth. Use editable type defaults.
    const depth = { sofa: .88, bed: 2, cabinet: .45, table: .8 }[kind];
    if (kind && depth <= span(room, wall + 1))
      result.furniture.push({ ...box, kind, depth, color: hex(paint(data, region)) });
  }
}

export function detectScene(room, photos = [], ceilingPhoto = null, floorPhoto = null) {
  const result = { furniture: [], openings: [], stucco: false, ceiling: room.ceiling ?? '#edeae2' };
  for (const [surface, image] of [['ceiling', ceilingPhoto], ['floor', floorPhoto]]) {
    const frame = grid(image);
    if (!frame) continue;
    const { width, height, data } = frame, center = [];
    // Exclude edge shadows and the central fitting or plaster rosette.
    for (let y = Math.floor(.2 * height); y < .8 * height; y++)
      for (let x = Math.floor(.2 * width); x < .8 * width; x++)
        if (surface === 'floor' || Math.hypot(x / width - .5, y / height - .5) > .18)
          center.push(y * width + x);
    const colour = paint(data, center);
    if (light(colour, 0) > 10 && light(colour, 0) < 254) result[surface] = hex(colour);
    if (surface === 'ceiling') result.stucco = trim(frame, true);
  }
  for (let wall = 0; wall < 4; wall++) {
    const slot = photos[wall];
    if (!slot || slot.duplicate || slot.analysis?.flags?.includes('dark')) continue;
    const guided = slot.guided === true && !slot.quad?.length;
    if (!guided && slot.quad?.length !== 4) continue;
    const pixels = grid(slot);
    if (!pixels) continue;
    const frame = guided ? pixels : rectifyPhoto(pixels, slot.quad);
    if (!frame || Math.min(frame.width, frame.height) < 40) continue;
    result.stucco ||= trim(frame);
    inspect(room, wall, frame, guided, result);
  }
  return result;
}
