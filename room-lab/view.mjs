import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { furnish, stucco, walkTarget } from './furnish.mjs';
import { floorColors, wallColors, roomFinish } from '../src/features/gallery/scene/roomFinishes.ts';
import { waitForSceneTextures } from '../src/features/gallery/scene/sceneReadiness.ts';
import { downlights, frameQueue, shellKey } from './finish.mjs';

const { PI, min, max, sin, cos, abs } = Math;
const clamp = (n, low, high) => max(low, min(n, high));

// Rasterise in metres. Only the small baked maps go to the GPU. The upper
// bound matters on iOS, especially when users have just decoded many photos.
function raster(w, h, limit, paint, canvas = document.createElement('canvas')) {
  const scale = min(320, limit / max(w, h));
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

// Deterministic local finishes for the first frame and offline editing.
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
    c.globalCompositeOperation = 'destination-over';
    c.fillStyle = '#ede8dd';
    c.fillRect(0, 0, 1, 1);
  });
  const oak = raster(2, 2, 640, c => {
    c.fillStyle = '#b29068';
    c.fillRect(0, 0, 2, 2);
    c.translate(2, 0);
    c.rotate(PI / 2);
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

// Keep Studio's metric UVs, PBR scans, RG relief and roughness. Divide out the
// swatch mean in linear space so a saved plan keeps its sampled paint colours.
function surfaces(tiles, compact) {
  const fallbacks = [tiles.plaster, tiles.oak].map((image, i) => {
    const map = new THREE.CanvasTexture(image);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.repeat.setScalar(1 / (i ? 2.4 : 3));
    map.anisotropy = compact ? 4 : 8;
    return { map, mean: new THREE.Color(i ? '#b29068' : '#ede8dd') };
  });
  const scans = new Map(), bindings = new WeakMap();
  function material(shape, width, height, tint, lightMap, role) {
    const uv = shape.attributes.uv;
    shape.setAttribute('uv1', uv.clone());
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width, uv.getY(i) * height);
    lightMap.channel = 1;
    const surface = new THREE.MeshPhysicalMaterial({ lightMap, lightMapIntensity: 4.25 });
    bindings.set(surface, { role, tint: new THREE.Color(tint) });
    return surface;
  }
  function release({ finish }) {
    finish.map.dispose();
    finish.bumpMap.dispose(); // same texture as roughnessMap
  }
  // Update just the samplers and material parameters. Keep ceiling plaster
  // separate when changing the wall finish, sharing chalk when possible.
  function apply(room, scene, signal, schedule) {
    const profile = {
      wall: Object.hasOwn(wallColors, room.wallFinish) ? room.wallFinish : 'chalk',
      floor: Object.hasOwn(floorColors, room.floorFinish) ? room.floorFinish : 'oak',
      ceiling: 'chalk',
    };
    const active = new Map();
    scene.traverse(mesh => {
      const surface = mesh.material;
      const binding = bindings.get(surface);
      if (!binding) return;
      const { role, tint } = binding;
      const floor = role === 'floor';
      const fallback = fallbacks[Number(floor)];
      const kind = profile[role];
      const key = (floor ? 'floor' : 'wall') + kind;
      if (!scans.has(key)) {
        const finish = roomFinish({ floor: profile.floor, wall: kind }, floor ? 'floor' : 'wall', compact ? 4 : 8);
        const base = (floor ? floorColors : wallColors)[kind];
        const mean = kind === 'chalk' || kind === 'oak' ? fallback.mean : new THREE.Color(base);
        scans.set(key, { finish, mean });
      }
      const { finish, mean } = scans.get(key);
      surface.setValues(finish);
      surface.needsUpdate = true;
      // Track the real texture before drawing. The fallback stays available
      // while the requested scan decodes or if loading fails (1 px swatch).
      surface.onBeforeRender = () => {
        const loaded = finish.map.image?.width > 1;
        const c = loaded ? mean : fallback.mean;
        surface.map = loaded ? finish.map : fallback.map;
        surface.color.setRGB(tint.r / c.r, tint.g / c.g, tint.b / c.b);
      };
      active.set(key, mesh);
    });
    for (const [key, scan] of scans) if (!active.has(key)) {
      release(scan);
      scans.delete(key);
    }
    return Promise.all([...active.values()].map(mesh =>
      waitForSceneTextures(mesh, signal).then(schedule, schedule)));
  }
  function dispose() {
    fallbacks.forEach(({ map }) => map.dispose());
    scans.forEach(release);
  }
  return { material, apply, dispose };
}

// Lighting is a second, normalized UV channel. Keep the colour and relief
// scans independent, so an enlarged floor retains both its scale and grain.
function horizontal(room, ceiling, items = [], target) {
  const { width: w, depth: d } = room;
  return raster(w, d, ceiling ? 512 : 896, (c, scale) => {
    gradient(c, w, d, [0, 0, w, d], [[0, '#adb2bb'], [1, '#7b7771']]);
    glow(c, w * .48, d * .45, w * .68, d * .68, '#fff8e44f');
    for (let i = 0; i < 4; i++) {
      c.save();
      c.translate([0, w, w, 0][i], [0, 0, d, d][i]);
      c.rotate(i * PI / 2);
      for (const { x, offset } of downlights(room, i)) {
        const radius = ceiling ? .42 : room.height * .56;
        glow(c, x, offset, radius, radius, ceiling ? '#fff1cb84' : '#fff3d555');
      }
      c.restore();
    }
    for (const o of room.openings) {
      if (o.kind !== 'window') continue;
      c.save();
      c.translate([0, w, w, 0][o.wall], [0, 0, d, d][o.wall]);
      c.rotate(o.wall * PI / 2);
      glow(c, o.x, .1, o.width * 1.55, o.height * 2.45, '#e5f6ffaf');
      if (!ceiling) {
        // Project the glazed panes from wall space onto the boards.
        c.transform(1, 0, -.38, 1.05, o.x, 0);
        c.fillStyle = '#fff8dabb';
        c.shadowBlur = scale * .055;
        c.shadowColor = '#fff6dbbd';
        for (const side of [-1, 1]) {
          c.fillRect(side < 0 ? -.5 * o.width : .036, o.y - o.height / 2, o.width * .5 - .036, o.height);
        }
      }
      c.restore();
    }
    edges(c, w, d);
    for (const { wall, x, width, depth, kind } of items) {
      c.save();
      c.translate([0, w, w, 0][wall], [0, 0, d, d][wall]);
      c.rotate(wall * PI / 2);
      const table = kind === 'table';
      glow(c, x, depth * .52, width * .85, depth, table ? '#1f130c88' : '#1f130cbe');
      if (!table) {
        c.shadowBlur = scale * .17;
        c.shadowColor = '#1f1006df';
        c.fillStyle = '#211812';
        c.fillRect(x - width * .46, .05, width * .92, depth * .88);
        c.shadowBlur = 0;
      }
      for (const side of [-1, 1]) for (const end of [-1, 1])
        glow(c, x + width * .41 * side, .03 + (depth - .03) * (.5 + end * .38), .12, .09, '#150c04e0');
      c.restore();
    }
  }, target);
}

function wallMap(w, h, lights, photo, openings, items = [], target) {
  return raster(w, h, photo ? 1280 : 768, (c, scale) => {
    if (photo) c.drawImage(photo, 0, 0, w, h);
    else {
      gradient(c, w, h, [0, 0, 0, h], [
        [0, '#8e8d92'], [.39, '#b7b7b6'], [.85, '#959390'], [1, '#746959'],
      ]);
      for (const { x } of lights) {
        glow(c, x, h * .49, h * .47, h * .67, '#fff4d6a5');
        glow(c, x, h * .27, h * .29, h * .29, '#ffeed555');
      }
    }
    edges(c, w, h);
    gradient(c, w, h, [0, 0, 0, .24], [[0, '#180f0680'], [.23, '#251e161a'], [1, '#251e1600']]);
    gradient(c, w, h, [0, h - .18, 0, h - .09], [[0, '#26191000'], [1, '#26191069']]);
    for (const o of openings) {
      if (o.kind === 'window') glow(c, o.x, h - o.y, o.width * 1.65, o.height * 1.7, '#ecf7ffbb');
    }
    for (const { x, width, height, kind } of items) {
      c.save();
      c.shadowBlur = scale * .12;
      c.shadowColor = '#25170abc';
      c.fillStyle = '#20160eaa';
      if (kind === 'table') c.fillRect(x - width * .48, h - height * .99, width * .96, height * .08);
      else {
        const rise = kind === 'sofa' ? .86 : .99;
        c.fillRect(x - width * .478, h - height * rise, width * .956, height * (rise - .14));
      }
      c.restore();
    }
    for (const p of openings) {
      c.shadowColor = '#2c1e19a6';
      c.shadowBlur = scale * .045;
      c.shadowOffsetY = scale * .027;
      c.fillStyle = '#241a16';
      c.fillRect(p.x - p.width / 2, h - p.y - p.height / 2, p.width, p.height);
    }
  }, target);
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
  geometry.computeVertexNormals();
  return geometry;
}

// Return large backing stores immediately on mobile. Never resize source
// images, which belong to the editor and can be reused by the next draft.
function freeCanvas(canvas) {
  canvas.width = canvas.height = 1;
}

// A single low-resolution projection of the real walls, windows and artworks.
// The mip pyramid blurs the reflected room under the floor's clear coat.
// Use RGBA8 even on phones without floating point colour attachments.
function floorPolish(shape, compact) {
  const size = compact ? 256 : 512;
  const mirror = new Reflector(shape, {
    textureWidth: size, textureHeight: size, multisample: 0, clipBias: .001,
    shader: {
      uniforms: {
        tDiffuse: { value: null }, textureMatrix: { value: null }, color: { value: null },
      },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 projected;
        varying vec3 world;
        void main() {
          projected = textureMatrix * vec4(position, 1.);
          world = (modelMatrix * vec4(position, 1.)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        varying vec4 projected;
        varying vec3 world;
        void main() {
          float angle = 1. - clamp(normalize(cameraPosition - world).y, 0., 1.);
          vec2 uv = projected.xy / projected.w;
          float grain = sin(world.x * 91. + 2. * sin(world.z * 3.)) * .0011;
          vec3 light = textureLod(tDiffuse, uv + vec2(grain, 0.), 2.6 + angle).rgb;
          gl_FragColor = vec4(light, .09 + .42 * pow(angle, 3.5));
          #include <colorspace_fragment>
        }`,
    },
  });
  const texture = mirror.getRenderTarget().texture;
  texture.type = THREE.UnsignedByteType;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  mirror.rotation.x = -PI / 2;
  mirror.position.y = .001;
  mirror.material.transparent = true;
  mirror.material.depthWrite = false;
  return mirror;
}

const trim = '#f6f1e7', bronze = '#493e31', brass = '#c9a775';

// Batch the mouldings and window joinery by material within each cutaway
// group. A separate layer owns the art so a new hang keeps the room intact.
function layer() {
  const meshes = [], resources = new Set(), materials = new Map(), maps = [], batches = new Map();
  function use(resource) {
    resources.add(resource);
    return resource;
  }
  function texture(source, owned = false) {
    if (owned) maps.push(source);
    const map = use(new THREE.CanvasTexture(source));
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return map;
  }
  function finish(source) {
    if (source.isMaterial) return use(source);
    if (!materials.has(source)) {
      if (typeof source === 'string') {
        const metal = source === bronze || source === brass;
        materials.set(source, use(new THREE.MeshStandardMaterial({
          color: source, emissive: source, emissiveIntensity: .48,
          roughness: metal ? .31 : .63, metalness: metal ? .37 : 0,
        })));
      } else {
        materials.set(source, use(new THREE.MeshBasicMaterial({ map: texture(source) })));
      }
    }
    return materials.get(source);
  }
  function add(parent, shape, surface, x, y, z) {
    const mesh = new THREE.Mesh(use(shape), finish(surface));
    mesh.position.set(x, y, z);
    meshes.push(mesh);
    parent.add(mesh);
    return mesh;
  }
  const block = use(new THREE.BoxGeometry());
  function box(parent, x, y, z, width, height, depth, color) {
    if (width <= .0001 || height <= .0001) return;
    if (!batches.has(parent)) batches.set(parent, new Map());
    const batch = batches.get(parent);
    if (!batch.has(color)) batch.set(color, []);
    batch.get(color).push(new THREE.Matrix4().makeScale(width, height, depth).setPosition(x, y, z));
  }
  function assemble() {
    for (const [parent, batch] of batches) for (const [color, transforms] of batch) {
      const mesh = use(new THREE.InstancedMesh(block, finish(color), transforms.length));
      transforms.forEach((transform, i) => mesh.setMatrixAt(i, transform));
      parent.add(mesh);
    }
    batches.clear();
  }
  function release() {
    meshes.forEach(mesh => mesh.removeFromParent());
    resources.forEach(item => item.dispose());
    maps.forEach(freeCanvas);
  }
  return { use, texture, add, box, assemble, release };
}

function hang(walls, art, images) {
  const { add, box, texture, assemble, release } = layer();
  const groups = walls.map(() => new THREE.Group());
  art.forEach(({ wall, x, y, width, height, color }, index) => {
    const group = groups[wall];
    const pad = min(.029, width * .09, height * .09);
    // Keep the frame's contact shadow attached as artwork moves or is removed.
    const shade = raster(width + .36, height + .36, 384, (c, scale) => {
      c.shadowColor = '#20140fd4';
      c.shadowBlur = scale * .052;
      c.shadowOffsetY = scale * .043;
      c.fillStyle = '#211813';
      c.fillRect(.18, .18, width, height);
    });
    add(group, new THREE.PlaneGeometry(width + .36, height + .36),
      new THREE.MeshBasicMaterial({ map: texture(shade, true), transparent: true, depthWrite: false }),
      x, y, .002);
    box(group, x, y, .026, width, height, .052, bronze);
    box(group, x, y, .052, width - pad * .8, height - pad * .8, .003, brass);
    box(group, x, y, .055, width - pad, height - pad, .004, trim);
    const image = images[index];
    let a = width - pad * 2, b = height - pad * 2;
    if (image?.width && image.height) {
      const scale = min(a / image.width, b / image.height);
      a = image.width * scale;
      b = image.height * scale;
    }
    const face = add(group, new THREE.PlaneGeometry(a, b), image || color, x, y, .059);
    if (image) {
      face.material.map.anisotropy = 2;
      face.material.transparent = true;
    }
  });
  assemble();
  groups.forEach((group, i) => walls[i].add(group));
  return () => {
    groups.forEach(group => group.removeFromParent());
    release();
  };
}

function buildRoom(room, tiles, finishes, photos, compact) {
  const { width: w, depth: d, height: h } = room;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ede9e1');
  const sun = new THREE.DirectionalLight('#fff8e9', .82);
  const primary = room.openings.find(o => o.kind === 'window');
  sun.position.set(.38, 1, -1.05).applyAxisAngle(new THREE.Vector3(0, 1, 0), -(primary?.wall || 0) * PI / 2);
  scene.add(new THREE.HemisphereLight('#f0f6ff', '#edd4be', .64), sun);
  const { add, box, texture, use, assemble, release } = layer();
  const ceiling = new THREE.Group();
  scene.add(ceiling);
  function slab(top) {
    const light = texture(horizontal(room, top), true);
    if (top) { light.repeat.y = -1; light.offset.y = 1; }
    const plane = new THREE.PlaneGeometry(w, d);
    const material = finishes.material(plane, w, d, top ? room.ceiling : room.floor, light, top ? 'ceiling' : 'floor');
    const mesh = add(top ? ceiling : scene, plane, material, 0, top ? h : 0, 0);
    mesh.rotation.x = top ? PI / 2 : -PI / 2;
    return mesh;
  }
  const floor = slab(false);
  const reflection = use(floorPolish(floor.geometry, compact));
  scene.add(reflection);
  slab(true);
  box(scene, 0, -.076, 0, w + .08, .15, d + .08, '#ab9481');
  const margin = max(w, d) * .16;
  const shadow = raster(w + margin * 2, d + margin * 2, 448, (c, scale) => {
    c.shadowBlur = margin * scale * .58;
    c.shadowColor = '#48321db0';
    c.fillStyle = '#584433';
    c.fillRect(margin, margin, w, d);
  });
  const base = add(scene, new THREE.PlaneGeometry(w + margin * 2, d + margin * 2),
    new THREE.MeshBasicMaterial({ map: texture(shadow, true), transparent: true, depthWrite: false }),
    0, -.153, 0);
  base.rotation.x = -PI / 2;
  const lamp = use(new THREE.MeshBasicMaterial({ color: '#fffae9' }));
  const repaint = [];
  const walls = room.walls.map((color, i) => {
    const group = new THREE.Group();
    scene.add(group);
    group.position.set(i === 1 || i === 2 ? w / 2 : -w / 2, 0, i < 2 ? -d / 2 : d / 2);
    group.rotation.y = -i * PI / 2;
    group.updateMatrixWorld();
    const length = i % 2 ? d : w;
    const holes = room.openings.filter(o => o.wall === i);
    const lights = downlights(room, i);
    const shape = wallFace(length, h, holes);
    const paint = texture(wallMap(length, h, lights, photos[i], holes), true);
    repaint.push(items => {
      wallMap(length, h, lights, photos[i], holes, items, paint.image);
      paint.needsUpdate = true;
    });
    const surface = photos[i] ? new THREE.MeshBasicMaterial({ map: paint }) :
      finishes.material(shape, length, h, color, paint, 'wall');
    add(group, shape, surface, 0, 0, 0);
    box(group, length / 2, h, -.041, length + .08, .02, .09, trim);
    box(group, length / 2, h - .021, .014, length, .027, .031, bronze);
    box(group, length / 2, h - .047, .027, length, .028, .055, trim);
    for (const x of [0, length]) box(group, x, h / 2, -.041, .018, h, .09, trim);
    for (const { x, offset } of lights) {
      const position = group.localToWorld(new THREE.Vector3(x, h, offset));
      box(ceiling, position.x, h - .012, position.z, .16, .025, .16, bronze);
      box(ceiling, position.x, h - .026, position.z, .113, .006, .113, lamp);
    }
    let from = 0;
    function skirting(end) {
      const x = (from + end) / 2;
      box(group, x, .046, .01, end - from, .08, .021, trim);
      box(group, x, .09, .012, end - from, .009, .026, trim);
      box(group, x, .005, .006, end - from, .01, .012, bronze);
    }
    for (const door of holes.filter(o => o.kind === 'door').sort((a, b) => a.x - b.x)) {
      skirting(door.x - door.width / 2);
      from = door.x + door.width / 2;
    }
    skirting(length);
    for (const { x, y, width: a, height: b, kind } of holes) {
      const bottom = y - b / 2;
      for (const dx of [-1, 1]) box(group, x + dx * a / 2, y, -.055, .074, b, .16, trim);
      box(group, x, y + b / 2, -.055, a + .074, .074, .16, trim);
      if (kind === 'window') {
        add(group, new THREE.PlaneGeometry(a, b), tiles.sky, x, y, -.13);
        for (const sign of [-1, 1]) {
          box(group, x + sign * (a / 2 - .044), y, -.109, .032, b, .036, bronze);
          box(group, x, y + sign * (b / 2 - .044), -.109, a, .032, .036, bronze);
        }
        box(group, x, y, -.08, .048, b, .054, bronze);
        box(group, x, bottom, -.016, a + .13, .047, .25, trim);
        box(group, x, bottom - .04, .013, a + .1, .035, .031, trim);
      } else {
        box(group, x, y, -.09, a, b, .046, bronze);
        box(group, x, y, -.062, a - .084, b - .066, .022, '#a48166');
        box(group, x + a * .37, bottom + b * .46, -.02, .041, .059, .1, bronze);
        box(group, x + a * .37 - .053, bottom + b * .46, .027, .136, .02, .023, brass);
      }
    }
    return group;
  });
  assemble();
  let unhang, furniture, plaster, artKey, images = [], furnishings = [];
  return {
    scene, walls, ceiling, floor, base, reflection, obstacles: [],
    update(next, artImages) {
      const key = JSON.stringify(next.art);
      if (key !== artKey || next.art.some((_, i) => images[i] !== artImages[i])) {
        const old = unhang;
        unhang = hang(walls, next.art, artImages);
        old?.();
        artKey = key;
        images = artImages.slice();
      }
      if (!!next.stucco !== !!plaster) {
        plaster?.release();
        plaster = next.stucco ? layer() : null;
        if (plaster) stucco(next, walls, ceiling, plaster);
      }
      const items = next.furnishings ?? [];
      if (JSON.stringify(items) === JSON.stringify(furnishings)) return;
      furniture?.release();
      furniture = layer();
      this.obstacles = furnish(items, walls, scene, furniture, compact);
      const light = floor.material.lightMap;
      horizontal(room, false, items, light.image);
      light.needsUpdate = true;
      repaint.forEach((paint, wall) => {
        if (items.some(f => f.wall === wall) || furnishings.some(f => f.wall === wall))
          paint(items.filter(f => f.wall === wall));
      });
      furnishings = items.map(item => ({ ...item }));
    },
    release() {
      unhang?.();
      furniture?.release();
      plaster?.release();
      release();
    },
  };
}

export function createViewer(canvas, onChange = () => {}, { compact = window.matchMedia('(pointer: coarse)').matches } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  const tiles = makeTiles();
  const finishes = surfaces(tiles, compact);
  const queue = frameQueue(render);
  const camera = new THREE.PerspectiveCamera(68, 1, .02, 90);
  const plan = new THREE.OrthographicCamera(-1, 1, 1, -1, .05, 140);
  const events = new AbortController();
  const listen = (element, type, fn) => element.addEventListener(type, fn, { signal: events.signal });
  let room, model, drag, destination, lost = false, disposed = false;
  let shell, finishKey, textures, photos = [], ready = Promise.resolve();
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
    model.reflection.visible = !top;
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
    if (!lost && model && !disposed) queue.schedule();
  }
  function render(now) {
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

  function place(position, from) {
    const x = room.width / 2 - .19, z = room.depth / 2 - .19;
    position.x = clamp(position.x, -x, x);
    position.z = clamp(position.z, -z, z);
    position.y = min(1.56, room.height * .64);
    return walkTarget(position, from, model.obstacles, x, z);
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
    yaw = Math.atan2(camera.position.x, camera.position.z + room.depth * .37);
    pitch = -.105;
    orbit = .61;
    elevation = .69;
    aim();
  }
  function update(next, artImages = [], wallImages = next.textures || []) {
    if (disposed) return;
    const previous = model;
    const key = shellKey(next);
    const rebuild = shell !== key || next.walls.some((_, i) => photos[i] !== wallImages[i]);
    const current = rebuild ? buildRoom(next, tiles, finishes, wallImages, compact) : previous;
    const selected = JSON.stringify([next.wallFinish, next.floorFinish]);
    try {
      current.update(next, artImages);
      if (rebuild || finishKey !== selected)
        textures = finishes.apply(next, current.scene, events.signal, schedule);
      finishKey = selected;
    }
    catch (error) {
      if (rebuild) current.release();
      throw error;
    }
    if (rebuild) previous?.release();
    model = current;
    shell = key;
    photos = wallImages.slice();
    room = next;
    destination = null;
    if (!previous) reset();
    else place(camera.position);
    // An export requested during a finish change must use the final scan or
    // its fallback, and wait for a draw of the newest scene.
    const newest = ready = textures.then(() => {
      if (newest !== ready) return ready;
      queue.cancel();
      render(performance.now());
    });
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
    const from = camera.position.clone();
    camera.position.x += cos(yaw) * right - sin(yaw) * forward;
    camera.position.z -= cos(yaw) * forward + sin(yaw) * right;
    place(camera.position, from);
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
    const to = place(from.clone().addScaledVector(ray, distance), from);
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
    queue.cancel();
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
  listen(document, 'visibilitychange', schedule);

  function dispose() {
    if (disposed) return;
    disposed = true;
    queue.cancel();
    observer.disconnect();
    events.abort();
    model?.release();
    finishes.dispose();
    Object.values(tiles).forEach(freeCanvas);
    room = model = null;
    photos = [];
    renderer.dispose();
    canvas.style.touchAction = oldTouchAction;
    if (oldTabIndex === null) canvas.removeAttribute('tabindex');
    else canvas.setAttribute('tabindex', oldTabIndex);
  }
  return { update, mode, reset, move, snapshot, dispose, get ready() { return ready; } };
}
