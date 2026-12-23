// Normalized grayscale patches, without full photos or filenames. Positions
// are fractions of a cylindrical image. No EXIF or lens metadata required.
function correlation(a, b) {
  let dot = 0;
  for (let k = 0; k < 81; k++) dot += a.patch[k] * b.patch[k];
  return dot;
}

export function describeView(image) {
  const { width, height, data } = image ?? {};
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 24 || height < 24 ||
      data?.length !== width * height * 4) return [];
  const scale = Math.min(1, 240 / Math.max(width, height));
  const w = Math.round(width * scale), h = Math.round(height * scale);
  if (Math.min(w, h) < 24) return [];
  const gray = new Float32Array(w * h), blur = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const bottom = Math.floor((y + 1) * height / h), end = Math.floor((x + 1) * width / w);
      let value = 0, count = 0;
      for (let v = Math.floor(y * height / h); v < bottom; v++) {
        for (let u = Math.floor(x * width / w); u < end; u++) {
          const i = 4 * (v * width + u);
          value += data[i + 3] < 128 ? 128 : (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
          count++;
        }
      }
      gray[y * w + x] = value / count;
    }
  }
  // Approximate a 75° horizontal lens. A rightward pan then translates
  // features to the left even near the foreshortened edges of the image.
  const curved = new Float32Array(w * h);
  for (let x = 0; x < w; x++) {
    const theta = ((x + .5) / w - .5) * 1.3;
    const u = (.5 + Math.tan(theta) / (2 * Math.tan(.65))) * w - .5;
    const a = Math.floor(u), fx = u - a, cos = Math.cos(theta);
    for (let y = 0; y < h; y++) {
      const v = Math.max(0, Math.min(h - 1.0001, (.5 + ((y + .5) / h - .5) / cos) * h - .5));
      const b = Math.floor(v), fy = v - b, i = b * w + a;
      curved[y * w + x] = (gray[i] * (1 - fx) + gray[i + 1] * fx) * (1 - fy) +
        (gray[i + w] * (1 - fx) + gray[i + w + 1] * fx) * fy;
    }
  }
  gray.set(curved);
  for (let i = w + 1; i < gray.length - w - 1; i++) {
    blur[i] = (gray[i] * 4 + (gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w]) * 2 +
      gray[i - w - 1] + gray[i - w + 1] + gray[i + w - 1] + gray[i + w + 1]) / 16;
  }

  // A corner needs significant variation along both axes of its local
  // structure tensor. A straight ceiling seam cannot establish displacement.
  const response = new Float32Array(w * h), peaks = [];
  for (let y = 9; y < h - 9; y++) {
    for (let x = 9; x < w - 9; x++) {
      let xx = 0, xy = 0, yy = 0;
      const i = y * w + x;
      for (let v = i - w; v <= i + w; v += w) {
        for (let j = v - 1; j <= v + 1; j++) {
          const dx = blur[j + 1] - blur[j - 1], dy = blur[j + w] - blur[j - w];
          xx += dx * dx;
          yy += dy * dy;
          xy += dx * dy;
        }
      }
      const trace = xx + yy;
      const score = trace ? (xx * yy - xy * xy) / trace : 0;
      if (score > 240 && score > .045 * trace) response[i] = score;
    }
  }
  for (let i = 0; i < response.length; i++) {
    const s = response[i];
    if (s && s >= response[i - 1] && s >= response[i + 1] && s >= response[i - w] && s >= response[i + w])
      peaks.push(i);
  }
  peaks.sort((a, b) => response[b] - response[a]);
  const points = [];
  for (const i of peaks) {
    const x = i % w, y = Math.floor(i / w);
    if (points.some(p => (p.x * w - x) ** 2 + (p.y * h - y) ** 2 < 25)) continue;
    // Normalized patch correlation tolerates exposure and contrast changes.
    const patch = new Float32Array(81);
    let sum = 0, n = 0, length = 0;
    for (let row = i - w * 8; row <= i + w * 8; row += w * 2) {
      for (let j = row - 8; j <= row + 8; j += 2) sum += patch[n++] = blur[j];
    }
    for (let j = 0; j < n; j++) length += (patch[j] -= sum / n) ** 2;
    if (length < n * 36) continue;
    const norm = 1 / Math.sqrt(length);
    for (let j = 0; j < n; j++) patch[j] *= norm;
    points.push({ x: x / w, y: y / h, patch });
    if (points.length === 140) break;
  }
  // Repeated tiles can produce a very confident but false translation.
  let repeated = 0;
  for (const p of points) {
    let copies = 0;
    for (const q of points) {
      if (p !== q && correlation(p, q) > .88 && ++copies === 2) {
        repeated++;
        break;
      }
    }
  }
  return repeated > .68 * points.length ? [] : points;
}

function nearest(match, d, index) {
  if (d < match.best) {
    match.second = match.best;
    match.best = d;
    match.index = index;
  } else if (d < match.second) match.second = d;
}

export function overlap(left, right) {
  if (!left?.length || !right?.length || left === right) return 0;
  const empty = () => ({ best: .28, second: .28, index: -1 });
  const a = left.map(empty), b = right.map(empty);
  for (let i = 0; i < left.length; i++) {
    for (let j = 0; j < right.length; j++) {
      const l = left[i], r = right[j];
      if (Math.abs(l.y - r.y) > .21) continue;
      const d = Math.max(0, 1 - correlation(l, r));
      nearest(a[i], d, j);
      nearest(b[j], d, i);
    }
  }

  // Match in both directions, requiring a clear margin over alternatives.
  // Search all horizontal shifts first so duplicates cannot vote for a turn.
  const pairs = [];
  for (const [i, match] of a.entries()) {
    const j = match.index;
    if (j < 0 || b[j].index !== i || match.best >= .56 * Math.min(match.second, b[j].second)) continue;
    pairs.push({ x: left[i].x, y: left[i].y, dx: left[i].x - right[j].x, dy: left[i].y - right[j].y });
  }
  // Fit translation plus a small set of possible zoom factors. At least
  // four matches in separated patches must agree, without a competing fit.
  if (pairs.filter(p => p.dx > .08).length < 4) return 0;
  let best = 0, bx = 0, by = 0, rival = 0;
  for (const p of pairs) {
    for (const scale of [0, .12, -.12, .28, -.35, .4]) {
      const group = pairs.filter(q => Math.abs(q.dx - p.dx - scale * (q.x - p.x)) < .027 &&
        Math.abs(q.dy - p.dy - scale * (q.y - p.y)) < .03);
      if (group.length < 4 || !group.some(q => Math.abs(p.x - q.x) + Math.abs(p.y - q.y) > .085)) continue;
      const x = p.dx - scale * (p.x - .5), y = p.dy - scale * (p.y - .5);
      if (Math.abs(y) > .14) continue;
      const separate = Math.abs(x - bx) > .12 || Math.abs(y - by) > .12;
      if (group.length > best) {
        if (separate) rival = best;
        best = group.length;
        bx = x;
        by = y;
      } else if (separate) rival = Math.max(rival, group.length);
    }
  }
  if (best < 4 || bx < .1 || rival >= best * .85 || best * 8 < pairs.length) return 0;
  return Math.min(1, (best - 1) / (5 + .4 * (pairs.length - best) + .5 * rival));
}
