// This module only processes downsampled RGBA data on the device. It never
// reads EXIF or sends the photos, text, or duplicate-check signatures anywhere.
const defaults = { width: 4.5, depth: 5.5, height: 2.7 };
const paint = { wall: '#d8d1c5', floor: '#9a7958', ceiling: '#edeae2' };
const valid = (key, n) => Number.isFinite(n) &&
  (key === 'height' ? n >= 2 && n <= 6 : n >= 1.5 && n <= 30);
const round = n => Math.round(n * 100) / 100;
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
};

// Parse only explicit room measurements. Incidental numbers (door counts,
// years, floor area) must not silently become wall lengths.
export function parseDimensions(text) {
  let input = String(text ?? '').slice(0, 2048).toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ')
    .replace(/(\d),(\d)/g, '$1.$2');
  const out = {};
  const value = '(\\d+(?:\\.\\d+)?)\\s*(zentimeter|centimeters?|millimeters?|met(?:er|re)s?|cm|mm|m)?';
  const join = '\\s*(?:x|×|\\*|mal|auf|by|bij)\\s*';
  const units = (n, unit) => Number(n) /
    (/^(?:z|ce|cm)/.test(unit) ? 100 : /^(?:mm|mill)/.test(unit) ? 1000 : 1);
  function put(key, n) {
    if (valid(key, n) && out[key] === undefined) out[key] = round(n);
  }
  const labels = {
    width: 'raumbreite|breite|breit|width|wide|breedte|breed|b|w',
    depth: 'raumtiefe|tiefe|tief|lange|laenge|lang|length|depth|long|deep|diepte|diep|lengte|t|l|d',
    height: 'deckenhohe|deckenhoehe|decke|raumhohe|raumhoehe|hohe|hoehe|hoch|height|ceiling|tall|high|plafondhoogte|plafond|hoogte|hoog|h',
  };
  const label = '(' + Object.values(labels).join('|') + ')\\b';
  const keyOf = name => Object.keys(labels).find(key => labels[key].split('|').includes(name));
  const end = '(?![\\da-z²]|\\.\\d|\\s*(?:ft\\b|inch|feet|foot|in\\b|[\\x27"′″]))';
  const sequence = new RegExp('(?:^|[^a-z0-9.,+\\-])' + value + join + value + '(?:' + join + value + ')?' + end, 'g');
  for (const group of input.matchAll(sequence)) {
    const commonUnit = group[5] ? group[6] : group[4];
    const width = units(group[1], group[2] || commonUnit);
    const depth = units(group[3], group[4] || commonUnit);
    if (!valid('width', width) || !valid('depth', depth)) continue;
    put('width', width);
    put('depth', depth);
    put('height', units(group[5], group[6]));
    input = input.replace(group[0], ' ');
    break;
  }
  const separator = '\\s*(?:[:=~]|is\\b|ist\\b|von\\b|of\\b)?\\s*(?:ca\\.?|circa|etwa|um|ungefahr|ongeveer|about|approx\\.?|around|~)?\\s*';
  const named = new RegExp('\\b' + label + separator + value + end + '|(?:^|[^a-z0-9.,+\\-])' + value + '\\s*' + label, 'g');
  for (const m of input.matchAll(named)) {
    if (m[1]) put(keyOf(m[1]), units(m[2], m[3]));
    else put(keyOf(m[6]), units(m[4], m[5]));
  }
  return out;
}

