import * as THREE from "three";
import { publicAssetUrl } from "../../../services/publicAssetUrl";
import type { GalleryDraft, WallFinish, FloorFinish, CeilingFinish } from "../types";
import { loadSceneTexture } from "./sceneReadiness";

export type RoomSurfaceRole = "wall" | "floor" | "ceiling";
type SurfaceKind = WallFinish | FloorFinish;

export const wallColors = {
  chalk: "#dfdcd4",
  warm: "#b86f58",
  travertine: "#d7cbb6",
  linen: "#c8c0b3",
  charcoal: "#292b29",
  microcement: "#8f8a80",
  limestone: "#d2a257",
  "oak-slats": "#b89162",
  "light-concrete": "#c8c9c7",
  "black-slats": "#252625",
  "marble-wall": "#e8e6df",
  "dark-stone": "#24332d",
  sage: "#8c9b88",
  "ink-blue": "#344752",
  "dusty-rose": "#b98f89",
  sand: "#c7b697",
};

export const floorColors = {
  concrete: "#777672",
  oak: "#49382b",
  terrazzo: "#a7a299",
  marble: "#d8d4cb",
  "black-marble": "#101111",
  walnut: "#4b2c1d",
  "dark-oak": "#26211d",
  microcement: "#afa18d",
  slate: "#262927",
  "dark-concrete": "#444644",
  "travertine-floor": "#d7c5a8",
  cork: "#aa8153",
  terracotta: "#a65f43",
  "basalt-terrazzo": "#303536",
  parquet: "#b58b61",
};
const surfaceAssets: Partial<Record<SurfaceKind, string>> = {
  chalk: "./assets/materials/aura-chalk-plaster-v5.webp",
  warm: "./assets/materials/aura-clay-limewash-v5.webp",
  charcoal: "./assets/materials/aura-graphite-concrete-v5.webp",
  marble: "./assets/materials/aura-calacatta-marble-v4.webp",
  "black-marble": "./assets/materials/aura-nero-marquina-v2.webp",
  walnut: "./assets/materials/aura-american-walnut-v2.webp",
  "dark-oak": "./assets/materials/aura-smoked-oak-v2.webp",
  oak: "./assets/materials/premium-v3/natural-oak.webp",
  terrazzo: "./assets/materials/aura-light-terrazzo-v3.webp",
  concrete: "./assets/materials/premium-v3/honed-concrete.webp",
  travertine: "./assets/materials/aura-roman-travertine-v2.webp",
  microcement: "./assets/materials/aura-greige-microcement-v5.webp",
  limestone: "./assets/materials/aura-golden-sandstone-v4.webp",
  "oak-slats": "./assets/materials/aura-light-oak-slats-v3.webp",
  slate: "./assets/materials/aura-black-slate-v3.webp",
  "dark-concrete": "./assets/materials/aura-graphite-concrete-v5.webp",
  "travertine-floor": "./assets/materials/premium-v3/honed-limestone.webp",
  "light-concrete": "./assets/materials/aura-light-concrete-v5.webp",
  "black-slats": "./assets/materials/aura-black-oak-slats-v3.webp",
  "marble-wall": "./assets/materials/aura-calacatta-marble-v4.webp",
  "dark-stone": "./assets/materials/aura-green-stone-v4.webp",
};

