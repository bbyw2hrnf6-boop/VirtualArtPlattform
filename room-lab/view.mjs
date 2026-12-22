import * as THREE from 'three';

const { PI, min, max, sin, cos, abs } = Math;
const clamp = (n, low, high) => max(low, min(n, high));

// Rasterise in metres. Only the small baked maps go to the GPU. The upper
// bound matters on iOS, especially when users have just decoded many photos.
function raster(w, h, limit, paint) {
  const scale = min(320, limit / max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const c = canvas.getContext('2d');
  c.scale(canvas.width / w, canvas.height / h);
  paint(c, scale);
  return canvas;
}

function gradient(c, w, h, line, stops) {
  const fill = c.createLinearGradient(...line);
  for (const [t, color] of stops) fill.addColorStop(t, color);
  c.fillStyle = fill;
  c.fillRect(0, 0, w, h);
}

function glow(c, x, y, w, h, color) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + '00');
  c.fillStyle = g;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

function edges(c, w, h) {
  for (const [x, y] of [[w, 0], [0, h]]) {
    const t = min(.38, .56 / (x + y));
    gradient(c, w, h, [0, 0, x, y], [
      [0, '#2619105e'], [t * .14, '#291b122d'], [t, '#26191000'],
      [1 - t, '#26191000'], [1 - t * .14, '#291b122d'], [1, '#2619105e'],
    ]);
  }
}

// Deterministic tiles keep the wood grain and plaster stable between edits.
function makeTiles() {
  let seed = 937;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const plaster = raster(1, 1, 192, c => {
    const data = c.createImageData(192, 192);
    for (let i = 0; i < data.data.length; i += 4) {
      if (random() < .5) data.data.fill(255, i, i + 3);
      data.data[i + 3] = random() * 10;
    }
    c.putImageData(data, 0, 0);
  });
  const oak = raster(2, 2, 640, c => {
    for (let i = 0; i < 10; i++) {
      const y = i * .2, seam = .1 + random() * 1.8;
      c.fillStyle = random() > .5 ? '#e5cbaa16' : '#42271118';
      c.fillRect(0, y, 2, .2);
      c.fillStyle = '#21110066';
      c.fillRect(0, y, 2, .004);
      c.fillRect(seam, y, .003, .2);
      c.fillStyle = '#fff5db52';
      c.fillRect(0, y + .004, 2, .003);
      const knot = random() * 2;
      for (let n = 0; n < 85; n++) {
        const pos = random(), r = y + .01 + pos * .18;
        c.strokeStyle = random() < .5 ? '#fff7de21' : '#35170821';
        c.lineWidth = random() * .004 + .001;
        c.beginPath();
        c.moveTo(random() - 1, r);
        c.bezierCurveTo(knot - .15, r, knot, r + sin(pos * PI) * .039, 1 + random() * 2, r);
        c.stroke();
      }
    }
  });
  const sky = raster(2, 1.5, 512, c => {
    gradient(c, 2, 1.5, [0, 0, 0, 1.5], [[0, '#bfdbe8'], [.6, '#fffbea'], [1, '#d7e2cc']]);
    // Diffuse, out-of-focus canopy beyond the glazing.
    for (let i = 0; i < 550; i++) {
      const x = random() * 2;
      glow(c, x, .95 + random() * .68 + sin(x * 5 + 2.6) * .13, .11, .13,
        random() < .5 ? '#78906940' : '#e2da9270');
    }
    glow(c, 1.3, .51, .85, .95, '#fffdf0ef');
  });
  return { plaster, oak, sky };
}

function tile(c, image, metres, w, h) {
  const repeat = image.width / metres;
  c.save();
  c.scale(1 / repeat, 1 / repeat);
  c.fillStyle = c.createPattern(image, 'repeat');
  c.fillRect(0, 0, w * repeat, h * repeat);
  c.restore();
}