// Map a unit rectangle to the marked wall. All input points are normalised
// clockwise [x,y], starting at top left. The principal point is assumed to be
// the image centre, so a cropped photo or very wide lens can bias the ratio.
function wallPlane(quad, width, height) {
  if (!Array.isArray(quad) || quad.length !== 4 || ![...quad].every(p =>
    Array.isArray(p) && p.length === 2 && [...p].every(n => Number.isFinite(n) && n >= 0 && n <= 1))) return null;
  const [a, b, c, d] = quad;
  if (a[0] >= b[0] || d[0] >= c[0] || a[1] >= d[1] || b[1] >= c[1]) return null;
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
  const cross = (p, q) => p[0] * q[1] - p[1] * q[0];
  const edges = quad.map((p, i) => sub(quad[(i + 1) % 4], p));
  if (edges.some((edge, i) => cross(edge, edges[(i + 1) % 4]) < .02)) return null;
  const u = sub(b, c), v = sub(d, c), delta = sub(sub(a, d), u);
  const g = cross(delta, v) / cross(u, v), h = cross(u, delta) / cross(u, v);
  const [ux, uy] = b.map((n, i) => n * (1 + g) - a[i]);
  const [vx, vy] = d.map((n, i) => n * (1 + h) - a[i]);
  const map = (x, y) => {
    const z = 1 + x * g + y * h;
    return [(x * ux + y * vx + a[0]) / z, (x * uy + y * vy + a[1]) / z];
  };

  // Orthogonal wall axes imply U·V + f²gh = 0 in centred pixel coordinates.
  // When one vanishing point is at infinity the focal length is ambiguous.
  // Only accept the near-frontal approximation for small perspective changes.
  const U = [(ux - g / 2) * width, (uy - g / 2) * height];
  const V = [(vx - h / 2) * width, (vy - h / 2) * height];
  const dot = U[0] * V[0] + U[1] * V[1];
  const scale = Math.max(width, height);
  let focal = Math.sqrt(-dot / (g * h));
  if (!(focal >= .35 * scale && focal <= 2.4 * scale)) {
    if (Math.max(Math.abs(g), Math.abs(h)) > .12 ||
        Math.abs(dot) > .09 * Math.hypot(...U) * Math.hypot(...V)) return { map, aspect: null };
    focal = .75 * scale;
  }
  const ratio = Math.hypot(...U, g * focal) / Math.hypot(...V, h * focal);
  return { map, aspect: ratio >= .25 && ratio <= 15 ? ratio : null };
}

function checkImage({ width, height, data }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 8 || height < 8 ||
      data?.length !== width * height * 4) throw new RangeError('Expected RGBA pixels at least 8 × 8.');
}

// Inverse sampling keeps every output texel filled, even at oblique angles.
// The marked quadrilateral is the whole wall, with the upper left texel first.
export function rectifyPhoto(image, quad) {
  try { checkImage(image); } catch { return null; }
  const { width: w, height: h, data: source } = image;
  const plane = wallPlane(quad, w, h);
  if (!plane?.aspect) return null;
  const length = (a, b) => Math.hypot((a[0] - b[0]) * w, (a[1] - b[1]) * h);
  const [a, b, c, d] = quad;
  const widthPx = (length(a, b) + length(d, c)) / 2;
  const heightPx = (length(a, d) + length(b, c)) / 2;
  const scale = Math.min(1024, heightPx, Math.min(1024, widthPx) / plane.aspect);
  const width = Math.max(1, Math.round(scale * plane.aspect));
  const height = Math.max(1, Math.round(scale));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [u, v] = plane.map((x + .5) / width, (y + .5) / height);
      const px = Math.min(w - 1, Math.max(0, u * w - .5));
      const py = Math.min(h - 1, Math.max(0, v * h - .5));
      const x0 = Math.floor(px), y0 = Math.floor(py);
      const fx = px - x0, fy = py - y0;
      const src = (y0 * w + x0) * 4;
      const right = x0 < w - 1 ? 4 : 0;
      const down = y0 < h - 1 ? 4 * w : 0;
      const dest = (y * width + x) * 4;
      for (let i = 0; i < 4; i++) {
        const top = source[src + i] * (1 - fx) + source[src + i + right] * fx;
        const bottom = source[src + i + down] * (1 - fx) + source[src + i + down + right] * fx;
        data[dest + i] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return { width, height, data };
}

function pixel({ width, height }, x, y) {
  return 4 * (Math.min(height - 1, Math.max(0, Math.floor(y * height))) * width +
    Math.min(width - 1, Math.max(0, Math.floor(x * width))));
}

const luma = (data, i) => .2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2];
const hex = rgb => '#' + rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('');
const medianColor = colors => hex([1, 3, 5].map(i =>
  median(colors.map(c => parseInt(c.slice(i, i + 2), 16)))));