export function createSurfaceTexture(kind: SurfaceKind, base: string, anisotropy = 8) {
  const asset = surfaceAssets[kind];
  if (asset) {
    // Keep the selected colour and its independent relief on a failed image
    // request. Reuse the tracked texture so already-mounted surfaces update.
    const texture: THREE.Texture = loadSceneTexture(publicAssetUrl(asset), undefined, () => {
      const sample = document.createElement("canvas");
      sample.width = sample.height = 1;
      const paint = sample.getContext("2d");
      if (!paint) return;
      paint.fillStyle = base;
      paint.fillRect(0, 0, 1, 1);
      texture.image = sample;
      texture.needsUpdate = true;
    });
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = anisotropy;
    return texture;
  }
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Surface texture could not be created.");
  context.fillStyle = base;
  context.fillRect(0, 0, size, size);
  let seed = kind
    .split("")
    .reduce((total, letter) => total + letter.charCodeAt(0), 17);
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  if (["cork", "terracotta", "basalt-terrazzo", "parquet"].includes(kind)) {
    const tile = kind === "terracotta";
    const parquet = kind === "parquet";
    if (tile || parquet) {
      const step = tile ? 128 : 32;
      context.fillStyle = tile ? "#897c69" : "#59412d";
      context.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y += step) {
        for (let x = 0; x < size; x += step) {
          const variation = random();
          context.fillStyle = tile ? `hsl(17 43% ${46 + variation * 4}%)` : `hsl(31 35% ${48 + variation * 5}%)`;
          const joint = tile ? 1 : .15;
          context.fillRect(x + joint, y + joint, step - joint * 2, step - joint * 2);
          if (parquet) {
            context.strokeStyle = "#42271520";
            context.lineWidth = .35;
            for (let line = 3; line < step; line += 4) {
              context.beginPath();
              const vertical = (Math.floor(x / step) + Math.floor(y / step)) % 2;
              context.moveTo(x + (vertical ? line : 0), y + (vertical ? 0 : line));
              context.lineTo(x + (vertical ? line : step), y + (vertical ? step : line));
              context.stroke();
            }
          }
        }
      }
    }
    for (let grain = 0; grain < (kind === "cork" ? 11000 : 2400); grain++) {
      const chip = kind === "basalt-terrazzo";
      context.fillStyle = chip
        ? ["#8c8171", "#626c69", "#7c7367", "#1a2425"][Math.floor(random() * 4)]
        : random() > .5 ? "#ffedd428" : "#37241528";
      const radius = chip ? 1 + random() * 4 : .5 + random() * 2;
      const x = random() * size, y = random() * size;
      context.beginPath();
      context.moveTo(x - radius, y);
      context.lineTo(x, y - radius);
      context.lineTo(x + radius, y + radius * .7);
      context.closePath();
      context.fill();
    }
  } else if (kind === "linen") {
    for (let x = 0; x < size; x += 4) {
      context.fillStyle = x % 8 ? "#ffffff12" : "#332d2515";
      context.fillRect(x, 0, 1, size);
    }
    for (let y = 0; y < size; y += 4) {
      context.fillStyle = y % 8 ? "#ffffff0e" : "#332d2512";
      context.fillRect(0, y, size, 1);
    }
    for (let fibre = 0; fibre < 1800; fibre++) {
      context.fillStyle = random() > 0.5 ? "#fffdf50d" : "#312c2610";
      context.fillRect(
        random() * size,
        random() * size,
        0.4 + random() * 1.2,
        0.4 + random() * 2,
      );
    }
  } else {
    for (let patch = 0; patch < 70; patch++) {
      const u = random() * size;
      const v = random() * size;
      const radius = 8 + random() * 40;
      const tint = random() > 0.5 ? "#ffffff0a" : "#1515130b";
      // Continue each plaster wash across edges, including corners.
      const wrap = (p: number) => p < radius ? [p, p + size] : p + radius > size ? [p, p - size] : [p];
      for (const x of wrap(u)) for (const y of wrap(v)) {
        const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
        gradient.addColorStop(0, tint);
        gradient.addColorStop(1, "#00000000");
        context.fillStyle = gradient;
        context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      }
    }
    for (let grain = 0; grain < 1350; grain++) {
      const light = random() > 0.5;
      context.fillStyle = light
        ? `rgba(255,252,242,${0.012 + random() * 0.025})`
        : `rgba(20,20,18,${0.012 + random() * 0.028})`;
      const grainSize = 0.35 + random();
      context.fillRect(random() * size, random() * size, grainSize, grainSize);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

// Nominal metres per swatch, relief in metres, base roughness and top coat.
// Matte substrates skip clearcoat, including its extra area-light shader pass.
type Finish = [tile: number, bump: number, roughness: number, coat?: number, coatRoughness?: number];
const wallFinish: Record<WallFinish, Finish> = {
  chalk: [3, .0014, .89],
  warm: [3, .002, .9],
  travertine: [4, .0022, .73],
  linen: [1, .0018, .97],
  charcoal: [3, .0014, .8],
  microcement: [3, .0015, .76],
  limestone: [3, .0024, .86],
  "oak-slats": [2, .002, .66],
  "light-concrete": [3, .0015, .83],
  "black-slats": [2, .002, .7],
  "marble-wall": [3.6, .0008, .37, .2, .32],
  "dark-stone": [3, .002, .62],
  sage: [2, .0016, .9],
  "ink-blue": [2, .0007, .74],
  "dusty-rose": [2, .0018, .92],
  sand: [2, .0016, .9],
};
const floorFinish: Record<FloorFinish, Finish> = {
  concrete: [3, .0015, .42, .12, .36],
  oak: [2.4, .0012, .48, .13, .43],
  terrazzo: [2, .0015, .41, .15, .34],
  marble: [3, .0006, .28, .38, .21],
  "black-marble": [3, .0006, .28, .4, .22],
  walnut: [2.4, .0012, .46, .14, .4],
  "dark-oak": [2.6, .0012, .42, .16, .37],
  microcement: [3, .0015, .54, .06, .48],
  slate: [2.4, .003, .71],
  "dark-concrete": [3, .0015, .44, .17, .35],
  "travertine-floor": [3, .0015, .43, .14, .38],
  cork: [1, .0025, .89],
  terracotta: [1.6, .003, .75],
  "basalt-terrazzo": [1.5, .001, .42, .16, .33],
  parquet: [4, .0016, .47, .12, .42],
};

const ceilingFinish: Record<CeilingFinish, [WallFinish, string, string, number]> = {
  gallery: ["chalk", "#f7f6f1", "#fffaf0", .045],
  warm: ["chalk", "#e3c9a0", "#ffe4bb", .052],
  dark: ["charcoal", "#bfc2bd", "#585a53", .06],
  skylight: ["chalk", "#edf3f4", "#dceeff", .065],
  vaulted: ["travertine", "#eee7db", "#ede6d9", .025],
};

// Immutable samples only. Each room owns its sampler and GPU lifetime. Three
// reads height from red and roughness from green, so one RG8 upload serves both.
const detailSamples = new Map<SurfaceKind, Uint8Array>();
function reliefSamples(kind: SurfaceKind) {
  const cached = detailSamples.get(kind);
  if (cached) return cached;
  const bytes = new Uint8Array(256 * 256 * 2);
  const wood = ["oak", "walnut", "dark-oak", "parquet", "oak-slats", "black-slats"].includes(kind);
  const stone = ["travertine", "limestone", "slate", "dark-stone", "travertine-floor"].includes(kind);
  // Spacing of the dark reveals measured on the two 1536px scans, in
  // 256px relief texels. The scans have different pitches and edge trims.
  const pitch = kind === "oak-slats" ? 15.35 : kind === "black-slats" ? 16.05 : 0;
  let seed = 97;
  for (const letter of kind) seed = (seed * 31 + letter.charCodeAt(0)) >>> 0;
  let index = 0;
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const grain = (seed / 4294967296 - .5) * (kind === "cork" ? 56 : stone ? 40 : wood ? 24 : 30);
      let relief = grain;
      if (wood) {
        // All the timber scans run along V. Rotate both samplers together.
        const along = kind !== "parquet" || ((x >> 4) + (y >> 4)) % 2;
        const u = along ? x : y, v = along ? y : x;
        relief += Math.sin(u * Math.PI / 4 + Math.sin(v * Math.PI / 128) * 1.5) * 11;
        if (pitch && Math.abs(Math.round((x + 2.3) / pitch) * pitch - x - 2.3) < 1.4) relief -= 90;
        if (kind === "oak" && x % 32 === 31) relief -= 40;
        if (kind === "parquet" && ((x + 1) % 16 < 2 || (y + 1) % 16 < 2)) relief -= 16;
      } else if (kind === "terracotta" && ((x + 1) % 64 < 2 || (y + 1) % 64 < 2)) relief -= 58;
      else if (kind === "linen") relief += (1 - x % 2 - y % 2) * 17;
      else if (stone && seed < 100000000) relief -= 40;
      bytes[index++] = 128 + relief;
      bytes[index++] = Math.min(255, 229 + grain * .08 - relief * .52);
    }
  }
  detailSamples.set(kind, bytes);
  return bytes;
}

