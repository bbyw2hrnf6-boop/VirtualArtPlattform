import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { DecorId, PlantPotFinish } from "../types";

type Finish = "marble" | "travertine" | "travertine-floor" | "walnut" | "ceramic";
type FinishMap = (kind: Finish) => THREE.Texture | null;
const { sin, cos, PI, abs } = Math;
const sides = [-1, 1];
const vector = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
const box = (w: number, h: number, d: number, r: number, segments = 2) =>
  new RoundedBoxGeometry(w, h, d, segments, r);
// Profiles are measured in mm, as successive pairs of radius and height.
function points(mm: number[]) {
  const path: THREE.Vector2[] = [];
  for (let i = 0; i < mm.length; i += 2)
    path.push(new THREE.Vector2(mm[i] / 1000, mm[i + 1] / 1000));
  return path;
}
const turned = (profile: number[], segments = 40) =>
  new THREE.LatheGeometry(points(profile), segments);
const surface = (color: string, roughness: number, metalness = 0, options: THREE.MeshPhysicalMaterialParameters = {}) =>
  new THREE.MeshPhysicalMaterial({ color, roughness, metalness, ...options });
const brass = () => surface("#b08a53", .28, .82, { clearcoat: .17 });

// A single indexed mesh per finish. A repeated stem or turned profile retains
// its shared vertices. Avoid re-uploading a copy of every triangle's corners.
function batch(parts: THREE.BufferGeometry[]) {
  if (parts.length === 1) return parts[0];
  const geometry = new THREE.BufferGeometry();
  const indices: number[] = [];
  let vertices = 0;
  for (const part of parts) {
    const n = part.attributes.position.count;
    const index = part.index;
    for (let i = 0; i < (index?.count ?? n); i++)
      indices.push(vertices + (index ? index.getX(i) : i));
    vertices += n;
  }
  geometry.setIndex(indices);
  for (const key in parts[0].attributes) {
    const size = parts[0].attributes[key].itemSize;
    const values = new Float32Array(size * vertices);
    let offset = 0;
    for (const part of parts) {
      const data = part.attributes[key].array;
      values.set(data, offset);
      offset += data.length;
    }
    geometry.setAttribute(key, new THREE.BufferAttribute(values, size));
  }
  parts.forEach(part => part.dispose());
  return geometry;
}

// Fold the blades around a raised midrib, varying their hue and inclination
// without alpha planes, separate line draws or animated shader work.
function blade(length: number, width: number, bend: number, seed: number, sword = false) {
  const mesh = new THREE.PlaneGeometry(1, 1, sword ? 6 : 2, sword ? 12 : 5);
  const position = mesh.attributes.position;
  const colors = [];
  for (let i = 0; i < position.count; i++) {
    const t = mesh.attributes.uv.getY(i);
    const x = position.getX(i) * 2;
    const w = width * (.02 + Math.pow(sin(PI * (sword ? .23 + t * .77 : t)), sword ? .33 : .7));
    const u = x * w;
    const hue = .6 + .25 * sin(seed * 3.62) + t * .35;
    const stripe = sword && abs(x) === 1;
    colors.push(stripe ? 2.2 : hue, stripe ? 1.65 : hue, hue * .86);
    position.setXYZ(i, u + w * .18 * sin(seed + 6 * t),
      length * t, bend * t * t + w * (.35 * abs(x) + x * .45 * sin(t * 3 + seed)));
  }
  mesh.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  mesh.computeVertexNormals();
  return mesh;
}

function splitLeaf() {
  const shape = new THREE.Shape();
  shape.splineThru(points([
    -140,-40, -260,30, -120,90, -290,130, -270,230, -110,200,
    -250,310, -220,380, -100,320, -170,450, 0,590,
    150,460, 90,350, 210,400, 240,320, 90,220,
    270,250, 290,140, 120,90, 260,40, 140,-40, 0,0,
  ]));
  for (const x of sides) {
    const hole = new THREE.Path();
    hole.absellipse(x * .069, .159, .017, .044, 0, PI * 2, false, -.55 * x);
    shape.holes.push(hole);
  }
  const mesh = new THREE.ShapeGeometry(shape, 3);
  const p = mesh.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, .48 * abs(x) + .55 * y * y + x * y * .3);
  }
  mesh.computeVertexNormals();
  return mesh;
}

