import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const { abs, sin, min, max, PI } = Math;
const sides = [-1, 1];

// Blue sky fading into an out-of-focus canopy. Share one small linear-filtered
// swatch per room, with no external image request or camera photo retained.
export function windowSky() {
  const w=192, h=144, pixels=new Uint8ClampedArray(w*h*4);
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    const u=i/w, v=j/h;
    const noise=sin(u*18+v*7)*.5+sin(u*49-v*21)*.24+sin(u*85+v*67)*.13;
    const leaves=min(1,max(0,(.38+.08*sin(u*7)+.09*noise-v)*7));
    const sun=max(0,1-2*Math.hypot(u-.68,v-.49));
    const horizon=1-abs(v-.43)*1.8;
    const shade=leaves*(1-.35*noise)*(1-.8*sun);
    const p=(j*w+i)*4;
    pixels[p]=176+77*horizon+43*sun-93*shade;
    pixels[p+1]=209+42*horizon+26*sun-64*shade;
    pixels[p+2]=230+14*horizon+12*sun-122*shade;
    pixels[p+3]=255;
  }
  const map=new THREE.DataTexture(new Uint8Array(pixels.buffer),w,h);
  map.magFilter=map.minFilter=THREE.LinearFilter;
  map.colorSpace=THREE.SRGBColorSpace;
  map.needsUpdate=true;
  return map;
}

// Static geometry is uploaded once per finish. Preserve the indices of
// repeated curved parts and use linear vertex colours for recesses and seams.
function batch(parts) {
  const shape = new THREE.BufferGeometry();
  const indices = [];
  let vertices = 0;
  for (const { index, attributes } of parts) {
    for (let i = 0; i < (index?.count ?? attributes.position.count); i++)
      indices.push(vertices + (index ? index.getX(i) : i));
    vertices += attributes.position.count;
  }
  shape.setIndex(indices);
  for (const key of Object.keys(parts[0].attributes)) {
    const size = parts[0].attributes[key].itemSize;
    const values = new Float32Array(size * vertices);
    let offset = 0;
    for (const part of parts) {
      const data = part.attributes[key].array;
      values.set(data, offset);
      offset += data.length;
    }
    shape.setAttribute(key, new THREE.BufferAttribute(values, size));
  }
  parts.forEach(part => part.dispose());
  return shape;
}

function tint(shape, color, strength, shade) {
  const { position } = shape.attributes;
  const c = new THREE.Color(color).multiplyScalar(strength);
  const values = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const occlusion = shade ? shade(i) : 1;
    values[i * 3] = c.r * occlusion;
    values[i * 3 + 1] = c.g * occlusion;
    values[i * 3 + 2] = c.b * occlusion;
  }
  return shape.setAttribute('color', new THREE.BufferAttribute(values, 3));
}

// Small seamless bump swatches. One metre of oak and 32 cm of woven linen.
function relief(linen) {
  const data = new Uint8Array(128 * 128 * 4);
  let seed = 13482;
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % 128, y = Math.floor(i / 512);
    seed = seed * 16807 % 2147483647;
    const grain = linen ? (1 - x % 2 - y % 2) * 13 :
      sin(x * PI / 4 + 1.8 * sin(y * PI / 64)) * 7 + sin(x * PI * .625) * 4;
    data.fill(222 + grain + 27 * (seed / 2147483647 - .5), i, i + 3);
    data[i + 3] = 255;
  }
  const map = new THREE.DataTexture(data, 128, 128);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.repeat.setScalar(linen ? 3.125 : 1);
  map.needsUpdate = true;
  return map;
}

