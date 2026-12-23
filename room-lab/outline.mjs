// Look for the junction of ceiling, wall and floor. Keep all geometry in a
// bounded working grid and sample RGB contrast so equal-luma paint still counts.
const { abs, max, min, round } = Math;
const clamp = x => min(1, max(0, x));

function edges({ width, height, data }, w, h) {
  const size = w * h, rgb = new Uint8Array(size * 3);
  const sx = width / w, sy = height / h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = round(y * sy); yy < round((y + 1) * sy); yy++) {
        for (let xx = round(x * sx); xx < round((x + 1) * sx); xx++) {
          const j = (yy * width + xx) * 4;
          if (data[j + 3] < 128) continue;
          r += data[j]; g += data[j + 1]; b += data[j + 2]; n++;
        }
      }
      rgb[i] = round(r / n); rgb[i + 1] = round(g / n); rgb[i + 2] = round(b / n);
    }
  }
  function contrast(step) {
    const raw = new Float32Array(size), out = new Float32Array(size);
    for (let i = step; i < size; i++) {
      const a = i * 3, b = a - step * 3;
      raw[i] = max(abs(rgb[a] - rgb[b]), abs(rgb[a + 1] - rgb[b + 1]), abs(rgb[a + 2] - rgb[b + 2]));
    }
    for (let i = 2 * step; i < size - 2 * step; i++) {
      const peak = max(raw[i - step], raw[i], raw[i + step]);
      const texture = min(raw[i - 2 * step], raw[i + 2 * step]);
      out[i] = clamp((peak - 2) / 16) * clamp(1.35 - texture / 18) * (raw[i] + .23 * peak) / (peak * 1.23 || 1);
      // Floorboards can have a sharper seam than the actual floor. Favour
      // a material transition across the edge over a thin painted line.
      if (step === w && i > size / 2) {
        const a = 3 * (i - 2 * step), b = 3 * (i + step);
        const gap = max(abs(rgb[a] - rgb[b]), abs(rgb[a + 1] - rgb[b + 1]), abs(rgb[a + 2] - rgb[b + 2]));
        out[i] *= .58 + .42 * clamp(gap / 38);
      }
    }
    return out;
  }
  return [contrast(w), contrast(1)];
}