/** All dimensions are local metres, Y up. Authored from primitives so that
 * Studio and published rooms have no additional model download or decoder. */
export function createDesignObject(type: DecorId, potColor: PlantPotFinish = "light", map: FinishMap = () => null) {
  const group = new THREE.Group();
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (geometry: THREE.BufferGeometry, finish: THREE.Material, x = 0, y = 0, z = 0) => {
    const parts = batches.get(finish) ?? [];
    parts.push(geometry.translate(x, y, z));
    batches.set(finish, parts);
  };

  if (type === "lounge-chair") {
    const fabric = surface("#c8bcaa", .89, 0, { sheen: .65, sheenColor: "#f7eddc" });
    const wood = surface("#573824", .43, 0, { clearcoat: .16 });
    add(box(.93, .085, .82, .026), wood, 0, .322);
    add(box(.83, .195, .81, .087, 4), fabric, 0, .449, .026);
    add(box(.94, .72, .195, .087, 4).rotateX(-.14), fabric, 0, .721, -.327);
    for (const side of sides) {
      add(box(.16, .43, .76, .073, 3), fabric, side * .45, .57, .025);
      for (const z of sides)
        add(turned([0,0, 29,0, 29,4, 49,318], 16), wood, side * .38, 0, z * .328);
    }
  } else if (type === "leather-bench" || type === "gallery-bench") {
    const legacy = type === "gallery-bench";
    const leather = surface(legacy ? "#776a5b" : "#80583f", .44, 0, { clearcoat: .14, clearcoatRoughness: .48 });
    const steel = surface("#292926", .3, .76, { clearcoat: .17 });
    add(box(legacy ? 2.45 : 2.21, .082, .67, .02), steel, 0, .405);
    for (const x of [-1, 0, 1])
      add(box(legacy ? .77 : .744, .243, .781, .06, 4), leather, x * (legacy ? .79 : .753), .563);
    for (const x of sides) {
      if (legacy) add(box(.12, .389, .52, .023), steel, x * .92, .1945);
      else {
        for (const z of sides) add(box(.058, .346, .058, .01, 1), steel, .86 * x, .202, .284 * z);
        add(box(.058, .046, .626, .011), steel, .86 * x, .023);
      }
    }
  } else if (type === "wood-stool") {
    const wood = surface("#eed7bc", .45, 0, { map: map("walnut"), clearcoat: .17 });
    const seat = turned([0,530, 310,530, 340,539, 356,560, 356,601, 346,619, 319,630, 280,627, 190,611, 0,605], 56);
    // Keep the grain continuous across the seat.
    const {position, uv} = seat.attributes;
    for (let i = 0; i < position.count; i++)
      uv.setXY(i, .5 + position.getX(i), position.getZ(i) + position.getY(i));
    add(seat, wood);
    // Incline the legs while leaving all three foot pads parallel to the floor.
    const rake = new THREE.Matrix4().makeShear(0,0,-.16,0,0,0);
    for (let i = 0; i < 3; i++)
      add(turned([0,0, 30,0, 37,8, 46,460, 50,557, 0,557], 20)
        .applyMatrix4(rake).translate(.273, 0, 0).rotateY(2 * PI * i / 3), wood);
  } else if (type === "stone-table") {
    const stone = surface("#ebe5da", .52, 0, { map: map("travertine-floor") });
    add(box(1.34, .106, .84, .047, 5), stone, 0, .437);
    for (const x of sides)
      add(turned([0,0, 201,0, 219,18, 220,34, 172,343, 164,357, 147,357, 147,400]), stone, x * .38);
  } else if (type === "light-column") {
    const metal = brass();
    const opal = surface("#ede3d1", .38, 0, { emissive: "#ffdc9e", emissiveIntensity: .65 });
    add(turned([0,0, 290,0, 299,14, 299,35, 268,65, 179,73, 179,131, 160,140, 0,140]), metal);
    add(turned([160,130, 160,1590]), opal);
    add(turned([0,1580, 180,1580, 180,1611, 165,1620, 0,1620]), metal);
    for (let i = 0; i < 12; i++) {
      const a = i * PI / 6;
      add(turned([7,130, 7,1590], 6), metal, cos(a) * .166, 0, sin(a) * .166);
    }
  } else if (type === "rope-barrier") {
    const metal = brass();
    for (const side of sides) {
      const x = .872 * side;
      add(turned([0,0, 240,0, 245,20, 215,60, 93,82, 63,107, 43,160, 32,864, 58,879, 58,916, 44,930, 0,930], 28), metal, x);
      add(new THREE.SphereGeometry(.081, 20, 12), metal, x, .976);
    }
    const cord = new THREE.QuadraticBezierCurve3(
      vector(-.872,.94), vector(0,.44), vector(.872,.94));
    add(new THREE.TubeGeometry(cord, 32, .036, 12), surface("#6c2825", .74, 0, { sheen: .38, sheenColor: "#bd6d5b" }));
  } else if (type === "arc-lamp") {
    const metal = surface("#1f211e", .26, .84, { clearcoat: .25 });
    const gold = brass();
    add(turned([0,0, 420,0, 430,14, 430,37, 389,74, 350,82, 0,82], 48), metal);
    add(turned([330,80, 330,89, 55,89, 55,212, 26,218]), gold);
    const arc = new THREE.CatmullRomCurve3([
      vector(0,.08), vector(0,1.68), vector(.32,2.52), vector(1.05,2.722),
    ]);
    add(new THREE.TubeGeometry(arc, 40, .026, 12), metal);
    add(turned([389,2360, 300,2568, 207,2684, 173,2698, 40,2698, 40,2750, 0,2750], 48), metal, 1.05);
    add(turned([0,2450, 46,2450, 46,2680, 164,2680, 192,2665, 285,2560, 367,2370, 367,2350, 390,2350, 390,2370, 375,2370], 48), gold, 1.05);
    add(new THREE.SphereGeometry(.108, 24, 14), surface("#fff2d3", .28, 0, { emissive: "#ffbf72", emissiveIntensity: 2.4 }), 1.05, 2.384);
    add(turned([6,2115, 6,2685], 8), metal, .906);
    add(new THREE.SphereGeometry(.019, 10, 8), gold, .906, 2.11);
    const glow = new THREE.PointLight("#ffd39a", 4.6, 5.2, 1.8);
    glow.position.set(1.05, 2.39, 0);
    group.add(glow);
  } else if (type === "pedestal") {
    const marble = surface("#f5f2ea", .31, 0, { map: map("marble"), clearcoat: .28, clearcoatRoughness: .34 });
    const bronze = surface("#493c2d", .38, .71);
    add(box(.766,.066,.766,.011), bronze, 0, .033);
    add(box(.84,1.12,.84,.019,3), marble, 0, .62);
    add(box(.797,.035,.797,.009), bronze, 0, 1.189);
    add(box(.94,.07,.94,.017,3), marble, 0, 1.235);
    add(box(.266,.105,.013,.005), brass(), 0, .786, .426);
  } else if (type === "stone-sculpture") {
    const stone = surface("#f2eadb", .49, 0, { map: map("travertine"), clearcoat: .1 });
    const bronze = brass();
    add(turned([0,0, 510,0, 530,14, 530,46, 490,72, 0,72]), bronze);
    add(turned([0,70, 420,70, 427,96, 355,583, 349,596, 0,596], 48), stone);
    add(turned([0,595, 310,595, 310,610, 297,619, 0,619]), bronze);
    // Hand-shaped continuous loop with a twisting aperture and a broad foot.
    const loop = new THREE.TorusGeometry(.35, .15, 20, 96);
    const { position: p, normal: n, uv } = loop.attributes;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      p.setXYZ(i, x * (.87 - .4 * y) + y * .37, y * 1.1, z * (1.2 - y) + .8 * x * y);
      // Transform the original smooth normals with the inverse transpose
      // of this bend. Rebuilding them would split the torus at both UV seams.
      const nz = n.getZ(i) / (1.2 - y);
      const nx = (n.getX(i) - .8 * y * nz) / (.87 - .4 * y);
      n.setXYZ(i, nx, (n.getY(i) - (.37 - .4 * x) * nx - (.8 * x - z) * nz) / 1.1, nz);
      uv.setXY(i, x + .5, y + .5);
    }
    add(loop, stone, 0, 1.152);
  } else {
    addBotanical(type, potColor, add, map("ceramic"));
  }

  batches.forEach((parts, finish) => {
    const mesh = new THREE.Mesh(batch(parts), finish);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}

function addBotanical(
  type: "olive" | "snake-plant" | "ficus" | "monstera" | "floor-vase",
  potColor: PlantPotFinish,
  add: (shape: THREE.BufferGeometry, finish: THREE.Material, x?: number, y?: number, z?: number) => void,
  texture: THREE.Texture | null,
) {
  const vase = type === "floor-vase", snake = type === "snake-plant", olive = type === "olive";
  const dark = !vase && potColor === "black";
  const ceramic = surface(vase ? "#ecdbc2" : dark && !texture ? "#29251f" : "#ffffff", dark ? .51 : .37, 0,
    { map: texture, clearcoat: .18, clearcoatRoughness: .46 });
  if (vase) {
    add(turned([
      0,0, 230,0, 250,40, 300,61, 340,116, 374,220, 380,330, 360,500, 320,660,
      270,797, 195,940, 143,1065, 130,1150, 140,1185, 138,1199, 116,1199, 106,1152, 136,1010, 0,910,
    ], 48), ceramic);
  } else {
    ceramic.name = "plant-pot";
    const scale = snake ? .685 : 1;
    add(turned([0,0, 257,0, 264,12, 264,34, 284,38, 299,63, 364,546, 367,598, 362,620, 350,629, 333,629, 321,617, 316,560, 311,520])
      .scale(scale,scale,scale), ceramic);
    add(turned([320,557, 0,557]).scale(scale,scale,scale), surface("#251c10", 1));
  }
  const split = !vase && !snake && !olive ? splitLeaf() : null;
  const stem = surface(split ? "#395331" : "#624b34", .86);
  const leaves = surface(split ? "#3d693d" : snake ? "#597342" : olive ? "#68784a" : "#b18d5c", .64, 0, {
    side: THREE.DoubleSide, vertexColors: !split, sheen: .19, sheenColor: "#b5be8c",
  });
  const count = vase ? 6 : split ? 14 : 15;
  if (olive) add(turned([41,530, 31,1040, 14,1520, 2,1710], 12), stem);
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + .31 + .19 * sin(7 * i);
    const radial = (r: number, y: number) => vector(sin(a) * r, y, cos(a) * r);
    if (snake) {
      const t = i / count;
      add(blade(.66 - t * .25, .045, .045 + .12 * t, i, true).rotateY(a), leaves, ...radial(.04 + .123 * t, .361).toArray());
      continue;
    }
    const root = radial(0, vase ? .9 : split ? .53 : .77 + i * .05);
    const reach = vase ? .255 : split ? .224 : .43;
    const height = vase ? 1.966 + .107 * i
      : split ? .816 + i * (type === "ficus" ? .077 : .056) : 1.135 + i * .042;
    const tip = radial(reach * (1 - i / count * .65 + .13 * sin(i * 6.72)), height);
    const curve = new THREE.QuadraticBezierCurve3(root, radial(reach * .25, height - .21), tip);
    add(new THREE.TubeGeometry(curve, 8, split ? .011 : .008, 6), stem);
    if (split) {
      const scale = (.751 + .052 * (i % 4)) * (type === "ficus" ? .91 : 1);
      add(split.clone().scale(scale,scale,scale).rotateX(1.11 - i * .05).rotateY(a), leaves, ...tip.toArray());
    } else {
      for (let j = 0; j < (vase ? 7 : 10); j++) {
        const base = curve.getPoint(1 - j * .098);
        const length = vase ? .193 : .157 + (i % 4) * .014;
        add(blade(length, vase ? .048 : .037, .033, i + j)
          .rotateZ(.33 * sin(i + j)).rotateX(.72 + sin(i + j) * .53).rotateY(a + j * 2.4), leaves, ...base.toArray());
      }
    }
  }
  split?.dispose();
}
