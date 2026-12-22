/**
 * Threshold fit-out. Metres in the GLB's right-handed, Y-up world.
 * The original plaster, artwork planes, light transforms and navigation stay
 * untouched. The strips sit inside narrow channels in front of the old coves.
 * Meshes are batched by finish and by whether Overview should lift them.
 */
const bronze = 36,
  walnut = 37,
  black = 38,
  led = 39,
  lens = 40;
const leather = 9,
  welt = 41,
  thread = 42,
  satin = 43;
const finishes = ['Bronze', 'Walnut', 'Blackened', 'LED', 'Lens', 'Welt', 'Thread', 'Satin'];
const add = (a, b) => a.map((v, i) => v + b[i]);
const mul = (a, k) => a.map((v) => v * k);
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
const unit = (a) => mul(a, 1 / Math.hypot(...a));
const up = [0, 1, 0];

// The GLB light originates 180 mm along the housing axis. The lens sits
// 37 mm behind that point so it cannot block the authored spot itself.
function spots() {
  const fixtures = [];
  for (const sign of [-1, 1]) {
    const z = sign < 0 ? [4.82, 0.58, -3.72] : [-3.72, 0.58, 4.82];
    for (const [i, depth] of z.entries()) {
      fixtures.push({
        name: 'Surface_Spot_0' + (i + (sign < 0 ? 1 : 4)),
        origin: [sign * 4.963727, 5.060479, depth],
        dir: unit([sign * 0.631818, -0.775117, 0]),
      });
    }
    fixtures.push(
      {
        name: sign < 0 ? 'WARTROBE_Spot_1' : 'WARTROBE_Spot_2',
        origin: [sign * 1.163392, 5.149899, -4.868885],
        dir: unit([-sign * 0.203376, -0.722782, -0.660473]),
      },
      {
        name: sign < 0 ? 'Botanical_Spot_West' : 'Botanical_Spot_East',
        origin: [sign * 3.828813, 5.001779, -4.343793],
        dir: unit([sign * 0.224519, -0.823454, -0.521071]),
      },
    );
  }
  fixtures.push({
    name: 'Threshold_Spot',
    origin: [0, 5.05605, 5.050523],
    dir: unit([0, -0.688612, 0.72513]),
  });
  return fixtures.map(({ name, origin, dir }) => ({
    name,
    origin,
    dir,
    center: add(origin, mul(dir, -0.037)),
    radius: 0.077,
  }));
}

// Source of truth for the emissive apertures. Strip endpoints mark the
// centreline. Lens normals point towards the existing subject of each spot.
export function emitters() {
  const strips = [];
  for (const s of [-1, 1]) {
    strips.push(
      { from: [s * 3.14, 0.44, -7.634], to: [s * 3.14, 5.3, -7.634], normal: [0, 0, 1] },
      { from: [s * 6.637, 5.451, -7.557], to: [s * 6.637, 5.451, 7.557], normal: [-s, 0, 0] },
      { from: [-6.637, 5.451, s * 7.557], to: [6.637, 5.451, s * 7.557], normal: [0, 0, -s] },
    );
  }
  return { strips: strips.map((strip) => ({ ...strip, width: 0.012 })), spots: spots() };
}