export function detectOutline(image) {
  const { width, height, data } = image ?? {};
  const empty = { quad: null, front: 0, corner: 0, seam: .5 };
  if (!Number.isInteger(width) || !Number.isInteger(height) || min(width, height) < 48 ||
      data?.length !== width * height * 4) return empty;
  const scale = min(1, 320 / max(width, height));
  const w = round(width * scale), h = round(height * scale);
  if (min(w, h) < 64) return empty;
  const [horizontal, vertical] = edges(image, w, h);

  // A wall has two roughly horizontal seams that continue across the image.
  // Score their weakest third too. A bright picture or window usually occupies
  // only one or two of the thirds.
  function boundary(bottom) {
    let best = { rank: 0, score: 0, y: 0, slope: 0 };
    const span = w * .62;
    for (let offset = 0; offset < h * .38; offset++) {
      const y = bottom ? h - 4 - offset : 4 + offset;
      for (let d = -round(span * .12); d <= span * .12; d++) {
        let total = 0, weakest = 1;
        for (let k = -1; k <= 1; k++) {
          let sum = 0;
          for (let j = 0; j < 16; j++) {
            const t = (k * 16 + j - 7.5) / 48;
            const row = round(y + d * t);
            if (row > 1 && row < h - 1) sum += horizontal[row * w + round(w / 2 + span * t)];
          }
          total += sum / 48;
          weakest = min(weakest, sum / 16);
        }
        const score = .7 * total + .3 * weakest;
        const rank = score - .22 * offset / h - .0005 * abs(d);
        const trim = bottom && y < best.y && best.y - y < h * .04;
        if (rank > best.rank + (trim ? .09 : 0)) best = { rank, score, y, slope: d / span };
      }
    }
    // Fit the edge centre within the winning band to reduce rounding errors.
    let total = 0, moment = 0, weight = 0;
    for (let j = 0; j < 80; j++) {
      const t = (j - 39.5) / 80, x = round(w / 2 + span * t);
      const y = best.y + best.slope * span * t;
      for (let row = round(y) - 1; row <= round(y) + 1; row++) {
        const v = horizontal[row * w + x] ** 2;
        if (!v) continue;
        total += (row - y) * v;
        moment += (row - y) * v * t;
        weight += v;
      }
    }
    if (weight > 10) {
      best.y += total / weight;
      best.slope += 12 * moment / (span * weight);
    }
    return best;
  }
  function upright(x, y, x2, y2) {
    let total = 0;
    for (let j = 0; j < 32; j++) {
      const t = .05 + .9 * (j + .5) / 32;
      total += vertical[round(y + (y2 - y) * t) * w + round(x + (x2 - x) * t)];
    }
    return total / 32;
  }

  // At a true junction the adjoining ceiling rises and the floor falls away
  // from the wall. Search for a straight branch from the proposed junction.
  function branch(x, y, dir, sign, far) {
    const len = min(dir > 0 ? w - x - 2 : x - 2, w * (far ? .32 : .22));
    if (len < 7) return 0;
    let best = 0;
    const steps = min(30, round(len));
    const limit = min(far ? len * .65 : len * 1.6, (sign > 0 ? h - y : y) * 1.2);
    for (let dy = max(4, round(len * (far ? .075 : .14))); dy <= limit; dy++) {
      let sum = 0;
      for (let j = 0; j < steps; j++) {
        const t = (j + 1) / steps;
        const row = round(y + sign * dy * t);
        if (row <= 1 || row >= h - 1) break;
        sum += horizontal[row * w + round(x + dir * len * t)];
      }
      best = max(best, sum / steps);
    }
    return best;
  }

  const top = boundary(false), bottom = boundary(true);
  function side(dir) {
    const options = [];
    for (let i = round(w * .035); i < w * .32; i++) {
      const x = dir < 0 ? i : w - i;
      const a = top.y + (x - w / 2) * top.slope, b = bottom.y + (x - w / 2) * bottom.slope;
      if (a < 3 || b > h - 3) continue;
      options.push({ x, a, b, up: branch(x, a, dir, -1), down: branch(x, b, dir, 1) });
    }
    let best = { score: 0 };
    for (const p of options) {
      for (const q of options) {
        if (abs(p.x - q.x) > .09 * (q.b - p.a)) continue;
        const v = upright(p.x, p.a, q.x, q.b);
        const lean = abs(q.x - p.x + (top.slope + bottom.slope) * .5 * (q.b - p.a));
        const score = .37 * p.up + .37 * q.down + .26 * v - .019 * lean;
        if (score > best.score) best = { score, start: [p.x / w, p.a / h], end: [q.x / w, q.b / h] };
      }
    }
    return best;
  }
  const left = side(-1), right = side(1);
  const support = min(top.score, bottom.score, left.score, right.score);
  const average = (top.score + bottom.score + left.score + right.score) / 4;
  const front = clamp(.65 * support + .65 * average - .05);
  const quad = front >= .65 && support >= .35 ? [left.start, right.start, right.end, left.end] : null;
  if (quad) return { quad, front, corner: 0, seam: .5 };

  // In a corner view two V-shaped boundaries must meet the same upright.
  const peaks = [];
  for (let x = round(.25 * w); x <= .75 * w; x++) {
    const score = upright(x, h * .39, x, h * .61);
    if (score > .15) peaks.push({ x, score });
  }
  peaks.sort((a, b) => b.score - a.score);
  let corner = 0, seam = .5;
  const tried = [];
  for (const { x, score } of [...peaks, { x: round(w / 2), score: 0 }]) {
    if (tried.some(t => abs(x - t) < 5)) continue;
    tried.push(x);
    let sum = 0, weakest = 1;
    for (const sign of [-1, 1]) {
      let best = 0;
      for (let offset = round(h * .12); offset < h * .46; offset++) {
        const y = sign > 0 ? h - offset : offset;
        const a = branch(x, y, -1, sign, true), b = branch(x, y, 1, sign, true);
        best = max(best, .5 * min(a, b) + .25 * (a + b));
      }
      sum += best;
      weakest = min(weakest, best);
    }
    const value = clamp(.37 * sum + .32 * weakest + .2 * score - .1);
    if (value > corner) { corner = value; seam = x / w; }
    if (tried.length === 4 || corner > .87) break;
  }
  return { quad: null, front, corner, seam: corner > .4 ? seam : .5 };
}
