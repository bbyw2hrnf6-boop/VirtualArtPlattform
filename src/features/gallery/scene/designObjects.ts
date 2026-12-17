import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { DecorId, PlantPotFinish } from "../types";

type Finish = "marble" | "travertine" | "travertine-floor" | "walnut" | "ceramic";
type FinishMap = (kind: Finish) => THREE.Texture | null;
const { sin, cos, PI } = Math;
const sides = [-1, 1];
const box = (w: number, h: number, d: number, r: number, segments = 2) =>
  new RoundedBoxGeometry(w, h, d, segments, r);
const turned = (profile: number[][], segments = 40) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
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
  for (const key of Object.keys(parts[0].attributes)) {
    const size = parts[0].attributes[key].itemSize;
    const values = new Float32Array(size * vertices);
    let offset = 0;
    for (const part of parts) {
      values.set(part.attributes[key].array, offset);
      offset += part.attributes[key].array.length;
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
    const stripe = sword && Math.abs(x) === 1;
    colors.push(stripe ? 2.2 : hue, stripe ? 1.65 : hue, hue * .86);
    position.setXYZ(i, u + w * .18 * sin(seed + 6 * t),
      length * t, bend * t * t + w * (.35 * Math.abs(x) + x * .45 * sin(t * 3 + seed)));
  }
  mesh.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  mesh.computeVertexNormals();
  return mesh;
}

function splitLeaf() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.splineThru([
    [-.14, -.04], [-.26, .03], [-.12, .09], [-.29, .13], [-.27, .23], [-.11, .2],
    [-.25, .31], [-.22, .38], [-.1, .32], [-.17, .45], [0, .59],
    [.15, .46], [.09, .35], [.21, .4], [.24, .32], [.09, .22],
    [.27, .25], [.29, .14], [.12, .09], [.26, .04], [.14, -.04], [0, 0],
  ].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const x of sides) {
    const hole = new THREE.Path();
    hole.absellipse(x * .069, .159, .017, .044, 0, PI * 2, false, -.55 * x);
    shape.holes.push(hole);
  }
  const mesh = new THREE.ShapeGeometry(shape, 3);
  const p = mesh.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, .48 * Math.abs(x) + .55 * y * y + x * y * .3);
  }
  mesh.computeVertexNormals();
  return mesh;
}

/** All dimensions are local metres, Y up. Authored from primitives so that
 * Studio and published rooms have no additional model download or decoder. */