// Each scan describes an envelope against a wall. Local +Z points into
// the room. Include skirting clearance *inside* the measured footprint.
export function furnish(items, walls, parent, layer, compact) {
  const fabric = [], wood = [], obstacles = [];
  for (const { kind, x, wall, width: w, height: h, depth, color } of items) {
    const d = depth - .03;
    const matrix = walls[wall].matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(x, 0, .03));
    const box = new THREE.Box3(new THREE.Vector3(-w / 2, 0, -.03), new THREE.Vector3(w / 2, h, d));
    obstacles.push(box.applyMatrix4(matrix).expandByScalar(.16));

    function block(group, width, height, length, radius, cx, cy, cz, tone, light = 1, lean = 0) {
      const soft = group === fabric;
      const shape = new RoundedBoxGeometry(width, height, length, soft ? (compact ? 2 : 3) : 1, radius);
      const { uv, position, normal } = shape.attributes;
      for (let i = 0; i < position.count; i++) {
        const a = abs(normal.getX(i)), b = abs(normal.getY(i)), c = abs(normal.getZ(i));
        const u = a > b && a > c ? position.getZ(i) : position.getX(i);
        const v = b > a && b > c ? position.getZ(i) : position.getY(i);
        uv.setXY(i, u + cx, v + cy);
      }
      tint(shape, tone, light, i => {
        const y = position.getY(i) / height;
        const z = position.getZ(i) / length;
        const x = position.getX(i);
        const crease = sin(x*24+.4*sin(z*9))+sin(47*x-.7*z);
        return soft ? .83 + .28 * y + .16 * z + .032 * crease :
          .89 + .17 * y + .06 * z;
      });
      group.push(shape.rotateX(lean).translate(cx, cy, cz).applyMatrix4(matrix));
    }
    const timber = '#694730';
    const foot = kind === 'table' ? .92 * h : min(.135, h * .14);
    for (const side of sides) for (const end of sides) {
      const r = min(.043, w * .056, d * .073);
      const leg = new THREE.CylinderGeometry(r, .68 * r, foot, 10);
      tint(leg, kind === 'table' ? color : timber, .69);
      wood.push(leg.translate(w * .41 * side, foot / 2, d * (.5 + end * .38)).applyMatrix4(matrix));
    }
    if (kind === 'table') {
      block(wood, w * .86, h * .106, d * .8, .009, 0, h * .88, d / 2, color, .61);
      block(wood, w, h * .08, d, .021, 0, h * .96, d / 2, color);
    } else if (kind === 'cabinet') {
      const panels = min(8, max(1, Math.round(w / .49)));
      const width = (w - .026) / panels;
      block(wood, w, h - foot, d * .9, .009, 0, (h + foot) / 2, d * .45, color, .66);
      block(wood, w, .031, d, .009, 0, h - .0155, d / 2, color, 1.15);
      for (let i = 0; i < panels; i++) {
        const cx = (i + .5 - panels / 2) * width;
        block(wood, width - .006, h - foot - .05, d * .06, .005,
          cx, (h + foot - .033) / 2, d * .93, color, i % 2 ? .98 : 1.04);
        const handle = cx + (i % 2 ? -1 : 1) * width * .34;
        block(wood, .026, min(.25,h*.25), d * .048, .006, handle, min(1.05,h*.6), d * .976, '#b79764');
      }
    } else if (kind === 'bed') {
      block(fabric, w, h - foot, d * .072, .048, 0, (h + foot) / 2, d * .036, color);
      block(fabric, w * .99, h * .34 - foot, d * .93, .052, 0, (h * .34 + foot) / 2, d * .535, color, .78);
      block(fabric, w * .965, h * .18, d * .9, .069, 0, h * .43, d * .528, '#eadeca');
      block(fabric, w, h * .125, d * .652, .064, 0, h * .55, d * .67, '#f4eee3');
      block(fabric, w, h * .07, d * .106, .036, 0, h * .62, d * .39, '#e5d6c5');
      block(fabric, w, h * .04, d * .215, .016, 0, h * .63, d * .82, color, .86);
      block(fabric, w * .99, h * .012, d * .012, .004, 0, h * .65, d * .745, '#e5d6c5');
      const count = w > 1.2 ? 2 : 1;
      for (let i = 0; i < count; i++)
        block(fabric, w * .85 / count, h * .155, d * .23, .085,
          (i + .5 - count / 2) * w * .46, h * .625, d * .218, '#fffaf0', 1, .14);
    } else {
      const arm = min(.19, w * .125), seats = min(5, max(1, Math.round((w - 2 * arm) / .72)));
      const width = (w - arm * 2) / seats;
      block(fabric, w, h * .35 - foot, d * .964, .053, 0, (h * .35 + foot) / 2, d * .49, color, .78);
      block(fabric, w, h * .57, d * .18, .07, 0, h * .605, d * .09, color, .81);
      for (const side of sides)
        block(fabric, arm, h * .41, d * .9, .075, side * (w - arm) / 2, h * .5, d * .534, color);
      for (let i = 0; i < seats; i++) {
        const cx = (i + .5 - seats / 2) * width;
        block(fabric, width - .006, h * .195, d * .81, .073, cx, h * .45, d * .595, color, 1.09);
        block(fabric, width - .004, h * .49, d * .235, .09, cx, h * .742, d * .27, color, 1.15, -.16);
      }
    }
  }
  for (const parts of [fabric, wood]) {
    if (!parts.length) continue;
    const linen = parts === fabric;
    const map = layer.use(relief(linen));
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true, color: new THREE.Color().setScalar(3.2), map,
      bumpMap: map, bumpScale: linen ? .0023 : .0012, roughness: linen ? .89 : .44,
    });
    layer.add(parent, batch(parts), material, 0, 0, 0);
  }
  return obstacles;
}