function horizontal(room, tiles, ceiling) {
  const { width: w, depth: d } = room;
  return raster(w, d, ceiling ? 512 : 1280, (c, scale) => {
    c.fillStyle = ceiling ? room.ceiling : room.floor;
    c.fillRect(0, 0, w, d);
    if (!ceiling) tile(c, tiles.oak, 2, w, d);
    tile(c, tiles.plaster, .8, w, d);
    gradient(c, w, d, [0, 0, w, d], [[0, '#fff4dc24'], [1, '#2d211721']]);
    glow(c, w * .42, d * .45, w * .63, d * .65, '#fff7d838');
    for (const o of room.openings) {
      if (o.kind !== 'window') continue;
      c.save();
      c.translate([0, w, w, 0][o.wall], [0, 0, d, d][o.wall]);
      c.rotate(o.wall * PI / 2);
      glow(c, o.x, .1, o.width * 1.45, o.height * 2, '#fff5d875');
      if (!ceiling) {
        // Project the glazed panes from wall space onto the boards.
        c.transform(1, 0, -.38, 1.05, o.x, 0);
        c.fillStyle = '#fff7d656';
        c.shadowBlur = scale * .055;
        c.shadowColor = '#fffadc75';
        for (const side of [-1, 1]) {
          c.fillRect(side < 0 ? -.5 * o.width : .036, o.y - o.height / 2, o.width * .5 - .036, o.height);
        }
      }
      c.restore();
    }
    edges(c, w, d);
  });
}

function wallMap(w, h, tint, tiles, photo, openings, art) {
  return raster(w, h, photo ? 1280 : 896, (c, scale) => {
    c.fillStyle = tint;
    c.fillRect(0, 0, w, h);
    if (photo) c.drawImage(photo, 0, 0, w, h);
    else tile(c, tiles.plaster, .82, w, h);
    gradient(c, w, h, [0, 0, 0, h], [[0, '#4b352721'], [.38, '#fff2db17'], [1, '#331d102f']]);
    glow(c, w * .4, .44 * h, w * .8, .66 * h, '#ffefc925');
    edges(c, w, h);
    for (const o of openings) {
      if (o.kind === 'window') glow(c, o.x, h - o.y, o.width * 1.45, o.height * 1.5, '#fff7e28c');
    }
    for (const p of [...openings, ...art]) {
      c.shadowColor = '#2c1e19a6';
      c.shadowBlur = scale * .045;
      c.shadowOffsetY = scale * .027;
      c.fillStyle = '#241a16';
      c.fillRect(p.x - p.width / 2, h - p.y - p.height / 2, p.width, p.height);
    }
  });
}