export function createDesignObject(type: DecorId, potColor: PlantPotFinish = "light", map?: FinishMap) {
  const group = new THREE.Group();
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (geometry: THREE.BufferGeometry, finish: THREE.Material, x = 0, y = 0, z = 0) => {
    const parts = batches.get(finish) ?? [];
    parts.push(geometry.translate(x, y, z));
    batches.set(finish, parts);
  };

  if (type === "lounge-chair") {
    const fabric = surface("#c8bcaa", .89, 0, { sheen: .65, sheenColor: new THREE.Color("#f7eddc") });
    const wood = surface("#573824", .43, 0, { clearcoat: .16 });
    add(box(.93, .085, .82, .026), wood, 0, .322);
    add(box(.83, .195, .81, .087, 4), fabric, 0, .449, .026);
    add(box(.94, .72, .195, .087, 4).rotateX(-.14), fabric, 0, .721, -.327);
    for (const side of sides) {
      add(box(.16, .43, .76, .073, 3), fabric, side * .45, .57, .025);
      for (const z of sides)
        add(new THREE.CylinderGeometry(.049, .029, .318, 16), wood, side * .38, .159, z * .328);
    }
  } else if (type === "leather-bench" || type === "gallery-bench") {
    const legacy = type === "gallery-bench";
    const leather = surface(legacy ? "#776a5b" : "#80583f", .44, 0, {
      clearcoat: .14, clearcoatRoughness: .48, sheen: .3, sheenColor: new THREE.Color("#bd8a64"),
    });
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
    const wood = surface("#eed7bc", .45, 0, { map: map?.("walnut") ?? null, clearcoat: .17 });
    const seat = turned([[0,.53],[.31,.53],[.34,.539],[.356,.56],[.356,.601],[.346,.619],[.319,.63],[.28,.627],[.19,.611],[0,.605]], 56);
    // Keep the seat cut from one board, rather than pinching the grain at its centre.
    const {position, uv} = seat.attributes;
    for (let i = 0; i < position.count; i++)
      uv.setXY(i, .5 + position.getX(i), position.getZ(i) + position.getY(i));
    add(seat, wood);
    for (let i = 0; i < 3; i++)
      add(turned([[0,0],[.03,0],[.037,.008],[.046,.46],[.05,.557],[0,.557]], 20)
        .rotateZ(.16).translate(.273, .006, 0).rotateY(2 * PI * i / 3), wood);
  } else if (type === "stone-table") {
    const stone = surface("#ebe5da", .52, 0, { map: map?.("travertine-floor") ?? null });
    add(box(1.34, .106, .84, .047, 5), stone, 0, .437);
    for (const x of sides)
      add(turned([[0,0],[.201,0],[.219,.018],[.22,.034],[.172,.343],[.164,.357],[.147,.357],[.147,.40]], 40), stone, x * .38);
  } else if (type === "light-column") {
    const metal = brass();
    const opal = surface("#ede3d1", .38, 0, { emissive: "#ffdc9e", emissiveIntensity: .65 });
    add(turned([[0,0],[.29,0],[.299,.014],[.299,.035],[.268,.065],[.179,.073],[.179,.131],[.16,.14],[0,.14]]), metal);
    add(new THREE.CylinderGeometry(.16, .16, 1.46, 40), opal, 0, .86);
    add(turned([[0,1.58],[.18,1.58],[.18,1.611],[.165,1.62],[0,1.62]]), metal);
    for (let i = 0; i < 12; i++) {
      const a = i * PI / 6;
      add(new THREE.CylinderGeometry(.007, .007, 1.46, 6), metal, cos(a) * .166, .86, sin(a) * .166);
    }
  } else if (type === "rope-barrier") {
    const metal = brass();
    for (const side of sides) {
      const x = .872 * side;
      add(turned([[0,0],[.24,0],[.245,.02],[.215,.06],[.093,.082],[.063,.107],[.043,.16],
        [.032,.864],[.058,.879],[.058,.916],[.044,.93],[0,.93]], 28), metal, x);
      add(new THREE.SphereGeometry(.081, 20, 12), metal, x, .976);
    }
    const cord = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-.872,.94,0), new THREE.Vector3(0,.44,0), new THREE.Vector3(.872,.94,0));
    add(new THREE.TubeGeometry(cord, 32, .036, 12), surface("#6c2825", .74, 0, { sheen: .38, sheenColor: new THREE.Color("#bd6d5b") }));
  } else if (type === "arc-lamp") {
    const metal = surface("#1f211e", .26, .84, { clearcoat: .25 });
    const gold = brass();
    add(turned([[0,0],[.42,0],[.43,.014],[.43,.037],[.389,.074],[.35,.082],[0,.082]], 48), metal);
    add(turned([[.33,.08],[.33,.089],[.055,.089],[.055,.212],[.026,.218]], 40), gold);
    const arc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0,.08,0), new THREE.Vector3(0,1.68,0), new THREE.Vector3(.32,2.52,0), new THREE.Vector3(1.05,2.722,0),
    ]);
    add(new THREE.TubeGeometry(arc, 44, .026, 12), metal);
    add(turned([[.389,2.36],[.3,2.568],[.207,2.684],[.173,2.698],[.04,2.698],[.04,2.75],[0,2.75]], 48), metal, 1.05);
    add(turned([[0,2.68],[.164,2.68],[.192,2.665],[.285,2.56],[.367,2.37],[.367,2.35],[.39,2.35],[.39,2.37],[.375,2.37]], 48), gold, 1.05);
    add(new THREE.SphereGeometry(.108, 24, 16), surface("#fff2d3", .28, 0, { emissive: "#ffbf72", emissiveIntensity: 2.4 }), 1.05, 2.384);
    add(new THREE.CylinderGeometry(.006, .006, .57, 8), metal, .906, 2.4);
    add(new THREE.SphereGeometry(.019, 10, 8), gold, .906, 2.11);
    const glow = new THREE.PointLight("#ffd39a", 4.6, 5.2, 1.8);
    glow.position.set(1.05, 2.39, 0);
    group.add(glow);
  } else if (type === "pedestal") {
    const marble = surface("#f5f2ea", .31, 0, { map: map?.("marble") ?? null, clearcoat: .28, clearcoatRoughness: .34 });
    const bronze = surface("#493c2d", .38, .71);
    add(box(.766,.066,.766,.011), bronze, 0, .033);
    add(box(.84,1.12,.84,.019,3), marble, 0, .62);
    add(box(.797,.035,.797,.009), bronze, 0, 1.189);
    add(box(.94,.07,.94,.017,3), marble, 0, 1.235);
    add(box(.266,.105,.013,.005), brass(), 0, .786, .426);
  } else if (type === "stone-sculpture") {
    const stone = surface("#f2eadb", .49, 0, { map: map?.("travertine") ?? null, clearcoat: .1 });
    const bronze = brass();
    add(turned([[0,0],[.51,0],[.53,.014],[.53,.046],[.49,.072],[0,.072]]), bronze);
    add(turned([[0,.07],[.42,.07],[.427,.096],[.355,.583],[.349,.596],[0,.596]], 48), stone);
    add(turned([[0,.595],[.31,.595],[.31,.61],[.297,.619],[0,.619]]), bronze);
    // Hand-shaped continuous loop with a twisting aperture and a broad foot.
    const loop = new THREE.TorusGeometry(.35, .15, 20, 96);
    const p = loop.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      p.setXYZ(i, x * (.87 - .4 * y) + y * .37, y * 1.1, z * (1.2 - y) + .8 * x * y);
    }
    loop.computeVertexNormals();
    add(loop, stone, 0, 1.152);
  } else {
    addBotanical(type, potColor, add, map?.("ceramic") ?? null);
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
    add(turned([[0,0],[.23,0],[.25,.04],[.3,.061],[.34,.116],[.374,.22],[.38,.33],[.36,.5],[.32,.66],
      [.27,.797],[.195,.94],[.143,1.065],[.13,1.15],[.14,1.185],[.138,1.199],[.116,1.199],[.106,1.152],[.136,1.01],[0,.91]], 48), ceramic);
  } else {
    ceramic.name = "plant-pot";
    const scale = snake ? .685 : 1;
    add(turned([[0,0],[.257,0],[.264,.012],[.264,.034],[.284,.038],[.299,.063],[.364,.546],
      [.367,.598],[.362,.62],[.35,.629],[.333,.629],[.321,.617],[.316,.56],[.311,.52]])
      .scale(scale,scale,scale), ceramic);
    add(new THREE.CylinderGeometry(.315,.309,.035,36).scale(scale,scale,scale),
      surface("#251c10", 1), 0, .539 * scale);
  }
  const broad = !vase && !snake && !olive;
  const split = broad ? splitLeaf() : null;
  const stem = surface(broad ? "#395331" : "#624b34", .86);
  const leaves = surface(broad ? "#3d693d" : snake ? "#597342" : olive ? "#68784a" : "#b18d5c", .64, 0, {
    side: THREE.DoubleSide, vertexColors: !broad, sheen: .19, sheenColor: new THREE.Color("#b5be8c"),
  });
  const count = snake ? 15 : olive ? 15 : vase ? 6 : 14;
  if (olive) add(turned([[.041,.53],[.031,1.04],[.014,1.52],[.002,1.71]], 12), stem);
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + .31 + .19 * sin(7 * i);
    const radial = (r: number, y: number) => new THREE.Vector3(sin(a) * r, y, cos(a) * r);
    if (snake) {
      const t = i / count;
      add(blade(.66 - t * .25, .045, .045 + .12 * t, i, true).rotateY(a), leaves, ...radial(.04 + .123 * t, .361).toArray());
      continue;
    }
    const root = radial(0, vase ? .984 : broad ? .53 : .77 + i * .05);
    const reach = vase ? .255 : broad ? .224 : .43;
    const height = vase ? 1.966 + .107 * i
      : broad ? .816 + i * (type === "ficus" ? .077 : .056) : 1.135 + i * .042;
    const tip = radial(reach * (1 - i / count * .65 + .13 * sin(i * 6.72)), height);
    const curve = new THREE.QuadraticBezierCurve3(root, radial(reach * .25, height - .21), tip);
    add(new THREE.TubeGeometry(curve, 8, broad ? .011 : .008, 6), stem);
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