function surfaceDetail(kind: SurfaceKind, map: THREE.Texture) {
  const detail = new THREE.DataTexture(reliefSamples(kind), 256, 256, THREE.RGFormat);
  detail.generateMipmaps = true;
  detail.minFilter = THREE.LinearMipmapLinearFilter;
  detail.magFilter = THREE.LinearFilter;
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  detail.anisotropy = Math.min(2, map.anisotropy);
  detail.flipY = map.flipY;
  detail.repeat.copy(map.repeat);
  detail.offset.copy(map.offset);
  detail.center.copy(map.center);
  detail.rotation = map.rotation;
  if (!["terracotta", "parquet", "linen", "oak", "oak-slats", "black-slats"].includes(kind))
    detail.repeat.multiplyScalar(4);
  detail.needsUpdate = true;
  return detail;
}

export function roomFinish(draft: GalleryDraft, role: RoomSurfaceRole, anisotropy: number) {
  const [ceiling, tint, emissive, glow] = ceilingFinish[draft.ceiling ?? "gallery"];
  const floor = role === "floor";
  const wall = role === "wall" ? draft.wall : ceiling;
  const kind = floor ? draft.floor : wall;
  const [tile, bumpScale, roughness, clearcoat = 0, clearcoatRoughness = .6] =
    floor ? floorFinish[draft.floor] : wallFinish[wall];
  const map = createSurfaceTexture(kind, floor ? floorColors[draft.floor] : wallColors[wall], anisotropy);
  map.repeat.setScalar(1 / tile);
  if (kind === "dark-oak") map.rotation = Math.PI / 2;
  const detail = surfaceDetail(kind, map);
  return {
    map, bumpMap: detail, roughnessMap: detail, bumpScale, roughness, clearcoat, clearcoatRoughness,
    color: role === "ceiling" ? tint : floor && kind === "marble" && draft.templateId === "pavilion"
      ? "#e9e5dd" : "#ffffff",
    emissive: role === "ceiling" ? emissive : "#000000",
    emissiveIntensity: role === "ceiling" ? glow : 0,
    envMapIntensity: floor ? .72 : .3,
    metalness: 0,
  };
}