function sampleSurface(image, plane, surface) {
  const channels = [[], [], []];
  const { data } = image;
  for (let i = 0; i < 32; i++) {
    const u = .1 + .8 * (i + .5) / 32;
    for (let j = 0; j < 20; j++) {
      const v = (j + .5) / 20;
      let point;
      if (surface === 'wall') point = plane ? plane.map(u, .08 + .84 * v) : [u, .25 + .45 * v];
      else {
        const floor = surface === 'floor';
        const [x, y] = plane ? plane.map(u, floor ? 1 : 0) : [u, floor ? .83 : .17];
        const gap = floor ? 1 - y : y;
        if (gap < .025) continue;
        point = [x, y + (floor ? 1 : -1) * gap * (.25 + .65 * v)];
      }
      const p = pixel(image, ...point);
      if (data[p + 3] < 128) continue;
      for (let c = 0; c < 3; c++) channels[c].push(data[p + c]);
    }
  }
  return channels[0].length ? hex(channels.map(median)) : paint[surface];
}

export function analyzePhoto(image, quad) {
  checkImage(image);
  const { width, height, data } = image;
  const plane = wallPlane(quad, width, height);
  const step = Math.ceil(Math.max(width, height) / 512);
  const counts = new Uint32Array(64), sums = new Float64Array(64 * 3);
  let total = 0, squares = 0, edges = 0, count = 0;
  for (let y = step; y < height - step; y += step) {
    for (let x = step; x < width - step; x += step) {
      const i = 4 * (y * width + x);
      if (data[i + 3] < 128) continue;
      const value = luma(data, i);
      const dx = 4 * step, dy = dx * width;
      edges += (4 * value - luma(data, i - dx) - luma(data, i + dx) -
        luma(data, i - dy) - luma(data, i + dy)) ** 2;
      total += value;
      squares += value * value;
      count++;
      const bin = Math.floor(8 * y / height) * 8 + Math.floor(8 * x / width);
      counts[bin]++;
      for (let c = 0; c < 3; c++) sums[bin * 3 + c] += data[i + c];
    }
  }
  if (!count) throw new RangeError('No opaque photo pixels.');
  const brightness = total / count;
  const contrast = Math.sqrt(Math.max(0, squares / count - brightness ** 2));
  const sharpness = Math.sqrt(edges / count);
  const flags = [];
  if (brightness < 45) flags.push('dark');
  if (brightness > 225) flags.push('bright');
  if (contrast < 12) flags.push('flat');
  else if (sharpness < 5) flags.push('blurry');
  if (quad?.length && !plane?.aspect) flags.push('invalid-quad');
  return {
    wall: sampleSurface(image, plane, 'wall'),
    floor: sampleSurface(image, plane, 'floor'),
    ceiling: sampleSurface(image, plane, 'ceiling'),
    brightness: round(brightness), sharpness: round(sharpness), flags,
    signature: Array.from(sums, (sum, i) => Math.round(sum / (counts[Math.floor(i / 3)] || 1))),
    aspect: plane?.aspect ?? null,
  };
}

export function isDuplicate(a, b) {
  if (a?.signature?.length !== 192 || b?.signature?.length !== 192) return false;
  let difference = 0;
  for (let i = 0; i < 192; i++) {
    const delta = Math.abs(a.signature[i] - b.signature[i]);
    if (delta > 16) return false;
    difference += delta;
  }
  return difference / 192 < 3;
}