export function details() {
  const groups = new Map();
  let assembly = 'Fluting';
  function mesh(material) {
    const name =
      'Threshold_' + assembly + '_' + (material === leather ? 'Leather' : finishes[material - bronze]);
    if (!groups.has(name)) groups.set(name, { name, material, vertices: [], indices: [] });
    return groups.get(name);
  }
  function vertex(m, p, n, u, v) {
    const i = m.vertices.length / 8;
    m.vertices.push(...p, ...n, u, v);
    return i;
  }
  function patch(mat, center, across, high) {
    const m = mesh(mat),
      normal = unit(cross(across, high));
    const a = add(center, mul(add(across, high), -0.5));
    const b = add(a, across),
      d = add(a, high);
    const w = Math.hypot(...across),
      h = Math.hypot(...high);
    const i = vertex(m, a, normal, 0, 0);
    vertex(m, b, normal, w, 0);
    vertex(m, add(b, high), normal, w, h);
    vertex(m, d, normal, 0, h);
    m.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function box(mat, x, y, z, w, h, d) {
    const axes = [
      [w, 0, 0],
      [0, h, 0],
      [0, 0, d],
    ];
    for (let k = 0; k < 3; k++) {
      for (const s of [-1, 1]) {
        patch(mat, add([x, y, z], mul(axes[k], s * 0.5)), mul(axes[(k + 1) % 3], s), axes[(k + 2) % 3]);
      }
    }
  }

  // Each reed is a closed D section. Tangent normals over the shoulders
  // produce a narrow grazing highlight, while the flat back stays sharp.
  function reed(x, seed) {
    const y0 = 0.411,
      y1 = 5.326,
      back = -7.66,
      crown = -7.601;
    // U follows the grain in the supplied smoked walnut source.
    const u0 = (seed * 0.61803398875) % 1;
    const v0 = (seed * 0.38196601125) % 1;
    const outline = [
      [-0.039, back, -1, 0],
      [-0.039, -7.627, -1, 0],
      [-0.035, -7.614, -0.83, 0.56],
      [-0.023, -7.604, -0.39, 0.92],
      [0, crown, 0, 1],
      [0.023, -7.604, 0.39, 0.92],
      [0.035, -7.614, 0.83, 0.56],
      [0.039, -7.627, 1, 0],
      [0.039, back, 1, 0],
    ];
    const m = mesh(walnut);
    const base = m.vertices.length / 8;
    for (const [dx, z, nx, nz] of outline) {
      const n = unit([nx, 0, nz]);
      for (const y of [y0, y1]) vertex(m, [x + dx, y, z], n, u0 + (y - y0) / 3.3, v0 + dx / 0.82);
    }
    for (let i = 0; i < outline.length - 1; i++) {
      const a = base + 2 * i;
      m.indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
    patch(walnut, [x, (y0 + y1) / 2, back], [-0.078, 0, 0], [0, y1 - y0, 0]);
    for (const s of [-1, 1]) {
      const edge = s > 0 ? outline : [...outline].reverse();
      const k = m.vertices.length / 8;
      for (const [dx, z] of edge) vertex(m, [x + dx, s > 0 ? y1 : y0, z], mul(up, s), u0 + dx, v0 + z);
      for (let j = 1; j < edge.length - 1; j++) m.indices.push(k, k + j, k + j + 1);
    }
  }

  for (const s of [-1, 1]) {
    // The central 5.48 metre stone panel and both existing bronze reveals
    // are left exposed. A black acoustic backing sits behind 33 timber reeds.
    box(black, s * 4.758, 2.8685, -7.677, 3.324, 4.963, 0.038);
    for (let j = 0; j < 33; j++) reed(s * (3.25 + j * 0.097), j + (s < 0 ? 0 : 33));
    for (const x of [3.108, 3.174, 6.408]) box(bronze, s * x, 2.8685, -7.632, 0.009, 4.926, 0.056);
    for (const y of [0.403, 5.334]) box(bronze, s * 4.799, y, -7.632, 3.202, 0.009, 0.056);
    // Shadow-gap channel around the narrow, flush vertical diffuser.
    box(black, s * 3.14, 2.87, -7.646, 0.041, 4.902, 0.022);
    for (const x of [3.129, 3.151]) box(bronze, s * x, 2.87, -7.628, 0.004, 4.878, 0.021);
  }

  // Cover the stock upper 55 mm luminous bars with an undercut dark pelmet.
  // Leave the wall-mounted art and lower perimeter lighting alone.
  assembly = 'Ceiling';
  for (const s of [-1, 1]) {
    function run(mat, depth, y, thick, h) {
      // Butt-jointed corners. The front and rear runs stop at the side lips.
      box(mat, s * depth, y, 0, thick, h, 15.64);
      box(mat, 0, y, s * (depth + 0.92), 2 * depth - thick, h, thick);
    }
    run(black, 6.727, 5.377, 0.246, 0.048);
    run(black, 6.62, 5.421, 0.032, 0.04);
    run(bronze, 6.61, 5.439, 0.018, 0.006);
    run(black, 6.659, 5.45, 0.042, 0.022);
    run(black, 6.645, 5.475, 0.092, 0.032);
    run(black, 6.754, 5.493, 0.2, 0.012);
  }

  // The retired track looked suspended without fittings. Use low-profile feet,
  // pendants and clamps at the existing rails and at the four off-rail spots.
  for (const x of [-4.9, 0, 4.9])
    for (const z of [-6.91, -2.46, 2.09, 6.51]) {
      box(black, x, 5.778, z, 0.104, 0.044, 0.151);
      box(black, x, 5.68, z, 0.023, 0.174, 0.034);
      box(bronze, x, 5.612, z, 0.043, 0.018, 0.052);
    }
  const { spots: lamps, strips } = emitters();
  for (const { from, to, normal, width } of strips) {
    const high = add(to, mul(from, -1));
    assembly = high[1] ? 'Fluting' : 'Ceiling';
    patch(led, mul(add(from, to), 0.5), mul(unit(cross(high, normal)), width), high);
  }
  assembly = 'Ceiling';
  for (const light of lamps) {
    const { dir, center, radius, name } = light;
    const origin = add(center, mul(dir, -0.143));
    const [x, y, z] = origin;
    const onRail = name.startsWith('Surface') || name.startsWith('Threshold');
    const ceiling = onRail ? 5.552 : 5.798;
    box(black, x, (ceiling + y) / 2, z, 0.046, ceiling - y, 0.046);
    box(black, x, ceiling - 0.023, z, onRail ? 0.172 : 0.126, 0.062, 0.157);
    box(bronze, x, ceiling - 0.06, z, 0.057, 0.014, 0.057);

    // Spin a profile around the existing 260 mm spotlight shell. At each
    // axial station the face normal is perpendicular to the local profile.
    const a = unit(cross(dir, up)),
      b = cross(dir, a);
    const segments = 24;
    const rays = Array.from({ length: segments }, (_, i) => {
      const theta = (2 * Math.PI * i) / segments;
      return add(mul(a, Math.cos(theta)), mul(b, Math.sin(theta)));
    });
    function spin(mat, z0, r0, z1, r1) {
      const m = mesh(mat),
        base = m.vertices.length / 8;
      const at = (t, r, v) => add(add(origin, mul(dir, t)), mul(v, r));
      const cap = r0 === 0 || r1 === 0;
      if (cap) {
        const n = mul(dir, r0 === 0 ? -1 : 1);
        vertex(m, at(z0, 0, a), n, 0.5, 0.5);
        for (const [j, v] of rays.entries()) {
          const t = (j * 2 * Math.PI) / segments;
          vertex(m, at(z1, r0 || r1, v), n, 0.5 + 0.5 * Math.cos(t), 0.5 + 0.5 * Math.sin(t));
          const first = base + 1 + j,
            next = base + 1 + ((j + 1) % segments);
          m.indices.push(base, r0 === 0 ? next : first, r0 === 0 ? first : next);
        }
        return;
      }
      for (let j = 0; j <= segments; j++) {
        const v = rays[j % segments];
        const n = unit(add(mul(v, z1 - z0), mul(dir, r0 - r1)));
        vertex(m, at(z0, r0, v), n, j / segments, z0);
        vertex(m, at(z1, r1, v), n, j / segments, z1);
        const k = base + 2 * j;
        if (j < segments) m.indices.push(k, k + 2, k + 3, k, k + 3, k + 1);
      }
    }
    spin(black, -0.146, 0, -0.146, 0.121);
    spin(black, -0.146, 0.121, -0.134, 0.131);
    spin(black, 0.126, 0.131, 0.14, 0.131);
    spin(bronze, 0.14, 0.131, 0.145, 0.131);
    spin(black, 0.145, 0.131, 0.159, 0.128);
    spin(bronze, 0.159, 0.128, 0.162, 0.126);
    spin(black, 0.162, 0.126, 0.162, 0.104);
    spin(bronze, 0.162, 0.104, 0.143, radius);
    spin(lens, 0.143, radius, 0.143, 0);
  }
  // Join two horizontal contours. Each finish owns a separate vertex buffer,
  // so adjacent panels can share their edge without a crack in the shading.
  const cached = new WeakMap();
  function index(m, p) {
    if (!cached.has(p)) cached.set(p, new Map());
    const byMesh = cached.get(p);
    if (!byMesh.has(m)) {
      const [x, y, z] = p.pos;
      byMesh.set(m, vertex(m, p.pos, p.n, (x + 0.05 * z) * 1.2, (z + y) * 1.2));
    }
    return byMesh.get(m);
  }
  function join(a, b, finish, closed = true) {
    for (let i = 0; i < a.length - (closed ? 0 : 1); ++i) {
      const j = (i + 1) % a.length;
      const m = mesh(typeof finish === 'function' ? finish(a[i], a[j]) : finish);
      const l = index(m, a[i]),
        r = index(m, a[j]),
        t = index(m, b[j]),
        u = index(m, b[i]);
      m.indices.push(l, r, t, l, t, u);
    }
  }

  assembly = 'Bench';
  // Tangency points and centres of the three seams on ARCH_Leather_Seam.
  // The new leather rises just above the original rigid seam ends, carrying
  // the stitching around the roll and down both sides to the underside.
  const seatZ = 1.72,
    halfX = 1.38468,
    halfZ = 0.28258;
  const seams = [-0.89677, 0, 0.89677];
  const stations = [-halfX, -1.15, -0.448, 0.448, 1.15, halfX].map((x) => [x, 0, 0]);
  for (const x of seams) {
    stations.push([x, -0.008, 0]);
    for (const s of [-1, 1]) {
      for (const [d, h, slope] of [
        [0.0048, -0.006, 0.57],
        [0.009, -0.002, 0.4],
        [0.013, -0.001, 0.18],
        [0.042, 0.001, 0],
      ])
        stations.push([x + s * d, h, s * slope]);
    }
  }
  stations.sort(([a], [b]) => a - b);

  // The long straight runs are followed by two radiused corners at each end.
  function contour(x0, hx, hz, r, y, angle, columns, steps = 4) {
    const path = [],
      lift = Math.sin(angle),
      radial = Math.cos(angle);
    function point(x, z, nx, nz, h = 0, slope = 0) {
      path.push({
        pos: [x0 + x + h * radial * nx, y + h * lift, seatZ + z + h * radial * nz],
        n: unit([nx * radial - slope, lift, nz * radial]),
      });
    }
    for (const s of [1, -1]) {
      for (const [x, h, slope] of columns) point(s * x, s * (hz + r), 0, s, h, s * slope);
      for (const front of [1, -1])
        for (let k = 1; k <= steps; ++k) {
          const t = ((front > 0 ? k : steps + 1 - k) * Math.PI) / (2 * steps);
          const nx = s * Math.sin(t),
            nz = s * front * Math.cos(t);
          point(s * hx + r * nx, s * front * hz + r * nz, nx, nz);
        }
    }
    return path;
  }
  function upholstery(a, b) {
    const x = (a.pos[0] + b.pos[0]) * 0.5;
    const d = Math.min(...seams.map((c) => Math.abs(x - c)));
    if (d < 0.0048) return welt;
    if (d > 0.009 && d < 0.013) return thread;
    return leather;
  }
  let prev;
  for (const [r, y, angle, mat] of [
    [0.04, 0.511, -1.22],
    [0.089, 0.546, -0.73],
    [0.114, 0.607, -0.12],
    [0.114, 0.634, 0.12],
    [0.105, 0.68, -0.04],
    [0.107, 0.685, -0.07, welt],
    [0.107, 0.69, 0.25, thread],
    [0.103, 0.696, 0.62, welt],
    [0.086, 0.731, 0.91],
    [0.058, 0.755, 1.35],
    [0.023, 0.762, 1.51],
  ]) {
    const next = contour(0, halfX, halfZ, r, y, angle, stations);
    if (prev) join(prev, next, mat ?? upholstery);
    prev = next;
  }
  // Close the crown with a gently raised centre line. No internal faces.
  const n = stations.length,
    half = prev.length / 2;
  const front = prev.slice(0, n),
    rear = prev.slice(half, half + n).reverse();
  const mid = stations.map(([x, h, slope]) => ({
    pos: [x, 0.77 + h, seatZ],
    n: unit([-slope, 1, 0]),
  }));
  join(front, mid, upholstery, false);
  join(mid, rear, upholstery, false);
  for (const i of [0, half]) {
    const m = mesh(leather),
      base = index(m, mid[i ? 0 : n - 1]);
    const edge = prev.slice(i + n - 1, i + half).concat(prev[(i + half) % prev.length]);
    for (let k = 1; k < edge.length; ++k) m.indices.push(base, index(m, edge[k - 1]), index(m, edge[k]));
  }

  // Pressed metal skirts wrap the original timber apron, load-bearing
  // uprights and broad foot plates. Narrow bronze reveals catch floor light.
  function skirt(x, w, d, profile) {
    let last;
    for (const [y, r, angle, mat = satin] of profile) {
      const next = contour(
        x,
        w,
        d,
        r,
        y,
        angle,
        [
          [-w, 0, 0],
          [w, 0, 0],
        ],
        3,
      );
      if (last) join(last, next, mat);
      last = next;
    }
  }
  skirt(0, 1.35, 0.265, [
    [0.359, 0.008, -1.48],
    [0.363, 0.045, -0.92],
    [0.37, 0.054, -0.4],
    [0.48, 0.054, 0],
    [0.487, 0.054, 0, bronze],
    [0.498, 0.054, 0.29],
    [0.504, 0.048, 1],
    [0.507, 0.013, 1.49],
  ]);
  for (const s of [-1, 1]) {
    const x = s * 1.125;
    skirt(x, 0.036, 0.246, [
      [0.093, 0.02, -1.5],
      [0.105, 0.04, -0.56],
      [0.114, 0.04, 0, bronze],
      [0.123, 0.035, 0],
      [0.333, 0.035, 0],
      [0.34, 0.039, 0, bronze],
      [0.37, 0.039, 0],
    ]);
    skirt(x, 0.13, 0.305, [
      [0.033, 0.016, 0],
      [0.047, 0.024, 0],
      [0.053, 0.024, 0, bronze],
      [0.078, 0.024, 0],
      [0.086, 0.021, 0.63],
      [0.091, 0.011, 1.24],
    ]);
  }

  // Fine fluting fits just inside the existing spun bronze planter lips.
  assembly = 'Planter';
  const ribs = 44;
  for (const s of [-1, 1]) {
    let last;
    for (const [y, amplitude] of [
      [0.036, 0],
      [0.065, 1],
      [1.115, 1],
      [1.145, 0],
    ]) {
      const next = [];
      for (let i = 0; i < ribs * 3; ++i) {
        const t = (i * Math.PI * 2) / (ribs * 3);
        const r = 0.487 + amplitude * (i % 3 ? 0.013 : 0.002);
        const a = t + amplitude * [0, -0.36, 0.36][i % 3];
        next.push({
          pos: [s * 4.62 + r * Math.sin(t), y, -6.18 + r * Math.cos(t)],
          n: [Math.sin(a), 0, Math.cos(a)],
        });
      }
      if (last) join(last, next, satin);
      last = next;
    }
  }
  return Array.from(groups.values());
}