export type RoomFinishes = Record<RoomSurfaceRole, ReturnType<typeof roomFinish>>;

// Planar projection for the procedural fallback. Preserve local hanging axes,
// vertex positions and collision geometry while matching Blender's metric UVs.
export function projectRoomUv(geometry: THREE.BufferGeometry) {
  const { position, normal, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(normal.getX(i)), y = Math.abs(normal.getY(i)), z = Math.abs(normal.getZ(i));
    uv.setXY(i, x > z && x > y ? position.getZ(i) : position.getX(i),
      y > x && y > z ? position.getZ(i) : position.getY(i));
  }
}

export function prepareRoomMaterial(
  material: THREE.MeshPhysicalMaterial,
  geometry: THREE.BufferGeometry,
  finishes: RoomFinishes,
  anisotropy: number,
) {
  const role: unknown = material.userData.surfaceRole;
  if (role === "wall" || role === "floor") {
    // Undo glTF's top-left V origin before rescaling UV0 to metres. UV1
    // retains the original origin for the imported AO atlas.
    const uv = geometry.attributes.uv;
    const metres = material.userData.tile_metres ?? 1;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * metres, (1 - uv.getY(i)) * metres);
    if (material.map !== finishes[role].map) {
      // A stale normal map would suppress the new bump map in Three.
      for (const key of ["map", "normalMap", "bumpMap", "roughnessMap", "metalnessMap"] as const) {
        material[key]?.dispose();
        material[key] = null;
      }
    }
    material.setValues(finishes[role]);
    material.aoMapIntensity = .9;
  } else if (material.name.includes("Rooflight diffuse sky")) {
    material.color.set("#000000");
    material.emissive.set("#d7e7fa");
    material.emissiveIntensity = 1.4;
  } else if (material.map && !material.normalMap && !material.bumpMap && !material.roughnessMap) {
    // Timber joinery, limestone plinths and authored ceiling finishes.
    const kind = material.map.name.includes("oak") || /oak|walnut/i.test(material.name)
      ? "dark-oak" : material.name === "Ceiling finish" ? "chalk" : "limestone";
    material.map.anisotropy = anisotropy;
    material.bumpMap = material.roughnessMap = surfaceDetail(kind, material.map);
    material.bumpScale = .0015;
    if (material.name.includes("Dark mineral plinth")) {
      material.color.multiplyScalar(1.45);
      material.roughness = .33;
      material.clearcoat = .32;
      material.clearcoatRoughness = .22;
      material.emissive.set("#10100f");
    }
  }
}