// Optional, explicitly confirmed hint, never a measurement. Look for an
// isolated bright rectangle, or a dark door-shaped one touching the floor.
// Posters and furniture can have the same silhouette. Abstain on ambiguity.
export function suggestOpening(image, quad) {
  checkImage(image);
  const plane = wallPlane(quad, image.width, image.height);
  if (!plane?.aspect) return null;
  const n = 80;
  const grid = new Uint8Array(n * n);
  for (let i = 0; i < grid.length; i++) {
    const point = plane.map(((i % n) + .5) / n, (Math.floor(i / n) + .5) / n);
    const p = pixel(image, ...point);
    if (image.data[p + 3] < 128) return null;
    grid[i] = luma(image.data, p);
  }
  const middle = median(grid);
  const labels = grid.map(y => y > Math.max(190, middle + 40) ? 1 :
    y < Math.min(115, middle - 45) ? 2 : 0);
  let hint = null;
  for (let i = 0; i < labels.length; i++) {
    const code = labels[i];
    if (!code) continue;
    const region = [i];
    labels[i] = 0;
    let left = n, right = 0, top = n, bottom = 0;
    for (let j = 0; j < region.length; j++) {
      const k = region[j], x = k % n, y = Math.floor(k / n);
      left = Math.min(left, x); right = Math.max(right, x + 1);
      top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
      for (const neighbor of [k - n, k + n, x > 0 ? k - 1 : -1, x < n - 1 ? k + 1 : -1]) {
        if (labels[neighbor] !== code) continue;
        labels[neighbor] = 0;
        region.push(neighbor);
      }
    }
    const w = right - left, h = bottom - top;
    if (left < 2 || right > n - 2 || top < 2 || w < 6 || h < 14 || region.length < .88 * w * h) continue;
    const ratio = plane.aspect * w / h;
    const door = code === 2;
    if (door ? bottom < .97 * n || h < .58 * n || ratio < .27 || ratio > .62
             : bottom > .92 * n || ratio < .4 || ratio > 3.2 || w * h < .035 * n * n) continue;
    if (hint) return null;
    hint = { x: left / n, y: top / n, width: w / n,
      height: ((door ? n : bottom) - top) / n, kind: door ? 'door' : 'window' };
  }
  return hint;
}

export function estimateRoom(orderedAnalysis = [], dimensions = {}) {
  const result = { ...defaults, sources: { width: 'default', depth: 'default', height: 'default' } };
  function assign(key, value, source) {
    if (result.sources[key] === 'default' && valid(key, value)) {
      // Rounding measured dimensions can clip an opening flush with a wall.
      result[key] = source === 'entered' ? value : round(value);
      result.sources[key] = source;
    }
  }
  for (const key of Object.keys(defaults)) assign(key, dimensions[key], 'entered');
  // Only the four wall views determine geometry. Strongly conflicting marks
  // are not averaged into a misleadingly precise estimate.
  const agree = values => values.length && Math.max(...values) / Math.min(...values) < 1.25
    ? median(values) : null;
  const ratios = [0, 1].map(i => agree([orderedAnalysis[i]?.aspect, orderedAnalysis[i + 2]?.aspect]
    .filter(n => Number.isFinite(n) && n > 0)));
  const keys = ['width', 'depth'];
  const heights = keys.map((key, i) => result.sources[key] === 'entered' && ratios[i]
    ? result[key] / ratios[i] : null).filter(n => valid('height', n));
  assign('height', agree(heights), 'photo');
  keys.forEach((key, i) => {
    if (ratios[i]) assign(key, result.height * ratios[i], 'photo');
  });
  const isColor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
  const pick = (photos, surface) => {
    const colors = photos.map(p => p?.[surface]).filter(isColor);
    return colors.length ? medianColor(colors) : paint[surface];
  };
  const fallback = pick(orderedAnalysis.slice(0, 4), 'wall');
  result.walls = Array.from({ length: 4 }, (_, i) =>
    isColor(orderedAnalysis[i]?.wall) ? orderedAnalysis[i].wall : fallback);
  result.floor = pick(orderedAnalysis, 'floor');
  result.ceiling = pick(orderedAnalysis, 'ceiling');
  return result;
}
