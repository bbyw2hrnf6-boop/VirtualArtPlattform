/** Strelitzia nicolai, metre scale, glTF world coordinates (+Y up).
 * Two independent specimens sit on the flat tops of ARCH_Planter. UV on
 * each blade is continuous across the central vein, u=.5, v=0 at the base.
 * The two surfaces share the same triangles. Render the leaves double-sided.
 */
const { cos, sin, PI, hypot } = Math;
const rad = PI / 180;
const up = [0, 1, 0];
const add = (a, b, d = 1) => a.map((v, i) => v + d * b[i]);
const sub = (a, b) => add(a, b, -1);
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
const unit = (v) => {
  const length = hypot(...v);
  return v.map((t) => t / length);
};
const rotate = (a, b, angle) => a.map((v, i) => v * cos(angle) + b[i] * sin(angle));

function vertex(mesh, point, normal, u, v) {
  const idx = mesh.vertices.length / 8;
  mesh.vertices.push(...point, ...normal, u, v);
  return idx;
}

function patch(mesh, a, b, c, d) {
  mesh.indices.push(a, b, c, b, d, c);
}

// Parallel transport keeps a swept stem's highlights continuous through its bend.
function stalk(mesh, path, radii, sides) {
  let axis = [1, 0, 0];
  const base = mesh.vertices.length / 8;
  path.forEach((point, i) => {
    const tangent = unit(sub(path[i + 1] ?? point, path[i - 1] ?? point));
    const across = unit(cross(tangent, axis));
    axis = cross(across, tangent);
    for (let k = 0; k < sides; k++) {
      const normal = rotate(axis, across, (k * 2 * PI) / sides);
      const ix = vertex(mesh, add(point, normal, radii[i]), normal, k / sides, i / (path.length - 1));
      if (i) {
        const next = base + i * sides + ((k + 1) % sides);
        patch(mesh, ix - sides, next - sides, ix, next);
      }
    }
  });
}

// Preserve smooth shading between folds, except at physical tears.
function smooth(mesh) {
  const { indices, vertices } = mesh;
  const p = (i) => vertices.slice(i * 8, i * 8 + 3);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3);
    const v = cross(sub(p(b), p(a)), sub(p(c), p(a)));
    for (const k of [a, b, c]) for (let j = 0; j < 3; j++) vertices[k * 8 + 3 + j] += v[j];
  }
  for (let i = 3; i < vertices.length; i += 8) {
    const n = unit(vertices.slice(i, i + 3));
    for (let j = 0; j < 3; j++) vertices[i + j] = n[j];
  }
}

// Azimuth, petiole rise, petiole reach, blade length/width, pitch from
// vertical at root/tip, axial roll. Back fan, side fans and young shoots.
const blades = [
  [265, 1.4, 0.12, 1.19, 0.37, 6, 39, 5],
  [213, 1.14, 0.29, 1.19, 0.43, 21, 65, 26],
  [322, 1.1, 0.31, 1.25, 0.48, 23, 71, -18],
  [182, 0.91, 0.41, 1.09, 0.43, 34, 96, 38],
  [7, 0.92, 0.37, 1.04, 0.42, 34, 102, -39],
  [248, 0.86, 0.24, 0.87, 0.36, 24, 86, -26],
  [294, 0.72, 0.25, 0.87, 0.34, 29, 87, 18],
  [164, 1.03, 0.17, 1.16, 0.4, 16, 63, 36],
  [39, 0.97, 0.2, 1.05, 0.4, 16, 62, -23],
  [134, 0.76, 0.25, 0.92, 0.36, 37, 94, -15],
  [21, 0.59, 0.31, 0.95, 0.38, 42, 115, -32],
  [195, 0.57, 0.36, 0.87, 0.33, 54, 125, 21],
  [79, 0.55, 0.28, 0.74, 0.31, 49, 117, 9],
  [95, 1.18, 0.11, 0.96, 0.31, 12, 50, -19],
  [112, 0.72, 0.11, 0.69, 0.21, 14, 54, 14],
];