// A mitred cornice and a turned, two-tier plaster ceiling rose. Keep the
// ceiling in a single draw and lift it out as a unit for the cutaway view.
export function stucco(room, walls, parent, layer) {
  const { width, depth, height } = room;
  const parts = [];
  const chalk = new THREE.Color('#fbf7f0').lerp(new THREE.Color(room.ceiling || '#fbf7f0'), .24);
  // Inset and drop in mm, then light retained in each step of the profile.
  const profile = [
    [182, 0, .51], [182, 9, 1], [169, 9, .8], [164, 17, .99],
    [151, 19, .98], [146, 14, .58], [134, 14, .66], [133, 34, 1],
    [108, 36, .86], [104, 49, 1], [98, 53, .87], [86, 56, .93],
    [72, 65, .95], [61, 77, .87], [55, 93, .77], [54, 105, .66],
    [59, 111, 1], [55, 119, .96], [29, 119, .53], [29, 133, .84],
    [35, 138, .97], [33, 144, .88], [23, 149, .7], [22, 157, .9], [0, 157, .54],
  ];
  walls.forEach((wall, i) => {
    const length = i % 2 ? depth : width;
    const positions = [], indices = [];
    for (const [inset, drop] of profile) {
      const z = inset / 1000, y = height - drop / 1000;
      const n = positions.length / 3;
      positions.push(z, y, z, length - z, y, z);
      if (n) indices.push(n - 2, n, n - 1, n - 1, n, n + 1);
    }
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    shape.setIndex(indices);
    shape.computeVertexNormals();
    tint(shape, chalk, 1, index => profile[index >> 1][2]);
    parts.push(shape.applyMatrix4(wall.matrixWorld));
  });
  const scale = min(1.25, width / 2, depth / 2, height / 2.8);
  const rings = [
    [0, 85, 1], [39, 81, .93], [50, 67, .73], [55, 63, 1], [61, 60, .98], [68, 42, .65],
    [123, 32, .82], [145, 28, .67], [224, 29, .75], [235, 32, .6], [245, 47, 1], [254, 44, .9],
    [262, 31, .75], [278, 26, .97], [284, 18, .74], [300, 18, .51], [311, 27, 1], [320, 24, .93],
    [325, 11, .75], [345, 10, .97], [349, 0, .56],
  ];
  const rose = new THREE.LatheGeometry(rings.map(([r, y]) => new THREE.Vector2(r, -y)), 64);
  tint(rose, chalk, 1, i => rings[i % rings.length][2]);
  parts.push(rose.scale(.001 * scale, .001 * scale, .001 * scale).translate(0, height, 0));
  for (let i = 0; i < 20; i++) {
    const petal = new THREE.SphereGeometry(1, 10, 6);
    tint(petal, chalk, 1, j => .87 - .13 * petal.attributes.position.getY(j));
    parts.push(petal.scale(.022, .024, .093).translate(0, -.032, .139).rotateY(PI * i / 10)
      .scale(scale, scale, scale).translate(0, height, 0));
  }
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, color: new THREE.Color().setScalar(4.5), roughness: .88,
  });
  layer.add(parent, batch(parts), material, 0, 0, 0);
}

// On entry or a furniture edit, choose the closest clear spot. A walk or tap
// must also clear the whole segment, including a long step over a low table.
export function walkTarget(position, from, obstacles, limitX, limitZ) {
  if (!obstacles.length) return position;
  if (from) {
    const ray = new THREE.Ray(new THREE.Vector3(from.x, 0, from.z), position.clone().sub(from).normalize());
    const hit = new THREE.Vector3();
    let distance = from.distanceTo(position);
    for (const box of obstacles) if (ray.intersectBox(box, hit))
      distance = min(distance, max(0, ray.origin.distanceTo(hit) - .001));
    return position.copy(from).addScaledVector(ray.direction, distance);
  }
  const blocked = (x, z) => obstacles.some(box =>
    x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z);
  if (!blocked(position.x, position.z)) return position;
  const xs = [position.x], zs = [position.z];
  for (const box of obstacles) {
    xs.push(box.min.x - .001, box.max.x + .001);
    zs.push(box.min.z - .001, box.max.z + .001);
  }
  const nearest = position.clone();
  let best = Infinity;
  for (const x of xs) for (const z of zs) {
    if (abs(x) > limitX || abs(z) > limitZ || blocked(x, z)) continue;
    const distance = (x - position.x) ** 2 + (z - position.z) ** 2;
    if (distance < best) {
      nearest.set(x, position.y, z);
      best = distance;
    }
  }
  return position.copy(nearest);
}

// Cut out rectangular openings in wall space and preserve continuous UVs.
// Local +X is right as viewed from inside. Local +Z points into the room.
export function wallFace(w, h, openings) {
  const bounds = (length, key, size) => [0, length, ...openings.flatMap(o =>
    [-.5, .5].map(k => THREE.MathUtils.clamp(o[key] + k * o[size], 0, length)))].sort((a, b) => a - b);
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