// Cut out rectangular openings in wall space and preserve continuous UVs.
// Local +X is right as viewed from inside. Local +Z points into the room.
function wallFace(w, h, openings) {
  const bounds = (length, key, size) => [0, length, ...openings.flatMap(o =>
    [-.5, .5].map(k => clamp(o[key] + k * o[size], 0, length)))].sort((a, b) => a - b);
  const xs = bounds(w, 'x', 'width'), ys = bounds(h, 'y', 'height');
  const points = [], uvs = [];
  for (let i = 1; i < xs.length; i++) {
    for (let j = 1; j < ys.length; j++) {
      const l = xs[i - 1], r = xs[i], b = ys[j - 1], t = ys[j];
      if (l === r || b === t || openings.some(o =>
        abs(l + r - 2 * o.x) < o.width && abs(b + t - 2 * o.y) < o.height)) continue;
      for (const [x, y] of [[l, b], [r, b], [r, t], [l, b], [r, t], [l, t]]) {
        points.push(x, y, 0);
        uvs.push(x / w, y / h);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geometry;
}

// Return large backing stores immediately on mobile. Never resize source
// images, which belong to the editor and can be reused by the next draft.
function freeCanvas(canvas) {
  canvas.width = canvas.height = 1;
}

function buildRoom(room, tiles, images, photos) {
  const { width: w, depth: d, height: h } = room;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ede9e1');
  const sun = new THREE.DirectionalLight('#fff8e8', 1.24);
  sun.position.set(1, 2, 1.5);
  scene.add(new THREE.HemisphereLight('#fffef6', '#e7d4be', 2.64), sun);
  const resources = new Set(), materials = new Map(), maps = [];
  function use(resource) {
    resources.add(resource);
    return resource;
  }
  function finish(source) {
    if (!materials.has(source)) {
      if (typeof source === 'string') {
        materials.set(source, use(new THREE.MeshLambertMaterial({ color: source })));
      } else {
        const map = use(new THREE.CanvasTexture(source));
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 4;
        materials.set(source, use(new THREE.MeshBasicMaterial({ map })));
      }
    }
    return materials.get(source);
  }
  function add(parent, shape, surface, x, y, z) {
    const mesh = new THREE.Mesh(use(shape), finish(surface));
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const block = new THREE.BoxGeometry();
  function box(parent, x, y, z, width, height, depth, color) {
    if (width > .0001 && height > .0001) {
      add(parent, block, color, x, y, z).scale.set(width, height, depth);
    }
  }
  function slab(top) {
    const map = horizontal(room, tiles, top);
    maps.push(map);
    const mesh = add(scene, new THREE.PlaneGeometry(w, d), map, 0, top ? h : 0, 0);
    mesh.rotation.x = top ? PI / 2 : -PI / 2;
    if (top) { mesh.material.map.repeat.y = -1; mesh.material.map.offset.y = 1; }
    return mesh;
  }
  slab(false);
  const ceiling = slab(true);
  box(scene, 0, -.076, 0, w + .08, .15, d + .08, '#ab9481');
  const margin = max(w, d) * .16;
  const shadow = raster(w + margin * 2, d + margin * 2, 448, (c, scale) => {
    c.shadowBlur = margin * scale * .58;
    c.shadowColor = '#48321db0';
    c.fillStyle = '#584433';
    c.fillRect(margin, margin, w, d);
  });
  maps.push(shadow);
  const base = add(scene, new THREE.PlaneGeometry(w + margin * 2, d + margin * 2), shadow, 0, -.153, 0);
  base.rotation.x = -PI / 2;
  base.material.transparent = true;
  base.material.depthWrite = false;
  const trim = '#faf4e9';
  const walls = room.walls.map((color, i) => {
    const group = new THREE.Group();
    scene.add(group);
    group.position.set(i === 1 || i === 2 ? w / 2 : -w / 2, 0, i < 2 ? -d / 2 : d / 2);
    group.rotation.y = -i * PI / 2;
    const length = i % 2 ? d : w;
    const holes = room.openings.filter(o => o.wall === i);
    const art = room.art.filter(o => o.wall === i);
    const paint = wallMap(length, h, color, tiles, photos[i], holes, art);
    maps.push(paint);
    add(group, wallFace(length, h, holes), paint, 0, 0, 0);
    box(group, length / 2, h, -.041, length + .08, .02, .09, trim);
    for (const x of [0, length]) box(group, x, h / 2, -.041, .018, h, .09, trim);
    let from = 0;
    for (const door of holes.filter(o => o.kind === 'door').sort((a, b) => a.x - b.x)) {
      const end = door.x - door.width / 2;
      box(group, (from + end) / 2, .045, .008, end - from, .09, .018, trim);
      from = door.x + door.width / 2;
    }
    box(group, (from + length) / 2, .045, .008, length - from, .09, .018, trim);
    for (const { x, y, width: a, height: b, kind } of holes) {
      const bottom = y - b / 2;
      for (const dx of [-1, 1]) box(group, x + dx * a / 2, y, -.055, .074, b, .16, trim);
      box(group, x, y + b / 2, -.055, a + .074, .074, .16, trim);
      if (kind === 'window') {
        add(group, new THREE.PlaneGeometry(a, b), tiles.sky, x, y, -.13);
        box(group, x, y, -.08, .048, b, .054, trim);
        box(group, x, bottom, -.016, a + .13, .047, .25, trim);
      } else {
        box(group, x, y, -.09, a, b, .046, '#97745a');
        box(group, x, y, -.062, a * .78, b * .88, .01, '#a48166');
        box(group, x + a * .37, bottom + b * .46, -.02, .041, .059, .1, '#795e40');
        box(group, x + a * .37 - .053, bottom + b * .46, .027, .136, .02, .023, '#b3996b');
      }
    }
    room.art.forEach((p, index) => {
      if (p.wall !== i) return;
      const { x, y, width, height } = p;
      const pad = min(.024, width * .06, height * .06);
      box(group, x, y, .026, width, height, .052, '#422f22');
      box(group, x, y, .052, width - pad, height - pad, .003, trim);
      const image = images[index];
      let a = width - pad * 2, b = height - pad * 2;
      if (image?.width && image.height) {
        const scale = min(a / image.width, b / image.height);
        a = image.width * scale;
        b = image.height * scale;
      }
      const face = add(group, new THREE.PlaneGeometry(a, b), image || p.color, x, y, .055);
      if (image) {
        face.material.map.anisotropy = 2;
        face.material.transparent = true;
      }
    });
    return group;
  });
  function release() {
    resources.forEach(item => item.dispose());
    maps.forEach(freeCanvas);
  }
  return { scene, walls, ceiling, base, release };
}

export function createViewer(canvas, onChange = () => {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  const tiles = makeTiles();
  const camera = new THREE.PerspectiveCamera(68, 1, .02, 90);
  const plan = new THREE.OrthographicCamera(-1, 1, 1, -1, .05, 140);
  const events = new AbortController();
  const listen = (element, type, fn) => element.addEventListener(type, fn, { signal: events.signal });
  let room, model, drag, destination, frame = 0, lost = false, disposed = false;
  let overview = false, yaw = 0, pitch = 0, orbit = .61, elevation = .69;
  const oldTouchAction = canvas.style.touchAction;
  const oldTabIndex = canvas.getAttribute('tabindex');
  canvas.style.touchAction = 'none';
  if (canvas.tabIndex < 0) canvas.tabIndex = 0;

  function draw(view, top, width, height) {
    const aspect = width / height;
    if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
    const { width: w, depth: d, height: h } = room;
    model.ceiling.visible = !top;
    model.base.visible = top;
    model.walls.forEach((wall, i) => {
      wall.visible = !top || [cos(orbit), -sin(orbit), -cos(orbit), sin(orbit)][i] >= 0;
    });
    if (top) {
      const cosX = abs(cos(orbit)), sinX = abs(sin(orbit));
      const spanX = w * cosX + d * sinX;
      const spanY = (w * sinX + d * cosX) * sin(elevation) + h * cos(elevation);
      const half = max(spanX / aspect, spanY) * .565;
      view.left = -half * aspect;
      view.right = half * aspect;
      view.top = half;
      view.bottom = -half;
      view.position.set(sin(orbit) * cos(elevation), sin(elevation), cos(orbit) * cos(elevation));
      view.position.multiplyScalar(64);
      view.position.y += h / 2;
      view.lookAt(0, h / 2, 0);
    } else {
      view.aspect = aspect;
      view.fov = clamp(73 / Math.sqrt(aspect), 62, 94);
    }
    view.updateProjectionMatrix();
    renderer.render(model.scene, view);
  }

  function schedule() {
    if (!frame && !lost && model && !disposed) frame = requestAnimationFrame(render);
  }
  function render(now) {
    frame = 0;
    if (lost || disposed || !model) return;
    if (destination) {
      const t = clamp((now - destination.start) / 370, 0, 1);
      camera.position.lerpVectors(destination.from, destination.to, 1 - (1 - t) ** 3);
      if (t < 1) schedule();
      else destination = null;
    }
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const scale = min(window.devicePixelRatio || 1, 2, 1920 / max(w, h), Math.sqrt(1800000 / (w * h)));
    draw(overview ? plan : camera, overview, Math.round(w * scale), Math.round(h * scale));
  }

  function place(position) {
    const x = room.width / 2 - .19, z = room.depth / 2 - .19;
    position.x = clamp(position.x, -x, x);
    position.z = clamp(position.z, -z, z);
    position.y = min(1.56, room.height * .64);
    return position;
  }
  function aim() {
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    schedule();
  }
  function reset() {
    if (!room) return;
    destination = null;
    camera.position.set(room.width * .17, 0, room.depth * .31);
    place(camera.position);
    yaw = Math.atan2(room.width * .17, room.depth * .68);
    pitch = -.105;
    orbit = .61;
    elevation = .69;
    aim();
  }
  function update(next, artImages = [], wallImages = next.textures || []) {
    if (disposed) return;
    const previous = model;
    model = buildRoom(next, tiles, artImages, wallImages);
    room = next;
    previous?.release();
    destination = null;
    if (!previous) reset();
    else place(camera.position);
    schedule();
  }
  function mode(name) {
    overview = name === 'overview';
    destination = drag = null;
    schedule();
  }
  function move(forward, right) {
    if (!room || overview) return;
    destination = null;
    camera.position.x += cos(yaw) * right - sin(yaw) * forward;
    camera.position.z -= cos(yaw) * forward + sin(yaw) * right;
    place(camera.position);
    schedule();
  }

  function tap(e) {
    const rect = canvas.getBoundingClientRect();
    const ray = new THREE.Vector3(
      2 * (e.clientX - rect.left) / rect.width - 1,
      1 - 2 * (e.clientY - rect.top) / rect.height, .5);
    camera.updateMatrixWorld();
    ray.unproject(camera).sub(camera.position).normalize();
    const from = camera.position.clone();
    const distance = ray.y < -.04 ? min(3.5, -from.y / ray.y) : 1;
    const to = place(from.clone().addScaledVector(ray, distance));
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) camera.position.copy(to);
    else destination = { from, to, start: performance.now() };
    schedule();
  }
  listen(canvas, 'pointerdown', e => {
    if (!room || !e.isPrimary || e.button !== 0) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    destination = null;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  });
  listen(canvas, 'pointermove', e => {
    if (e.pointerId !== drag?.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    drag.x = e.clientX;
    drag.y = e.clientY;
    const factor = 2.4 / max(320, min(canvas.clientWidth, canvas.clientHeight));
    if (overview) {
      orbit -= dx * factor;
      elevation = clamp(elevation + dy * factor, .18, 1.53);
    } else {
      yaw += dx * factor;
      pitch = clamp(pitch + dy * factor, -1.42, 1.42);
    }
    aim();
  });
  listen(canvas, 'pointerup', e => {
    if (e.pointerId !== drag?.id) return;
    if (!drag.moved && !overview) tap(e);
    drag = null;
  });
  listen(canvas, 'lostpointercapture', e => {
    if (drag?.id === e.pointerId) drag = null;
  });
  listen(canvas, 'keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || !room) return;
    const key = e.key.toLowerCase();
    const forward = Number(key === 'w' || key === 'arrowup') - Number(key === 's' || key === 'arrowdown');
    const right = Number(key === 'd') - Number(key === 'a');
    const turn = Number(key === 'arrowleft') - Number(key === 'arrowright');
    if (!forward && !right && !turn) return;
    e.preventDefault();
    if (overview) {
      orbit += (turn - right) * .09;
      elevation = clamp(elevation + forward * .065, .18, 1.53);
    } else {
      yaw += turn * .074;
      move(forward * .11, right * .11);
    }
    aim();
  });

  // Render to the same context at a fixed landscape resolution even in portrait.
  // The separate cameras keep snapshots independent of the current walk position.
  function snapshot(index) {
    if (!model || lost || disposed) throw new Error('Room viewer unavailable');
    const { width: w, depth: d } = room;
    const view = index === 2 ? plan : camera.clone();
    const [oldOrbit, oldElevation] = [orbit, elevation];
    const [oldWidth, oldHeight] = [canvas.width, canvas.height];
    try {
      orbit = .61;
      elevation = .69;
      if (view !== plan) {
        const side = index === 0 ? 1 : -1;
        place(view.position.set(side * w * .403, 0, side * d * .408));
        view.lookAt(-side * w * .135, min(room.height * .45, 1.7), -side * d * .22);
      }
      draw(view, view === plan, 1280, 800);
      return canvas.toDataURL('image/jpeg', .91);
    } finally {
      orbit = oldOrbit;
      elevation = oldElevation;
      draw(overview ? plan : camera, overview, oldWidth, oldHeight);
    }
  }

  listen(canvas, 'webglcontextlost', e => {
    e.preventDefault();
    lost = true;
    destination = drag = null;
    onChange('lost');
  });
  listen(canvas, 'webglcontextrestored', () => {
    lost = false;
    schedule();
    onChange('restored');
  });
  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  listen(window, 'resize', schedule);

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    events.abort();
    model?.release();
    Object.values(tiles).forEach(freeCanvas);
    room = model = null;
    renderer.dispose();
    canvas.style.touchAction = oldTouchAction;
    if (oldTabIndex === null) canvas.removeAttribute('tabindex');
    else canvas.setAttribute('tabindex', oldTabIndex);
  }
  return { update, mode, reset, move, snapshot, dispose };
}