export function botanical() {
  let seed = 420603;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const vary = (f) => (rand() * 2 - 1) * f;
  const mesh = (name, material) => ({ name: 'Threshold_' + name, material, vertices: [], indices: [] });
  const leaves = mesh('Leaves', 31),
    stems = mesh('Petioles', 32);
  const ribs = mesh('Midribs', 33),
    young = mesh('New_Leaves', 34),
    soil = mesh('Soil', 35);
  for (const side of [-1, 1]) {
    const origin = [side * 4.62, 1.18, -6.18];
    const center = vertex(soil, add(origin, up, 0.028), up, 0.5, 0.5);
    const segments = 48;
    for (let k = 1; k <= 6; k++) {
      for (let i = 0; i < segments; i++) {
        const angle = (-i * 2 * PI) / segments;
        const r = k * 0.068 + vary(0.003);
        const pos = [r * cos(angle), k === 6 ? 0.003 : 0.029 - k * 0.003 + vary(0.006), r * sin(angle)];
        const a = vertex(soil, add(origin, pos), [0, 0, 0], pos[0] + 0.5, pos[2] + 0.5);
        const b = i === segments - 1 ? a + 1 - segments : a + 1;
        if (k === 1) soil.indices.push(center, a, b);
        else patch(soil, a - segments, a, b - segments, b);
      }
    }
    const turn = vary(7);
    blades.forEach(([theta, h, reach, length, width, baseAngle, tipAngle, roll], id) => {
      const azimuth = (side === 1 ? theta : 180 - theta) + turn + vary(5);
      const outward = [cos(rad * azimuth), 0, sin(rad * azimuth)];
      const lateral = [-outward[2], 0, outward[0]];
      const root = add(add(origin, outward, 0.067 + vary(0.03)), up, -0.01);
      const lift = h + vary(0.079);
      const limit = 1 - 0.25 * Math.abs(outward[2]);
      const base = add(add(root, outward, reach * limit), up, lift);
      const a0 = rad * (baseAngle + vary(3)),
        a1 = rad * (tipAngle + vary(8));
      const size = length * (1 + vary(0.065)) * (1 - 0.1 * Math.abs(outward[2]));
      const shoot = id === 14;
      const half = width * 0.5 * (1 + vary(0.07));
      const petiole = [],
        radii = [];
      const start = rotate(up, outward, a0);
      const control = add(base, start, -lift * 0.29);
      for (let j = 0; j <= 8; j++) {
        const t = j / 8,
          u = 1 - t;
        petiole.push(
          root.map(
            (v, k) =>
              u * u * u * v +
              3 * u * u * t * (v + up[k] * lift * 0.34) +
              3 * u * t * t * control[k] +
              t * t * t * base[k],
          ),
        );
        radii.push((0.009 + 0.019 * u ** 1.5) * (shoot ? 0.7 : 1));
      }
      stalk(stems, petiole, radii, 7);

      const rows = 22,
        span = 5,
        phase = rand() * 2 * PI,
        twist = vary(0.45);
      const curve = vary(0.12),
        tilt = (roll * side + vary(9)) * rad;
      const blade = id === 0 || id === 9 || id === 13 || shoot ? young : leaves;
      const tears = new Map();
      if (!shoot && id !== 0 && id !== 13) {
        const count = id >= 9 ? 2 : rand() < 0.72 ? 1 : 0;
        for (let j = 0; j < count; j++) {
          const row = 7 + j * 7 + Math.floor(rand() * 6);
          tears.set(row, {
            side: rand() < 0.5 ? 1 : -1,
            depth: rand() < 0.5 ? 0.2 : 0.4,
            gap: 0.011 + rand() * 0.02,
          });
        }
      }
      const path = [],
        rib = [];
      let spine = base,
        prev;
      for (let i = 0; i <= rows; i++) {
        const t = i / rows;
        const thetaAt = (f) => a0 + (a1 - a0) * f ** 1.45;
        if (i) spine = add(spine, rotate(up, outward, thetaAt(t - 0.5 / rows)), size / rows);
        const tangent = rotate(up, outward, thetaAt(t));
        const normal = cross(lateral, tangent);
        const dir = rotate(lateral, normal, tilt + twist * t + 0.08 * sin(phase + t * 5));
        const face = cross(dir, tangent);
        const mid = add(spine, lateral, curve * t * t);
        path.push(mid);
        rib.push(0.00065 + 0.00835 * (1 - t) ** 1.25);
        const radius = half * (0.015 + 0.985 * sin(PI * t ** 0.88) ** 0.59);
        const tear = tears.get(i);
        const row = [];
        for (let k = -span; k <= span; k++) {
          const u = k / span,
            w = Math.abs(u),
            edge = w * w;
          const split = tear && u * tear.side > tear.depth;
          const ripple = sin(phase + 31 * t - 4 * w) + 0.36 * sin(phase + 59 * t + 1.7 * u);
          const breadth = radius * u * (1 + 0.055 * sin(phase + 5 * t) * u + 0.026 * edge * ripple);
          const curl = (shoot ? 1.03 : 0.32) * w - 0.49 * w * w * w * t;
          const fold = radius * (curl + 0.071 * edge * ripple + 0.025 * w * sin(51 * t - 5 * w));
          const point = add(add(add(mid, dir, breadth), face, fold), tangent, 0.115 * radius * edge);
          const increment = split ? ((w - tear.depth) / (1 - tear.depth)) * tear.gap : 0;
          const insert = (delta) =>
            vertex(
              blade,
              add(add(point, tangent, delta), face, delta * 0.67),
              [0, 0, 0],
              0.5 + 0.5 * u,
              t + delta / size,
            );
          const current = insert(-increment * 0.5);
          row.push(current);
          if (prev && k > -span) {
            const j = k + span;
            patch(blade, prev[j - 1], prev[j], row[j - 1], current);
          }
        }
        // Split a row along one side only. Both cut edges taper to a common
        // vertex, so the opening ends inside the blade and never crosses its rib.
        if (tear) {
          for (let k = 0; k < row.length; k++) {
            const w = (k / span - 1) * tear.side;
            if (w <= tear.depth + 1e-6) continue;
            const delta = (tear.gap * (w - tear.depth)) / (1 - tear.depth);
            const index = row[k] * 8;
            const point = blade.vertices.slice(index, index + 3);
            row[k] = vertex(
              blade,
              add(add(point, tangent, delta), face, delta * 0.67),
              [0, 0, 0],
              k / (span * 2),
              t + (0.5 * delta) / size,
            );
          }
        }
        prev = row;
      }
      stalk(ribs, path, rib, 5);
    });
  }
  for (const part of [leaves, young, soil]) smooth(part);
  return [leaves, stems, ribs, young, soil];
}
