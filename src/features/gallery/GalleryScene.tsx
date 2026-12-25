import { mountScannedRoom, openWalkPosition, scannedColliders, scannedWall, scanTint } from "./scene/scannedRoom";
import { projectRoomProbe } from "./scene/roomProbe";
import { addCoffers } from "./scene/cofferedCeiling";
import { addFloorContact } from "./scene/floorContact";
import { createSpotFixtures, fitRoomKey } from "./scene/spotFixtures";
import { prepareAreaLighting } from "./scene/areaLighting";
import {
  createSurfaceTexture, floorColors, wallColors, prepareRoomMaterial, projectRoomUv, roomFinish,
  type RoomFinishes, type RoomSurfaceRole,
} from "./scene/roomFinishes";
import { createFirstPersonWalk } from './scene/firstPersonWalk';
import { arrangeZoomLimit, fitArrangeCamera } from "./scene/arrangeCamera";
import { defaultWalkPace } from "./scene/walkPreferences";
import { createStoryArchitecture } from "./scene/storyArchitecture";
import { storyReveals } from "../landing/scrollStoryModel";
import { cameraTourTiming, cameraTourFrame, dollyProgress, type TourTiming } from "./scene/cameraMotion";
import roomIntroductions from "./scene/roomIntroductions.json";
import { loadSceneTexture, sceneTextures, waitForSceneTextures } from "./scene/sceneReadiness";
import { createDesignObject } from "./scene/designObjects";
import { createMountGeometry } from "./scene/artworkMount";
import { memo, useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { finiteEnvironmentCapture } from "./scene/finiteEnvironment";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { isShortGalleryWall, type DecorPlacement, type GalleryDraft, type WallId } from "./types";
import { artworkPresentationMetrics } from "./artworkPresentation";
import { getTemplate } from "./templates";
import {
  createAdaptiveDpr,
  createPlanarCollisionSystem,
  getRenderQuality,
  planarCollidersFromAuthoredNodes,
  planarCollidersFromObjects,
  type PlanarCollisionSystem,
  type SceneBounds as Bounds,
} from "./scene/runtimeQuality";
import {
  PAVILION_ZONES,
  pavilionZoneCamera,
  type PavilionZoneId,
} from "./scene/pavilionZones";
import {
  normalizeDannyLight,
  selectDannyAuthoredLights,
} from "./scene/dannyLighting";
import { roomLightingProfile } from "./scene/roomLighting";
import { premiumQualityForTier } from "./scene/premiumQuality";
import { attachPremiumEnvironment, premiumEnvironmentRequested, type PremiumEnvironmentHandle } from "./scene/premiumEnvironment";
import { VisitorControls } from "./VisitorControls";
import { publicAssetUrl } from "../../services/publicAssetUrl";
import { trackTelemetry } from "../../services/telemetry";
import {
  IDLE_VISITOR_TOUR,
  type VisitorTourState,
} from "./visitorTourState";
import {
  VISITOR_KEYBOARD_HINT,
} from "./visitorKeyboard";

const PAVILION_DIVIDER_WIDTH = 14;
const PAVILION_DIVIDER_Z = 0;
const VISITOR_EYE_HEIGHT = 1.75;
const configureMeshoptWorkers = MeshoptDecoder.useWorkers;
let meshoptWorkerCount = 0;

function ensureMeshoptWorkers() {
  if (meshoptWorkerCount) return meshoptWorkerCount;
  try {
    meshoptWorkerCount = Math.max(
      1,
      Math.min(2, (navigator.hardwareConcurrency || 4) - 1),
    );
    configureMeshoptWorkers(meshoptWorkerCount);
  } catch {
    meshoptWorkerCount = 0;
  }
  return meshoptWorkerCount;
}

function disposeObjectTree(root: THREE.Object3D, retained = new Set<THREE.Texture>()) {
  const released = new Set<THREE.Material>();
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh || object instanceof THREE.SpotLight || object instanceof THREE.DirectionalLight)
      object.dispose();
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    materials.filter(Boolean).forEach((raw) => {
      const material = raw as THREE.Material;
      if (released.has(material)) return;
      released.add(material);
      Object.values(material).forEach((value) => {
        if (value instanceof THREE.Texture && !retained.has(value)) {
          retained.add(value);
          value.dispose();
        }
      });
      material.dispose();
    });
  });
}
const WALLS: Record<
  WallId,
  {
    position: (
      x: number,
      y: number,
      w: number,
      d: number,
    ) => [number, number, number];
    rotation: [number, number, number];
  }
> = {
  north: {
    position: (x, y, _w, d) => [x, y, -d / 2 + 0.035],
    rotation: [0, 0, 0],
  },
  south: {
    position: (x, y, _w, d) => [x, y, d / 2 - 0.035],
    rotation: [0, Math.PI, 0],
  },
  west: {
    position: (x, y, w) => [-w / 2 + 0.035, y, x],
    rotation: [0, Math.PI / 2, 0],
  },
  east: {
    position: (x, y, w) => [w / 2 - 0.035, y, x],
    rotation: [0, -Math.PI / 2, 0],
  },
  "divider-front": {
    position: (x, y) => [x, y, PAVILION_DIVIDER_Z + 0.13],
    rotation: [0, 0, 0],
  },
  "divider-back": {
    position: (x, y) => [x, y, PAVILION_DIVIDER_Z - 0.13],
    rotation: [0, Math.PI, 0],
  },
  "north-cross-west": { position: (x, y, w, d) => [-w * .375 + x, y, -d * .2 + .175], rotation: [0, 0, 0] },
  "north-room-west": { position: (x, y, w, d) => [-w * .375 + x, y, -d * .2 - .175], rotation: [0, Math.PI, 0] },
  "north-cross-east": { position: (x, y, w, d) => [w * .375 + x, y, -d * .2 + .175], rotation: [0, 0, 0] },
  "north-room-east": { position: (x, y, w, d) => [w * .375 + x, y, -d * .2 - .175], rotation: [0, Math.PI, 0] },
  "south-cross-west": { position: (x, y, w, d) => [-w * .375 + x, y, d * .2 - .175], rotation: [0, Math.PI, 0] },
  "south-room-west": { position: (x, y, w, d) => [-w * .375 + x, y, d * .2 + .175], rotation: [0, 0, 0] },
  "south-cross-east": { position: (x, y, w, d) => [w * .375 + x, y, d * .2 - .175], rotation: [0, Math.PI, 0] },
  "south-room-east": { position: (x, y, w, d) => [w * .375 + x, y, d * .2 + .175], rotation: [0, 0, 0] },
};

function artworkLightPose(
  artwork: GalleryDraft["artworks"][number],
  w: number,
  d: number,
  h: number,
) {
  const [x, y, z] = WALLS[artwork.wall].position(
    artwork.x,
    artwork.y,
    w,
    d,
  );
  const target = new THREE.Vector3(x, y, z);
  const source = target.clone();
  const wallRotation = WALLS[artwork.wall].rotation[1];
  const wallOffset = isShortGalleryWall(artwork.wall) ? 2 : 2.25;
  source.x += Math.sin(wallRotation) * wallOffset;
  source.y = h - 0.35;
  source.z += Math.cos(wallRotation) * wallOffset;
  source.x = THREE.MathUtils.clamp(source.x, -w / 2 + 0.5, w / 2 - 0.5);
  source.z = THREE.MathUtils.clamp(source.z, -d / 2 + 0.5, d / 2 - 0.5);
  return { source, target };
}
function createWoodFrameTexture(dark = false) {
  const surface = document.createElement("canvas");
  surface.width = 192;
  surface.height = 48;
  const context = surface.getContext("2d");
  if (!context) return null;
  context.fillStyle = dark ? "#583c2e" : "#bf9060";
  context.fillRect(0, 0, surface.width, surface.height);
  for (let line = 0; line < 18; line += 1) {
    const y = 2 + line * 2.7;
    context.beginPath();
    for (let x = 0; x <= surface.width; x += 4) {
      const wave = Math.sin(x * 0.055 + line * 1.7) * (0.7 + (line % 3) * 0.35);
      if (x === 0) context.moveTo(x, y + wave);
      else context.lineTo(x, y + wave);
    }
    context.strokeStyle = dark
      ? `rgba(15, 8, 5, ${0.12 + (line % 4) * 0.018})`
      : `rgba(58, 31, 16, ${0.1 + (line % 4) * 0.018})`;
    context.lineWidth = line % 5 === 0 ? 1.2 : 0.65;
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 1);
  texture.anisotropy = 4;
  return texture;
}
function showSceneError(
  element: HTMLElement,
  message = "This Space needs WebGL. Please enable hardware acceleration or open it in a current browser.",
) {
  const notice = document.createElement("div");
  const label = document.createElement("span");
  const detail = document.createElement("p");
  notice.className = "scene-error";
  label.textContent = "3D VIEW UNAVAILABLE";
  detail.textContent = message;
  notice.append(label, detail);
  element.appendChild(notice);
  return () => notice.remove();
}

function createPotTexture(light: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = light ? "#b9aa91" : "#29251f";
  context.fillRect(0, 0, 192, 192);
  let seed = light ? 37 : 71;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let index = 0; index < 950; index++) {
    const value = light
      ? random() > 0.5
        ? 255
        : 62
      : random() > 0.5
        ? 152
        : 8;
    context.fillStyle = `rgba(${value},${value},${value},${0.018 + random() * 0.055})`;
    const size = 0.35 + random() * 1.4;
    context.fillRect(random() * 192, random() * 192, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 1.5);
  return texture;
}

function createDecor(item: DecorPlacement, selected: boolean) {
  const group = new THREE.Group();
  const body = createDesignObject(item.type, item.potColor, kind => {
    if (kind === "ceramic") return createPotTexture(item.type === "floor-vase" || item.potColor !== "black");
    const texture = createSurfaceTexture(kind, kind === "travertine" ? wallColors[kind] : floorColors[kind]);
    texture.repeat.setScalar(kind === "walnut" ? .38 : .55);
    return texture;
  });
  group.add(body);
  addFloorContact(group, item.type);
  const markerRadius =
    item.type === "gallery-bench" || item.type === "leather-bench"
      ? 1.25
      : item.type === "rope-barrier"
        ? 1.08
      : item.type === "stone-sculpture"
        ? 0.68
        : item.type === "floor-vase" || item.type === "snake-plant"
          ? 0.52
          : 0.46;
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(markerRadius, markerRadius + 0.07, 42),
    new THREE.MeshBasicMaterial({ color: "#d9ff43", side: THREE.DoubleSide }),
  );
  marker.name = "decor-selection-marker";
  marker.rotation.x = -Math.PI / 2;
  marker.position.y = 0.015;
  marker.visible = selected;
  marker.userData.noWalkCollision = true;
  marker.raycast = () => {};
  group.add(marker);
  group.position.set(item.x, 0, item.z);
  group.rotation.y = item.rotation;
  group.scale.setScalar(item.scale);
  group.traverse((child) => {
    child.userData.decorId = item.id;
  });
  return group;
}

const downlightOffsets = [-.27, 0, .27];

function rebuildCeilingDetails(
  group: THREE.Group,
  finish: NonNullable<GalleryDraft["ceiling"]>,
  { templateId, scan }: GalleryDraft,
  w: number,
  d: number,
  h: number,
) {
  [...group.children].forEach((child) => {
    group.remove(child);
    disposeObjectTree(child);
  });
  group.name = `room-ceiling-${finish}`;
  // Keep the residential fixtures flush with the ceiling, even as art moves.
  if (scan && finish === "gallery") {
    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(.062, .062, .012, 24),
      new THREE.MeshBasicMaterial({ color: "#fff8e6" }),
    );
    for (const x of downlightOffsets) {
      lens.position.set(x * w, h - .018, -d * .08);
      group.add(lens.clone());
    }
    return;
  }
  // The Forum has its own vaulted daylight spine in the default GLB
  // and a second rooflight in the fallback. Other presets need their trim.
  if (templateId === "pavilion" && finish === "skylight") return;
  const trimMaterial = new THREE.MeshPhysicalMaterial({
    color: finish === "warm" ? "#8d7452" : "#252824",
    metalness: finish === "warm" ? 0.45 : 0.72,
    roughness: 0.3,
    clearcoat: 0.25,
  });
  if (finish === "gallery") {
    [-w * 0.2, w * 0.2].forEach((x) => {
      const track = new THREE.Mesh(
        new RoundedBoxGeometry(0.055, 0.055, d * 0.64, 3, 0.012),
        trimMaterial,
      );
      track.position.set(x, h - 0.07, 0);
      group.add(track);
    });
  }
  if (finish === "warm") {
    addCoffers(group, trimMaterial, w, d, h);
    const glow = new THREE.PointLight("#ffd8a4", 3.2, Math.max(w, d) * 0.62, 1.8);
    glow.position.set(0, h - 0.34, 0);
    group.add(glow);
  }
  if (finish === "dark") {
    const ledMaterial = new THREE.MeshStandardMaterial({
      color: "#fff4d7",
      emissive: "#ffd69b",
      emissiveIntensity: 5.2,
      roughness: 0.2,
    });
    const inset = w * (templateId === "pavilion" ? .34 : .24);
    [-inset, 0, inset].forEach((x) => {
      const strip = new THREE.Mesh(
        new RoundedBoxGeometry(0.045, 0.035, d * 0.72, 3, 0.01),
        ledMaterial,
      );
      strip.position.set(x, h - 0.08, 0);
      group.add(strip);
      const glow = new THREE.PointLight("#ffd9a3", 2.2, Math.min(w, d) * 0.6, 1.65);
      glow.position.set(x, h - 0.35, 0);
      group.add(glow);
    });
  }
  if (finish === "skylight") {
    const glass = new THREE.Mesh(
      new RoundedBoxGeometry(w * 0.58, 0.045, d * 0.46, 5, 0.02),
      // This is a backlit diffuser against a solid slab. Transmission
      // would render the full scene twice without revealing anything.
      new THREE.MeshStandardMaterial({
        color: "#c5d5df",
        emissive: "#d8edff",
        emissiveIntensity: 1.35,
        roughness: 0.48,
      }),
    );
    glass.position.set(0, h - 0.065, 0);
    group.add(glass);
    const frameWidth = w * 0.58;
    const frameDepth = d * 0.46;
    [
      [0, -frameDepth / 2, frameWidth + 0.18, 0.08],
      [0, frameDepth / 2, frameWidth + 0.18, 0.08],
      [-frameWidth / 2, 0, 0.08, frameDepth],
      [frameWidth / 2, 0, 0.08, frameDepth],
      [-frameWidth / 6, 0, 0.035, frameDepth],
      [frameWidth / 6, 0, 0.035, frameDepth],
    ].forEach(([x, z, width, depth]) => {
      const frame = new THREE.Mesh(
        new RoundedBoxGeometry(width, 0.09, depth, 3, 0.015),
        trimMaterial,
      );
      frame.position.set(x, h - 0.09, z);
      group.add(frame);
    });
    const daylight = new THREE.RectAreaLight("#e8f4ff", 3.4, frameWidth * 0.8, frameDepth * 0.8);
    daylight.position.set(0, h - 0.22, 0);
    daylight.rotation.x = -Math.PI / 2;
    group.add(daylight);
  }
  if (finish === "vaulted") {
    const width = w * 0.96;
    const depth = d * 0.94;
    const springY = h - Math.min(1.35, h * 0.3);
    const rise = h - 0.09 - springY;
    const xSegments = 32;
    const zSegments = 12;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let zIndex = 0; zIndex <= zSegments; zIndex++) {
      const zRatio = zIndex / zSegments;
      for (let xIndex = 0; xIndex <= xSegments; xIndex++) {
        const xRatio = xIndex / xSegments;
        const x = (xRatio - 0.5) * width;
        const y = springY + Math.sin(xRatio * Math.PI) * rise;
        positions.push(x, y, (zRatio - 0.5) * depth);
        uvs.push(xRatio * width / 4, zRatio * depth / 4);
      }
    }
    for (let zIndex = 0; zIndex < zSegments; zIndex++) {
      for (let xIndex = 0; xIndex < xSegments; xIndex++) {
        const a = zIndex * (xSegments + 1) + xIndex;
        const b = a + 1;
        const c = a + xSegments + 1;
        const dIndex = c + 1;
        indices.push(a, c, b, b, c, dIndex);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const vaultTexture = createSurfaceTexture("travertine", wallColors.travertine);
    vaultTexture.repeat.setScalar(1);
    const vault = new THREE.Mesh(
      geometry,
      new THREE.MeshPhysicalMaterial({
        color: "#eee7d9",
        map: vaultTexture,
        roughness: 0.82,
        clearcoat: 0.01,
        side: THREE.DoubleSide,
      }),
    );
    vault.receiveShadow = true;
    group.add(vault);
    const ribMaterial = new THREE.MeshPhysicalMaterial({
      color: "#c7b79d",
      roughness: 0.68,
      clearcoat: 0.025,
    });
    [-0.34, 0, 0.34].forEach((zRatio) => {
      const points = Array.from({ length: 17 }, (_, index) => {
        const ratio = index / 16;
        return new THREE.Vector3(
          (ratio - 0.5) * width,
          springY + Math.sin(ratio * Math.PI) * rise - 0.025,
          zRatio * depth,
        );
      });
      group.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3(points),
            48,
            0.045,
            10,
            false,
          ),
          ribMaterial,
        ),
      );
    });
  }
}

function createHomeExitSignTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 360;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const gradient = context.createLinearGradient(0, 0, 768, 360);
  gradient.addColorStop(0, "#292b25");
  gradient.addColorStop(0.58, "#141611");
  gradient.addColorStop(1, "#090a08");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 768, 360);
  context.strokeStyle = "rgba(215,255,57,.58)";
  context.lineWidth = 3;
  context.strokeRect(18, 18, 732, 324);
  context.fillStyle = "rgba(240,238,229,.86)";
  context.font = "600 22px Manrope, Arial, sans-serif";
  context.letterSpacing = "7px";
  context.fillText("LIEUVA", 48, 68);
  context.fillStyle = "rgba(215,255,57,.88)";
  context.font = "600 14px Manrope, Arial, sans-serif";
  context.letterSpacing = "3px";
  context.fillText("EXIT SIGN", 48, 130);
  context.fillStyle = "rgba(244,242,234,.92)";
  context.font = "58px Instrument, Georgia, serif";
  context.letterSpacing = "-2px";
  context.fillText("Back to homepage", 46, 212);
  context.strokeStyle = "rgba(240,238,229,.32)";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(48, 252);
  context.lineTo(720, 252);
  context.stroke();
  context.fillStyle = "rgba(240,238,229,.82)";
  context.font = "600 16px Manrope, Arial, sans-serif";
  context.letterSpacing = "2px";
  context.fillText("TAP TO LEAVE THIS SPACE", 48, 302);
  context.font = "34px Instrument, Georgia, serif";
  context.fillText("→", 680, 305);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function buildRoom(
  scene: THREE.Scene,
  draft: GalleryDraft,
  selectedDecorId?: string,
  dollhouse = false,
  editorCutaway = false,
  qualityTier: ReturnType<typeof getRenderQuality>["tier"] = "balanced",
) {
  const template = getTemplate(draft.templateId, draft.scan);
  const [w, d] = template.dimensions;
  const h = template.height;
  const dividerWidth = template.dividerWidth ?? PAVILION_DIVIDER_WIDTH;
  const cutaway = dollhouse || editorCutaway;
  const premiumQuality = premiumQualityForTier(qualityTier);
  const ceilingFinish = draft.ceiling ?? "gallery";
  const finishes: RoomFinishes = {
    wall: roomFinish(draft, "wall", premiumQuality.surfaceAnisotropy),
    floor: roomFinish(draft, "floor", premiumQuality.surfaceAnisotropy),
    ceiling: roomFinish(draft, "ceiling", premiumQuality.surfaceAnisotropy),
  };
  const makeMaterial = (role: RoomSurfaceRole) =>
    new THREE.MeshPhysicalMaterial({ ...finishes[role], userData: { surfaceRole: role } });
  const wall = makeMaterial("wall");
  const ceiling = makeMaterial("ceiling");
  const floor = makeMaterial("floor");
  const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), floor);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.receiveShadow = true;
  floorMesh.userData.surface = "floor";
  scene.add(floorMesh);
  const wallSurfaces: THREE.Mesh[] = [];
  const exteriorWalls: THREE.Mesh[] = [];
  const addWall = (
    wallId: WallId,
    geometry: THREE.BufferGeometry,
    position: [number, number, number],
    rotation: [number, number, number] = [0, 0, 0],
  ) => {
    const material = wall.clone();
    material.transparent = cutaway;
    material.opacity = 1;
    if (cutaway) {
      material.depthWrite = false;
      material.side = THREE.DoubleSide;
    }
    if (draft.scan) {
      geometry.dispose();
      geometry = scannedWall(draft.scan, wallId);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    mesh.receiveShadow = true;
    mesh.userData.wallId = wallId;
    scene.add(mesh);
    wallSurfaces.push(mesh);
    exteriorWalls.push(mesh);
    return mesh;
  };
  addWall("north", new THREE.PlaneGeometry(w, h), [0, h / 2, -d / 2]);
  addWall(
    "west",
    new THREE.PlaneGeometry(d, h),
    [-w / 2, h / 2, 0],
    [0, Math.PI / 2, 0],
  );
  addWall(
    "east",
    new THREE.PlaneGeometry(d, h),
    [w / 2, h / 2, 0],
    [0, -Math.PI / 2, 0],
  );
  addWall(
    "south",
    new THREE.PlaneGeometry(w, h),
    [0, h / 2, d / 2],
    [0, Math.PI, 0],
  );
  // The exterior roof is part of the architecture and always follows the walls.
  const roofMaterial = wall.clone();
  roofMaterial.transparent = cutaway;
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.12, 0.16, d + 0.12),
    roofMaterial,
  );
  roof.position.set(0, h + 0.08, 0);
  roof.receiveShadow = true;
  roof.name = "room-roof-wall-finish";
  roof.visible = !cutaway;
  scene.add(roof);
  const ceilingPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.08, d - 0.08),
    ceiling,
  );
  ceilingPlane.rotation.x = Math.PI / 2;
  ceilingPlane.position.y = h - 0.015;
  ceilingPlane.receiveShadow = true;
  ceilingPlane.name = `ceiling-design-${ceilingFinish}`;
  ceilingPlane.visible = !cutaway;
  scene.add(ceilingPlane);
  const ceilingDetails = new THREE.Group();
  rebuildCeilingDetails(
    ceilingDetails,
    ceilingFinish,
    draft,
    w,
    d,
    h,
  );
  ceilingDetails.visible = !cutaway;
  scene.add(ceilingDetails);
  const architecture = new THREE.Group();
  architecture.name = `architecture-${draft.templateId}`;
  scene.add(architecture);
  const portalDepth = template.architecture.portalDepth;
  if (!draft.scan) {
    const homeSignTexture = createHomeExitSignTexture();
    const exitSign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.25, 1.05),
      new THREE.MeshPhysicalMaterial({
        color: "#d8dbc9",
        map: homeSignTexture,
        emissive: "#dce1c5",
        emissiveMap: homeSignTexture,
        emissiveIntensity: 0.24,
        roughness: 0.32,
        metalness: 0.02,
        clearcoat: 0.42,
        clearcoatRoughness: 0.36,
        side: THREE.DoubleSide,
      }),
    );
    // Mount the wayfinding sign on the arrival-side wall, inside the room and
    // within the visitor's first field of view. It replaces the former portal
    // architecture without looking like another doorway.
    exitSign.position.set(-w / 2 + 0.028, 1.55, d / 2 - Math.min(2.25, d * 0.22));
    exitSign.rotation.y = Math.PI / 2;
    exitSign.name = "lieuva-home-exit-sign";
    exitSign.userData.exitSign = true;
    architecture.add(exitSign);
  }
  if (!draft.scan && draft.templateId === "white-cube") {
    const revealMaterial = wall.clone();
    const glowMaterial = new THREE.MeshStandardMaterial({
      color: "#f4f2e9",
      emissive: "#fff9df",
      emissiveIntensity: 1.8,
      roughness: 0.55,
    });
    [-1, 1].forEach((side) => {
      const wingDepth = d * 0.2;
      const wing = new THREE.Mesh(
        new RoundedBoxGeometry(0.16, h * 0.72, wingDepth, 3, 0.02),
        revealMaterial,
      );
      wing.position.set(
        side * w * 0.31,
        h * 0.36,
        -d / 2 + wingDepth / 2 + 0.18,
      );
      architecture.add(wing);
      const reveal = new THREE.Mesh(
        new RoundedBoxGeometry(0.035, h * 0.54, 0.05, 3, 0.012),
        glowMaterial,
      );
      reveal.position.set(
        side * (w * 0.31 - 0.1),
        h * 0.39,
        -d / 2 + wingDepth + 0.17,
      );
      architecture.add(reveal);
    });
    // A restrained shadow-gap and skirting profile gives the procedural room
    // the readable wall thickness and floor contact of an authored interior.
    const skirtingMaterial = new THREE.MeshPhysicalMaterial({
      color: "#e8e5dc",
      roughness: 0.58,
      clearcoat: 0.09,
      clearcoatRoughness: 0.62,
      envMapIntensity: 0.34,
    });
    const shadowGapMaterial = new THREE.MeshPhysicalMaterial({
      color: "#5a5c56",
      roughness: 0.78,
      envMapIntensity: 0.12,
    });
    const addTrim = (
      width: number,
      height: number,
      depth: number,
      x: number,
      y: number,
      z: number,
      material: THREE.Material,
      name: string,
    ) => {
      const trim = new THREE.Mesh(
        new RoundedBoxGeometry(width, height, depth, 3, 0.012),
        material,
      );
      trim.position.set(x, y, z);
      trim.name = name;
      trim.castShadow = true;
      trim.receiveShadow = true;
      architecture.add(trim);
    };
    addTrim(w - 0.12, 0.13, 0.055, 0, 0.065, -d / 2 + 0.028, skirtingMaterial, "white-cube-skirting-north");
    addTrim(w - 0.12, 0.13, 0.055, 0, 0.065, d / 2 - 0.028, skirtingMaterial, "white-cube-skirting-south");
    addTrim(0.055, 0.13, d - 0.12, -w / 2 + 0.028, 0.065, 0, skirtingMaterial, "white-cube-skirting-west");
    addTrim(0.055, 0.13, d - 0.12, w / 2 - 0.028, 0.065, 0, skirtingMaterial, "white-cube-skirting-east");
    addTrim(w - 0.18, 0.035, 0.045, 0, h - 0.085, -d / 2 + 0.024, shadowGapMaterial, "white-cube-shadow-gap-north");
    addTrim(w - 0.18, 0.035, 0.045, 0, h - 0.085, d / 2 - 0.024, shadowGapMaterial, "white-cube-shadow-gap-south");
    addTrim(0.045, 0.035, d - 0.18, -w / 2 + 0.024, h - 0.085, 0, shadowGapMaterial, "white-cube-shadow-gap-west");
    addTrim(0.045, 0.035, d - 0.18, w / 2 - 0.024, h - 0.085, 0, shadowGapMaterial, "white-cube-shadow-gap-east");
    architecture.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
  }
  if (draft.templateId === "nocturne") {
    const mineral = new THREE.MeshPhysicalMaterial({
      color: "#1a1b19",
      roughness: 0.64,
      metalness: 0.08,
      clearcoat: 0.12,
      envMapIntensity: 0.62,
    });
    const bronze = new THREE.MeshPhysicalMaterial({
      color: "#8a6940",
      roughness: 0.3,
      metalness: 0.72,
      clearcoat: 0.25,
    });
    [-1, 1].forEach((side) => {
      const wing = new THREE.Mesh(
        new RoundedBoxGeometry(0.18, h * 0.7, d * 0.31, 4, 0.035),
        mineral,
      );
      wing.position.set(side * w * 0.34, h * 0.35, -d * 0.17);
      wing.rotation.y = side * -0.34;
      architecture.add(wing);
    });
    const architecturalSegments = qualityTier === "low" ? 28 : qualityTier === "balanced" ? 44 : 64;
    const stage = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.65, 0.18, architecturalSegments),
      mineral,
    );
    stage.position.set(0, 0.09, 0.65);
    architecture.add(stage);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.85, 0.035, qualityTier === "low" ? 6 : 10, architecturalSegments),
      bronze,
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, h - 0.32, 0.35);
    architecture.add(ring);
    const cove = new THREE.MeshStandardMaterial({
      color: "#4b3827",
      emissive: "#c78d52",
      emissiveIntensity: ceilingFinish === "dark" ? 2.2 : 0.72,
      roughness: 0.48,
    });
    [-1, 1].forEach((side) => {
      const ceilingLine = new THREE.Mesh(
        new RoundedBoxGeometry(w * 0.62, 0.04, 0.05, 3, 0.01),
        cove,
      );
      ceilingLine.position.set(0, h - 0.12, side * d * 0.31);
      ceilingLine.visible = !cutaway;
      ceilingLine.userData.hideInCutaway = true;
      architecture.add(ceilingLine);
      const innerPortal = new THREE.Mesh(
        new RoundedBoxGeometry(w * 0.54, 0.12, portalDepth, 4, 0.025),
        bronze,
      );
      innerPortal.position.set(0, h * 0.73, side * d * 0.24);
      innerPortal.castShadow = true;
      architecture.add(innerPortal);
    });
  }
  if (draft.templateId === "pavilion") {
    // A rational museum plan inspired by the supplied reference: a long central
    // gallery, four enclosed corner rooms, a broad cross-gallery, and one clean
    // freestanding exhibition wall. Every opening is centered and structural
    // elements terminate at wall junctions rather than crossing circulation.
    const partitionMaterial = wall.clone();
    partitionMaterial.side = THREE.DoubleSide;
    partitionMaterial.emissiveIntensity = 0.08;
    if (dollhouse) {
      partitionMaterial.transparent = true;
      partitionMaterial.opacity = 0.34;
      partitionMaterial.depthWrite = false;
    }
    const partitionHeight = h - 0.08;
    const partitionThickness = 0.34;
    const sideBoundaryX = w * 0.25;
    const crossGalleryZ = d * 0.2;
    const sideRoomDepth = d / 2 - crossGalleryZ;
    const sideRoomCenterZ = crossGalleryZ + sideRoomDepth / 2;
    const doorwayWidth = 5.6;
    const doorwayHeight = 3.55;
    const doorwaySideLength = (sideRoomDepth - doorwayWidth) / 2;
    const addPartition = (
      width: number,
      depth: number,
      x: number,
      z: number,
      y = partitionHeight / 2,
      height = partitionHeight,
    ) => {
      const partition = new THREE.Mesh(
        new THREE.BoxGeometry(width, height, depth),
        partitionMaterial,
      );
      partition.position.set(x, y, z);
      partition.castShadow = true;
      partition.receiveShadow = true;
      partition.userData.roomPartition = true;
      architecture.add(partition);
      return partition;
    };
    [-1, 1].forEach((xSide) =>
      [-1, 1].forEach((zSide) => {
        const roomCenterZ = zSide * sideRoomCenterZ;
        [-1, 1].forEach((doorSide) => {
          const segmentZ =
            roomCenterZ + doorSide * (doorwayWidth / 2 + doorwaySideLength / 2);
          addPartition(
            partitionThickness,
            doorwaySideLength,
            xSide * sideBoundaryX,
            segmentZ,
          );
        });
        const headerHeight = partitionHeight - doorwayHeight;
        addPartition(
          partitionThickness,
          doorwayWidth,
          xSide * sideBoundaryX,
          roomCenterZ,
          doorwayHeight + headerHeight / 2,
          headerHeight,
        );
        const roomWidth = w / 2 - sideBoundaryX;
        addPartition(
          roomWidth,
          partitionThickness,
          xSide * (sideBoundaryX + roomWidth / 2),
          zSide * crossGalleryZ,
        );
      }),
    );
    // Square plaster piers reinforce the four wall junctions and stay fully out
    // of the centered 5.6 m door openings.
    [-1, 1].forEach((xSide) =>
      [-1, 1].forEach((zSide) => {
        const pier = new THREE.Mesh(
          new RoundedBoxGeometry(0.72, partitionHeight, 0.72, 4, 0.035),
          partitionMaterial,
        );
        pier.position.set(
          xSide * sideBoundaryX,
          partitionHeight / 2,
          zSide * crossGalleryZ,
        );
        pier.castShadow = true;
        pier.receiveShadow = true;
        architecture.add(pier);
      }),
    );
    const dividerHeight = Math.min(4.55, h - 0.75);
    const dividerMaterial = partitionMaterial.clone();
    const divider = new THREE.Mesh(
      new RoundedBoxGeometry(dividerWidth, dividerHeight, 0.34, 6, 0.045),
      dividerMaterial,
    );
    divider.position.set(0, dividerHeight / 2, PAVILION_DIVIDER_Z);
    divider.castShadow = true;
    divider.receiveShadow = true;
    divider.userData.roomPartition = true;
    architecture.add(divider);
    const raycastMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
    const addDividerSurface = (
      wallId: WallId,
      z: number,
      rotationY: number,
    ) => {
      const surface = new THREE.Mesh(
        new THREE.PlaneGeometry(dividerWidth, dividerHeight),
        raycastMaterial,
      );
      surface.position.set(0, dividerHeight / 2, z);
      surface.rotation.y = rotationY;
      surface.userData.wallId = wallId;
      scene.add(surface);
      wallSurfaces.push(surface);
    };
    addDividerSurface("divider-front", PAVILION_DIVIDER_Z + 0.175, 0);
    addDividerSurface("divider-back", PAVILION_DIVIDER_Z - 0.175, Math.PI);
    const addCrossSurface = (wallId: WallId, x: number, z: number, rotationY: number) => {
      const surface = new THREE.Mesh(
        new THREE.PlaneGeometry(w / 4, partitionHeight),
        raycastMaterial,
      );
      surface.position.set(x, partitionHeight / 2, z);
      surface.rotation.y = rotationY;
      surface.userData.wallId = wallId;
      scene.add(surface);
      wallSurfaces.push(surface);
    };
    [-1, 1].forEach((xSide) => {
      const x = xSide * w * .375;
      addCrossSurface(xSide < 0 ? "north-cross-west" : "north-cross-east", x, -crossGalleryZ + .175, 0);
      addCrossSurface(xSide < 0 ? "north-room-west" : "north-room-east", x, -crossGalleryZ - .175, Math.PI);
      addCrossSurface(xSide < 0 ? "south-cross-west" : "south-cross-east", x, crossGalleryZ - .175, Math.PI);
      addCrossSurface(xSide < 0 ? "south-room-west" : "south-room-east", x, crossGalleryZ + .175, 0);
    });
    const skylightWidth = 10.5;
    const skylightDepth = 6.5;
    const skyGlass = new THREE.MeshStandardMaterial({
      color: "#e9f3f6",
      emissive: "#d8edff",
      emissiveIntensity: 1.65,
      roughness: 0.42,
      side: THREE.DoubleSide,
    });
    [-1, 1].forEach((zone) => {
      const zoneZ = zone * d * 0.255;
      const panel = new THREE.Mesh(
        new RoundedBoxGeometry(skylightWidth, 0.055, skylightDepth, 5, 0.025),
        skyGlass,
      );
      panel.position.set(0, h - 0.12, zoneZ);
      panel.visible = !cutaway;
      panel.userData.hideInCutaway = true;
      architecture.add(panel);
      const revealHeight = 0.48;
      const revealY = h - revealHeight / 2 - 0.14;
      [-1, 1].forEach((side) => {
        const longReveal = addPartition(
          skylightWidth + 0.7,
          0.28,
          0,
          zoneZ + side * (skylightDepth / 2 + 0.14),
          revealY,
          revealHeight,
        );
        longReveal.visible = !cutaway;
        longReveal.userData.hideInCutaway = true;
        const shortReveal = addPartition(
          0.28,
          skylightDepth,
          side * (skylightWidth / 2 + 0.14),
          zoneZ,
          revealY,
          revealHeight,
        );
        shortReveal.visible = !cutaway;
        shortReveal.userData.hideInCutaway = true;
      });
      const daylight = new THREE.RectAreaLight(
        zone > 0 ? "#fff3da" : "#e4efff",
        1.75,
        skylightWidth * 0.8,
        skylightDepth * 0.8,
      );
      daylight.position.set(0, h - 0.42, zoneZ);
      daylight.rotation.x = -Math.PI / 2;
      daylight.visible = !cutaway;
      daylight.userData.hideInCutaway = true;
      architecture.add(daylight);
    });
    // A restrained central lighting spine follows the circulation axis without
    // crossing doors or pretending to be structural beams.
    const spineMaterial = new THREE.MeshStandardMaterial({
      color: "#eee9dc",
      emissive: ceilingFinish === "dark" ? "#ffd59b" : "#fff4dc",
      emissiveIntensity: ceilingFinish === "dark" ? 3.6 : 1.25,
      roughness: 0.34,
    });
    [-1, 1].forEach((side) => {
      const spine = new THREE.Mesh(
        new RoundedBoxGeometry(0.045, 0.035, d * 0.78, 3, 0.01),
        spineMaterial,
      );
      spine.position.set(side * 7.2, h - 0.1, 0);
      spine.visible = !cutaway;
      spine.userData.hideInCutaway = true;
      architecture.add(spine);
    });
    const datumMaterial = new THREE.MeshPhysicalMaterial({
      color: "#b8aa93",
      roughness: 0.66,
      clearcoat: 0.035,
      envMapIntensity: 0.28,
    });
    [-1, 1].forEach((xSide) => {
      const datum = new THREE.Mesh(
        new RoundedBoxGeometry(0.1, 0.16, d * 0.88, 3, 0.014),
        datumMaterial,
      );
      datum.position.set(xSide * sideBoundaryX, 0.08, 0);
      datum.receiveShadow = true;
      datum.userData.noWalkCollision = true;
      architecture.add(datum);
    });
  }
  if (draft.templateId === "nocturne") {
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.82, 0.82, 0.82, 48),
      new THREE.MeshStandardMaterial({ color: "#111210", roughness: 0.62 }),
    );
    plinth.position.set(0, 0.5, 0.65);
    architecture.add(plinth);
  }
  architecture.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
  scene.traverse(object => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshPhysicalMaterial && object.material.userData.surfaceRole) {
      projectRoomUv(object.geometry);
      if (draft.scan) scanTint(draft, object);
    }
  });
  const decorObjects = draft.decor.map((item) =>
    createDecor(item, selectedDecorId === item.id),
  );
  decorObjects.forEach((item) => {
    item.position.x = THREE.MathUtils.clamp(
      item.position.x,
      -w / 2 + 0.45,
      w / 2 - 0.45,
    );
    item.position.z = THREE.MathUtils.clamp(
      item.position.z,
      -d / 2 + 0.45,
      d / 2 - 0.45,
    );
    scene.add(item);
  });
  return {
    w,
    d,
    h,
    finishes,
    decorObjects,
    floorMesh,
    wallSurfaces,
    exteriorWalls,
    architecture,
    roof,
    ceilingPlane,
    ceilingDetails,
  };
}

function updateRoomSurface(
  scene: THREE.Scene,
  draft: GalleryDraft,
  finishes: RoomFinishes,
  role: RoomSurfaceRole,
) {
  const previous = finishes[role];
  const next = roomFinish(draft, role, previous.map.anisotropy);
  finishes[role] = next;
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material;
    if (material instanceof THREE.MeshPhysicalMaterial && material.userData.surfaceRole === role) {
      material.setValues(next);
      if (draft.scan) scanTint(draft, object);
      material.needsUpdate = true;
    }
  });
  previous.map.dispose();
  previous.bumpMap.dispose();
  if (role !== "ceiling") return;
  const finish = draft.ceiling ?? "gallery";
  const [w, d] = getTemplate(draft.templateId, draft.scan).dimensions;
  const ceilingPlane = scene.children.find((object) =>
    object.name.startsWith("ceiling-design-"),
  );
  if (ceilingPlane) ceilingPlane.name = `ceiling-design-${finish}`;
  const ceilingGroup = scene.children.find((object) =>
    object.name.startsWith("room-ceiling-"),
  );
  if (ceilingGroup instanceof THREE.Group) {
    const visible = ceilingGroup.visible;
    rebuildCeilingDetails(
      ceilingGroup,
      finish,
      draft,
      w,
      d,
      getTemplate(draft.templateId, draft.scan).height,
    );
    ceilingGroup.visible = visible;
  }
}

type EnvironmentCard = {
  position: [number, number, number];
  scale: [number, number];
  rotation: [number, number, number];
  color: [number, number, number];
};

function createGalleryEnvironment(
  renderer: THREE.WebGLRenderer,
  templateId: GalleryDraft["templateId"],
) {
  const environmentScene = new THREE.Scene();
  environmentScene.background = new THREE.Color(
    templateId === "nocturne" ? "#050605" : "#161713",
  );
  const geometry = new THREE.PlaneGeometry(1, 1);
  const shared: EnvironmentCard[] = [
    {
      position: [-4.2, 3.5, -0.8],
      scale: [5.2, 2.5],
      rotation: [0, Math.PI / 2, 0],
      color: [5.6, 4.5, 3.2],
    },
    {
      position: [4.1, 2.9, 1.2],
      scale: [4.1, 2.2],
      rotation: [0, -Math.PI / 2, 0],
      color: [2.1, 2.8, 4.2],
    },
    {
      position: [0, 5.2, -2.8],
      scale: [6.4, 2.5],
      rotation: [Math.PI / 2, 0, 0],
      color: [4.8, 4.5, 3.9],
    },
    {
      position: [0, 1.25, 4.6],
      scale: [5.2, 2.2],
      rotation: [-Math.PI / 2, 0, 0],
      color: [0.9, 1, 1.25],
    },
  ];
  const templateAccent: EnvironmentCard =
    templateId === "nocturne"
      ? {
          position: [0.8, 2.4, -4.4],
          scale: [2.6, 1.25],
          rotation: [Math.PI / 2, 0, 0],
          color: [5.8, 2.5, 0.9],
        }
      : templateId === "pavilion"
        ? {
            position: [-1.4, 4.8, 3.2],
            scale: [5.8, 1.8],
            rotation: [-Math.PI / 2, 0, 0],
            color: [3.8, 3.25, 2.4],
          }
        : {
            position: [1.1, 4.6, -3.5],
            scale: [5.6, 1.9],
            rotation: [Math.PI / 2, 0, 0],
            color: [4.2, 5, 5.8],
          };
  [...shared, templateAccent].forEach((cardData) => {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(...cardData.color),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const card = new THREE.Mesh(geometry, material);
    card.position.set(...cardData.position);
    card.scale.set(...cardData.scale, 1);
    card.rotation.set(...cardData.rotation);
    environmentScene.add(card);
  });
  const generator = new THREE.PMREMGenerator(renderer);
  generator.compileCubemapShader();
  const target = generator.fromScene(environmentScene, 0.04, 0.1, 60);
  generator.dispose();
  environmentScene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    materials.forEach((material) => material.dispose());
  });
  geometry.dispose();
  return target;
}

function captureRoomEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  baseEnvironment: THREE.Texture,
  position: THREE.Vector3,
  far: number,
  probeSize: 64 | 128 | 256 = 128,
) {
  const previousEnvironment = scene.environment;
  const cubeTarget = new THREE.WebGLCubeRenderTarget(probeSize, {
    type: THREE.HalfFloatType,
    // Filter only after invalid GPU radiance has been repaired. Even one NaN
    // otherwise contaminates the PMREM and blacks out entire lit surfaces.
    generateMipmaps: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const probe = new THREE.CubeCamera(0.2, far, cubeTarget);
  probe.position.copy(position);
  scene.environment = baseEnvironment;
  scene.add(probe);
  try {
    probe.update(renderer, scene);
    const finiteCapture = finiteEnvironmentCapture(renderer, cubeTarget);
    const generator = new THREE.PMREMGenerator(renderer);
    try {
      return generator.fromCubemap(finiteCapture.texture);
    } finally {
      generator.dispose();
      finiteCapture.dispose();
    }
  } finally {
    scene.remove(probe);
    scene.environment = previousEnvironment;
    cubeTarget.dispose();
  }
}

function decorKey(draft: GalleryDraft) {
  return draft.decor.map(item =>
    [item.id, item.type, item.x, item.z, item.rotation, item.scale, item.potColor ?? "light"].join(":")
  ).join("|");
}

function addLighting(
  scene: THREE.Scene,
  draft: GalleryDraft,
  w: number,
  d: number,
  h: number,
  dollhouse = false,
  shadowMapSize = 1024,
  qualityTier: ReturnType<typeof getRenderQuality>["tier"] = "balanced",
  authored = false,
  shadowBudget = 2,
) {
  const settings = roomLightingProfile(
    draft.templateId,
    draft.lighting,
    qualityTier,
  );
  if (authored) {
    settings.ambient *= 0.8;
    settings.hemi *= 0.9;
    if (draft.templateId === "white-cube") settings.key *= .87;
    if (draft.templateId === "pavilion") settings.key *= .78;
    if (draft.templateId === "nocturne") settings.key *= 0.65;
  }
  if (draft.scan) settings.key *= .68;
  // The environment stays neutral; only this room-owned rig changes presets.
  scene.background = new THREE.Color(
    draft.templateId === "nocturne"
      ? "#090a09"
      : draft.templateId === "pavilion"
        ? "#302e2a"
        : "#343732",
  );
  const rig = new THREE.Group();
  rig.name = `room-lighting-${draft.templateId}-${draft.lighting}`;
  scene.add(rig);
  const hemisphereGround =
    draft.templateId === "nocturne"
      ? "#070807"
      : draft.templateId === "pavilion"
        ? "#81796d"
        : "#77746b";
  rig.add(
    new THREE.AmbientLight(
      "#fffdf8",
      settings.ambient,
    ),
    new THREE.HemisphereLight(
      "#f4f2ea",
      hemisphereGround,
      settings.hemi,
    ),
  );
  const main = new THREE.DirectionalLight(
    settings.color,
    settings.key,
  );
  fitRoomKey(main, draft, w, d, h, authored, shadowMapSize);
  if (draft.scan) main.shadow.intensity = .45;
  rig.add(main, main.target);

  const bounceStrength = settings.bounce;
  const bounceLights = [
    new THREE.RectAreaLight(
      draft.lighting === "evening" ? "#ffd2a4" : "#edf5ff",
      bounceStrength,
      Math.min(7, d * 0.42),
      Math.min(3.4, h * 0.72),
    ),
    new THREE.RectAreaLight(
      draft.lighting === "daylight" ? "#fff2d8" : "#e7ddcf",
      bounceStrength * 0.62,
      Math.min(6, d * 0.34),
      Math.min(3, h * 0.62),
    ),
  ];
  bounceLights[0].position.set(-w * 0.43, h * 0.56, -d * 0.12);
  bounceLights[0].lookAt(0, h * 0.34, 0);
  const glazing = draft.scan?.openings.find(o => o.kind === 'window');
  if (glazing) {
    // Reuse the broad bounce emitter at the opening. The wall indices and
    // measured offset follow the same clockwise axes as the window frame.
    const { wall, x, y, width, height } = glazing;
    const light = bounceLights[0];
    light.width = width;
    light.height = height;
    light.intensity *= 1.65;
    light.position.set([x-w/2,w/2,w/2-x,-w/2][wall], y, [-d/2,x-d/2,d/2,d/2-x][wall]);
    light.lookAt(0, h * .22, 0);
  }
  bounceLights[1].position.set(w * 0.4, h * 0.48, d * 0.17);
  bounceLights[1].lookAt(0, h * 0.3, -d * 0.08);
  rig.add(...bounceLights);
  if (authored) {
    // Broad, non-shadowed architectural fill is inexpensive on both tiers.
    // Contact AO provides local depth without baking artwork or furniture.
    if (draft.templateId === "nocturne") {
      for (const side of [-1, 1]) {
        const cove = new THREE.RectAreaLight("#ffd4a0", settings.bounce * 3, d * 0.8, 0.65);
        cove.position.set(side * w * 0.42, h - 0.3, 0);
        cove.lookAt(0, h * 0.45, 0);
        rig.add(cove);
      }
      const wash = new THREE.RectAreaLight("#ffe0b8", settings.bounce * 4, w * 0.65, 0.6);
      wash.position.set(0, h - 0.5, -d * 0.3);
      wash.lookAt(0, h * 0.4, -d / 2);
      rig.add(wash);
    } else {
      const forum = draft.templateId === "pavilion";
      for (const z of forum ? [-18, 0, 18] : [0]) {
        const sky = new THREE.RectAreaLight("#eaf2ff", settings.bounce * (forum ? 1.1 : 1.2), forum ? 12 : 4, forum ? 16 : 8);
        sky.position.set(forum ? 0 : 4, forum ? 8.2 : 5.8, z);
        sky.lookAt(sky.position.x, 0, z);
        rig.add(sky);
      }
    }
  }

  const artworks = draft.artworks.filter(artwork => !artwork.hidden)
    .slice(0, getTemplate(draft.templateId, draft.scan).maxArtworks);
  if (draft.scan) settings.spot *= Math.min(1, (h / 5.3) ** 2) * (artworks.length ? 1 : .35);
  const count = artworks.length || 3;
  const place: ReturnType<typeof createSpotFixtures> = draft.scan
    ? (_, spot, source, target) => {
        spot.position.copy(source);
        spot.target.position.copy(target);
      }
    : createSpotFixtures(rig, count, draft, settings.color, dollhouse);
  const installations = Array.from({ length: count }, (_, index) => {
    const spot = new THREE.SpotLight(
      settings.color,
      settings.spot,
      Math.max(12, h * 1.8),
      0.33,
      0.72,
      1.55,
    );
    spot.castShadow = index < shadowBudget;
    // A later quality recovery can activate the second map. Configure it
    // before first use, including rigs created while downgraded.
    if (index < 3) {
      const spotShadowSize = Math.min(1024, shadowMapSize);
      spot.shadow.mapSize.set(spotShadowSize, spotShadowSize);
      spot.shadow.bias = -0.0003;
      spot.shadow.normalBias = 0.014;
      spot.shadow.radius = shadowMapSize >= 1024 ? 3 : 1;
      spot.shadow.camera.near = 0.2;
      spot.shadow.camera.far = Math.max(12, h * 1.8);
    }
    rig.add(spot, spot.target);
    return { artworkId: artworks[index]?.id, spot };
  });
  const lighting = { count, rig, installations, place };
  updateLightingLayout(lighting, draft, w, d, h);
  return lighting;
}

function updateLightingLayout(
  lighting: {
    installations: { artworkId?: string; spot: THREE.SpotLight }[];
    place: ReturnType<typeof createSpotFixtures>;
  },
  draft: GalleryDraft,
  w: number,
  d: number,
  h: number,
) {
  lighting.installations.forEach((installation, index) => {
    const artwork = installation.artworkId
      ? draft.artworks.find((item) => item.id === installation.artworkId)
      : undefined;
    const fallbackTarget = new THREE.Vector3(
      w * downlightOffsets[index % 3],
      0,
      -d * 0.08,
    );
    const { source, target } = artwork
      ? artworkLightPose(artwork, w, d, h)
      : {
          source: fallbackTarget.clone().setY(h - 0.35),
          target: fallbackTarget,
        };
    if (draft.scan) source.y = h - .03;
    if (draft.ceiling === "vaulted") {
      const ratio = THREE.MathUtils.clamp(.5 + source.x / (w * .96), 0, 1);
      source.y -= 1.35 - Math.sin(ratio * Math.PI) * 1.26;
    }
    lighting.place(index, installation.spot, source, target);
  });
}

type WalkController = ReturnType<typeof createFirstPersonWalk>;

type CinematicTour = {
  positions: THREE.Vector3[];
  looks: THREE.Vector3[];
  finalLook: THREE.Vector3;
};

function createCinematicIntro(
  camera: THREE.PerspectiveCamera,
  tour: CinematicTour,
  navigation: WalkController,
  element: HTMLElement,
  onComplete?: () => void,
  labelText = "Private view",
  titleText = "Entering Space",
) {
  const curve = new THREE.CatmullRomCurve3(
    tour.positions,
    false,
    "centripetal",
    0.38,
  );
  const lookCurve = new THREE.CatmullRomCurve3(
    tour.looks,
    false,
    "centripetal",
    0.38,
  );
  const duration = Math.max(6500, curve.getLength() * 1000 / 1.075);
  const baseFov = camera.fov;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let complete = false;
  let phaseIndex = -1;
  const position = new THREE.Vector3();
  const cinematicLook = new THREE.Vector3();
  const orientation = new THREE.PerspectiveCamera();
  let playhead = 0;
  let previousUpdateAt = performance.now();
  const phases = [
    "Arrival",
    "The architecture",
    "The collection",
    "Your visit",
  ];
  const overlay = document.createElement("div");
  overlay.className = "cinematic-intro";
  overlay.setAttribute("aria-label", "Cinematic Space introduction");
  const copy = document.createElement("div");
  copy.className = "cinematic-copy";
  const label = document.createElement("span");
  const title = document.createElement("strong");
  const phase = document.createElement("small");
  phase.setAttribute("aria-live", "polite");
  const line = document.createElement("i");
  const skip = document.createElement("button");
  skip.type = "button";
  skip.setAttribute(
    "aria-label",
    "Skip the Space introduction and enter now",
  );
  label.textContent = labelText;
  title.textContent = titleText;
  phase.textContent = phases[0];
  skip.textContent = "Enter now";
  copy.append(label, title, phase, line);
  overlay.append(copy, skip);
  element.appendChild(overlay);
  element.dataset.introDuration = String(Math.round(duration));
  element.dataset.introMotion = "capped-smooth";
  camera.position.copy(tour.positions[0]);
  camera.lookAt(tour.looks[0]);
  navigation.setEnabled(false);
  const finish = () => {
    if (complete) return;
    complete = true;
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
    camera.position.copy(tour.positions[tour.positions.length - 1]);
    navigation.lookAt(tour.finalLook);
    navigation.setEnabled(true);
    overlay.classList.add("is-finished");
    window.setTimeout(() => overlay.remove(), 650);
    onComplete?.();
  };
  const update = () => {
    if (complete) return;
    if (reducedMotion.matches) {
      finish();
      return;
    }
    const now = performance.now();
    const frameDelta = THREE.MathUtils.clamp(now - previousUpdateAt, 0, 34);
    previousUpdateAt = now;
    playhead = Math.min(duration, playhead + frameDelta);
    const raw = playhead / duration;
    const eased = dollyProgress(raw);
    curve.getPointAt(eased, position);
    lookCurve.getPointAt(eased, cinematicLook);
    camera.position.copy(position);
    orientation.position.copy(position);
    orientation.lookAt(cinematicLook);
    camera.quaternion.slerp(
      orientation.quaternion,
      1 - Math.exp((-8 * frameDelta) / 1000),
    );
    camera.fov = baseFov + Math.sin(raw * Math.PI) * 2.2;
    camera.updateProjectionMatrix();
    const nextPhase = Math.min(
      phases.length - 1,
      Math.floor(raw * phases.length),
    );
    if (nextPhase !== phaseIndex) {
      phaseIndex = nextPhase;
      phase.textContent = phases[nextPhase];
    }
    line.style.transform = `scaleX(${raw})`;
    overlay.style.setProperty("--cinematic-progress", String(raw));
    if (raw >= 1) finish();
  };
  skip.addEventListener("click", finish);
  return {
    update,
    skip: finish,
    isComplete: () => complete,
    dispose: () => {
      skip.removeEventListener("click", finish);
      overlay.remove();
    },
  };
}

function galleryIntroTour(draft: GalleryDraft): CinematicTour {
  const path = roomIntroductions[draft.templateId];
  const positions = path.positions.map((point) => new THREE.Vector3(...point));
  const looks = path.looks.map((point) => new THREE.Vector3(...point));
  return { positions, looks, finalLook: looks[looks.length - 1] };
}

export interface ArtworkFocusInfo {
  id: string;
  title: string;
  artist: string;
  description?: string;
  year?: string;
  image?: string;
  medium?: string;
  dimensions?: string;
  availability?: string;
}

export type GalleryViewMode = "walk" | "overview";
export type GalleryEditorMode = "arrange" | "walk";
export type GallerySceneMode = GalleryViewMode | GalleryEditorMode;

export interface GallerySceneCaptureOptions {
  maxWidth?: number;
  maxHeight?: number;
  mimeType?: "image/webp" | "image/jpeg" | "image/png";
  quality?: number;
}

export interface GallerySceneCaptureResult {
  dataUrl: string;
  width: number;
  height: number;
  mimeType: string;
  mode: GallerySceneMode;
}

export type GallerySceneCapture = (
  options?: GallerySceneCaptureOptions,
) => Promise<GallerySceneCaptureResult>;

export interface GalleryPresentation {
  playing?: RefObject<boolean>;
  cutaway?: boolean;
  fov?: number;
  progress: number;
  position: [number, number, number];
  target: [number, number, number];
  interactive: boolean;
}

export interface GallerySceneProps {
  presentation?: RefObject<GalleryPresentation>;
  onArrivalChange?: (state: "loading" | "ready" | "error") => void;
  draft: GalleryDraft;
  selectedId?: string;
  selectedDecorId?: string;
  focusWall?: { wall: WallId; token: number };
  focusArtwork?: { id: string; token: number };
  onSelect?: (id: string) => void;
  onSelectDecor?: (id: string) => void;
  onMoveDecor?: (id: string, x: number, z: number) => void;
  onMoveArtwork?: (id: string, wall: WallId, x: number, y: number) => void;
  onViewPlacementChange?: (x: number, z: number) => void;
  visitor?: boolean;
  viewMode?: GalleryViewMode;
  playIntro?: boolean;
  contentReady?: boolean;
  onRetryContent?: () => void;
  onIntroComplete?: () => void;
  onArtworkFocus?: (artwork: ArtworkFocusInfo | null) => void;
  onCaptureReady?: (capture: GallerySceneCapture | null) => void;
  onViewModeChange?: (mode: GalleryViewMode) => void;
  onEditorModeChange?: (mode: GalleryEditorMode) => void;
  artworkCount?: number;
  artworkDirectoryExpanded?: boolean;
  artworkDirectoryUnavailable?: boolean;
  artworkButtonRef?: RefObject<HTMLButtonElement | null>;
  onOpenArtworkDirectory?: () => void;
  onExitSpace?: () => void;
}

function observeRenderActivity(
  element: HTMLElement,
  onChange: (active: boolean) => void,
) {
  let pageVisible = !document.hidden;
  let intersecting = true;
  const publish = () => onChange(pageVisible && intersecting);
  const visibility = () => {
    pageVisible = !document.hidden;
    publish();
  };
  document.addEventListener("visibilitychange", visibility);
  const intersection = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => {
        intersecting = entries[0]?.isIntersecting ?? true;
        publish();
      }, { threshold: 0.01 })
    : undefined;
  intersection?.observe(element);
  return {
    active: () => pageVisible && intersecting,
    dispose: () => {
      document.removeEventListener("visibilitychange", visibility);
      intersection?.disconnect();
    },
  };
}

function sceneDraftKey(draft: GalleryDraft, visitor: boolean) {
  const artworks = draft.artworks
    .map((artwork) =>
      [
        artwork.id,
        artwork.aspect,
        artwork.wall,
        artwork.x,
        artwork.y,
        artwork.scale,
        artwork.frame ?? "black",
        artwork.mat ?? "none",
        artwork.locked ? 1 : 0,
        artwork.hidden ? 1 : 0,
        visitor ? artwork.title : "",
        visitor ? artwork.year : "",
        visitor ? artwork.description : "",
      ].join("~"),
    )
    .join("|");
  return [
    visitor ? "visitor" : "editor",
    visitor ? draft.title : "",
    visitor ? draft.artist : "",
    draft.templateId,
    draft.scan && JSON.stringify(draft.scan),
    draft.wall,
    draft.floor,
    draft.ceiling ?? "gallery",
    draft.lighting,
    artworks,
    decorKey(draft),
  ].join("||");
}

function configureSceneCanvas(canvas: HTMLCanvasElement, label: string) {
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "application");
  canvas.setAttribute("aria-label", label);
}

function createSceneStatus(element: HTMLElement, initial: string) {
  const status = document.createElement("div");
  status.className = "scene-status visually-hidden";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.textContent = initial;
  element.appendChild(status);
  return {
    update(message: string, progress?: number) {
      status.textContent = message;
      if (progress === undefined) delete element.dataset.loadProgress;
      else element.dataset.loadProgress = String(Math.round(progress));
    },
    ready(message = "3D Space ready") {
      status.textContent = message;
      status.dataset.ready = "true";
      element.dataset.loadProgress = "100";
    },
    remove() {
      status.remove();
    },
  };
}

type ArtworkObject = THREE.Group & {
  userData: {
    artworkId: string;
    wall: WallId;
    source?: string;
    aspect?: number;
    scale?: number;
    presentationKey?: string;
    frameStyle?: string;
    locked?: boolean;
  };
};

function createArtworkObject(
  artwork: GalleryDraft["artworks"][number],
  selected: boolean,
  w: number,
  d: number,
  anisotropy = 8,
) {
  const group = new THREE.Group() as ArtworkObject;
  group.userData.artworkId = artwork.id;
  group.name = `artwork-${artwork.id}`;
  const frame = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      color: "#1c1b19",
      metalness: 0.12,
      roughness: 0.38,
      clearcoat: 0.18,
      clearcoatRoughness: 0.52,
      envMapIntensity: 0.58,
    }),
  );
  frame.name = "artwork-frame";
  frame.castShadow = true;
  frame.receiveShadow = true;
  const mat = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: "#f1efe8",
      roughness: 0.88,
      metalness: 0,
      envMapIntensity: 0.24,
      side: THREE.FrontSide,
    }),
  );
  mat.name = "artwork-mat";
  mat.receiveShadow = true;
  const canvas = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      color: "#ffffff",
      toneMapped: false,
      transparent: true,
      alphaTest: 0.002,
      depthWrite: true,
      side: THREE.FrontSide,
    }),
  );
  canvas.name = "artwork-canvas";
  // Keep the print surface just proud of the physical frame so thicker,
  // bevelled frames never occlude or z-fight with the artwork.
  canvas.position.z = 0.047;
  group.add(frame, mat, canvas);
  group.traverse((item) => {
    item.userData.artworkId = artwork.id;
  });
  syncArtworkObject(group, artwork, selected, w, d, anisotropy);
  return group;
}

function syncArtworkObject(
  group: ArtworkObject,
  artwork: GalleryDraft["artworks"][number],
  selected: boolean,
  w: number,
  d: number,
  anisotropy = 8,
) {
  const frame = group.getObjectByName("artwork-frame") as THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshPhysicalMaterial
  >;
  const canvas = group.getObjectByName("artwork-canvas") as THREE.Mesh<
    THREE.PlaneGeometry,
    THREE.MeshBasicMaterial
  >;
  const mat = group.getObjectByName("artwork-mat") as THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshStandardMaterial
  >;
  const metrics = artworkPresentationMetrics(artwork);
  const presentationKey = [
    artwork.aspect,
    artwork.scale,
    artwork.frame ?? "black",
    artwork.mat ?? "none",
  ].join(":");
  if (group.userData.presentationKey !== presentationKey) {
    frame.geometry.dispose();
    frame.geometry = createMountGeometry(metrics);
    mat.geometry.dispose();
    mat.geometry = createMountGeometry(metrics, true);
    canvas.geometry.dispose();
    canvas.geometry = new THREE.PlaneGeometry(
      metrics.imageWidth,
      metrics.imageHeight,
    );
    mat.position.z = metrics.depth / 2 + 0.001;
    canvas.position.z = metrics.depth / 2 + 0.003;
    group.userData.aspect = artwork.aspect;
    group.userData.scale = artwork.scale;
    group.userData.presentationKey = presentationKey;
  }
  const frameStyle = artwork.frame ?? "black";
  if (group.userData.frameStyle !== frameStyle) {
    const wood = frameStyle === "oak" || frameStyle === "dark-wood";
    const metal = frameStyle === "metal";
    frame.material.map?.dispose();
    frame.material.map = wood ? createWoodFrameTexture(frameStyle === "dark-wood") : null;
    frame.material.color.set(wood ? "#ffffff" : metal ? "#a9aaa7" : frameStyle === "black" ? "#1c1b19" : "#eeeae0");
    frame.material.metalness = metal ? .74 : frameStyle === "black" ? .15 : .02;
    frame.material.roughness = metal ? .27 : wood ? .5 : frameStyle === "none" ? .75 : .36;
    frame.material.clearcoat = metal ? .28 : wood ? .1 : frameStyle === "none" ? 0 : .2;
    frame.material.clearcoatRoughness = metal ? .32 : .52;
    frame.material.envMapIntensity = metal ? .92 : .48;
    frame.material.needsUpdate = true;
    group.userData.frameStyle = frameStyle;
  }
  frame.material.emissive.set(selected ? "#282414" : "#000000");
  frame.material.emissiveIntensity = selected ? .2 : 0;
  const matStyle = artwork.mat ?? "none";
  mat.visible = matStyle !== "none";
  mat.material.color.set(
    matStyle === "black"
      ? "#171815"
      : matStyle === "warm-white"
        ? "#e8e0d1"
        : "#f2f0e9",
  );
  mat.material.roughness = matStyle === "black" ? 0.8 : 0.9;
  group.visible = !artwork.hidden;
  group.userData.locked = Boolean(artwork.locked);
  const config = WALLS[artwork.wall];
  const [px, py, pz] = config.position(artwork.x, artwork.y, w, d);
  group.position.set(px, py, pz);
  group.rotation.set(...config.rotation);
  group.userData.wall = artwork.wall;
  if (group.userData.source !== artwork.src) {
    const previous = canvas.material.map;
    group.userData.source = artwork.src;
    if (!artwork.src) {
      canvas.material.map = null;
      canvas.material.needsUpdate = true;
      previous?.dispose();
      return;
    }
    const texture = loadSceneTexture(
      publicAssetUrl(artwork.src),
      (loadedTexture) => {
        if (group.userData.source !== artwork.src) {
          loadedTexture.dispose();
          return;
        }
        loadedTexture.colorSpace = THREE.SRGBColorSpace;
        loadedTexture.needsUpdate = true;
        canvas.material.needsUpdate = true;
      },
      () => {
        if (group.userData.source !== artwork.src) return;
        group.userData.source = undefined;
        if (canvas.material.map === texture) canvas.material.map = null;
        canvas.material.needsUpdate = true;
        texture.dispose();
      },
    );
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    canvas.material.map = texture;
    canvas.material.needsUpdate = true;
    previous?.dispose();
  }
}

function syncDecorObject(
  group: THREE.Group,
  item: DecorPlacement,
  selected: boolean,
) {
  group.position.set(item.x, 0, item.z);
  group.rotation.y = item.rotation;
  group.scale.setScalar(item.scale);
  const marker = group.getObjectByName("decor-selection-marker");
  if (marker) marker.visible = selected;
}

function disposeAndRemove(parent: THREE.Object3D, object: THREE.Object3D) {
  parent.remove(object);
  disposeObjectTree(object);
}

type ModeTransition = {
  startedAt: number;
  durationMs?: number;
  fromPosition: THREE.Vector3;
  toPosition: THREE.Vector3;
  fromQuaternion: THREE.Quaternion;
  toQuaternion: THREE.Quaternion;
  fromFov: number;
  toFov: number;
  finish: () => void;
};

type GalleryRuntime = {
  sync: (
    draft: GalleryDraft,
    selectedId?: string,
    selectedDecorId?: string,
  ) => void;
  setViewMode: (mode: GalleryViewMode) => void;
  setEditorMode: (mode: GalleryEditorMode) => void;
  setEditorCutaway: (open: boolean) => void;
  zoomArrange: (direction: -1 | 1) => void;
  resetView: () => void;
  focusWall: (wall: WallId) => void;
  focusArtwork: (id: string) => void;
  focusPavilionZone: (zone: PavilionZoneId) => void;
  startGuidedTour: () => void;
  skipGuidedTour: () => void;
  pauseOrResumeGuidedTour: () => void;
  stepGuidedTour: (direction: -1 | 1) => void;
  smartView: () => void;
  setTouchMovement: (direction?: "forward" | "backward" | "left" | "right") => void;
  capture: GallerySceneCapture;
};

type GalleryTourPose = {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  label: string;
  artworkId?: string;
  isStop?: boolean;
};

type GalleryActiveTour = {
  poses: GalleryTourPose[];
  startedAt: number;
  duration: number;
  segment: number;
  pausedAt?: number;
  lastUiUpdate: number;
  timing: TourTiming;
};

function GallerySceneRenderer({
  presentation,
  onArrivalChange,
  draft,
  selectedId,
  selectedDecorId,
  focusWall,
  focusArtwork,
  onSelect,
  onSelectDecor,
  onMoveDecor,
  onMoveArtwork,
  onViewPlacementChange,
  visitor = false,
  viewMode = "walk",
  playIntro = false,
  contentReady = true,
  onRetryContent,
  onIntroComplete,
  onArtworkFocus,
  onCaptureReady,
  onViewModeChange,
  onEditorModeChange,
  artworkCount,
  artworkDirectoryExpanded,
  artworkDirectoryUnavailable,
  artworkButtonRef,
  onOpenArtworkDirectory,
  onExitSpace,
}: GallerySceneProps) {
  const host = useRef<HTMLDivElement>(null);
  const introPlayed = useRef(false);
  const cameraState = useRef<{
    templateId: GalleryDraft["templateId"];
    position: THREE.Vector3;
    target: THREE.Vector3;
  } | null>(null);
  const roomTurn = useRef<((direction: -1 | 1) => void) | null>(null);
  const runtime = useRef<GalleryRuntime | null>(null);
  const [editorMode, setEditorMode] = useState<GalleryEditorMode>("arrange");
  const [editorCutaway, setEditorCutaway] = useState(true);
  const [activePavilionZone, setActivePavilionZone] =
    useState<PavilionZoneId>("central-axis");
  const [tourState, setTourState] = useState<VisitorTourState>(IDLE_VISITOR_TOUR);
  const [smartViewLabel, setSmartViewLabel] = useState("Artwork views");
  const [exitPortalFocused, setExitPortalFocused] = useState(false);
  const latest = useRef({
    draft,
    selectedId,
    selectedDecorId,
    onSelect,
    onSelectDecor,
    onMoveDecor,
    onMoveArtwork,
    onViewPlacementChange,
    visitor,
    viewMode,
    editorMode,
    editorCutaway,
    playIntro,
    contentReady,
    onRetryContent,
    presentation,
  onArrivalChange,
    onIntroComplete,
    onArtworkFocus,
    onViewModeChange,
    onExitSpace,
  });
  const [arrivalAttempt, setArrivalAttempt] = useState(0);
  const runtimeKey = `${draft.templateId}:${draft.scan ? [draft.scan.width, draft.scan.depth, draft.scan.height] : ""}:${visitor ? "visitor" : "editor"}:${arrivalAttempt}`;
  useEffect(() => {
    latest.current = {
      draft,
      selectedId,
      selectedDecorId,
      onSelect,
      onSelectDecor,
      onMoveDecor,
      onMoveArtwork,
      onViewPlacementChange,
      visitor,
      viewMode,
      editorMode,
      editorCutaway,
      playIntro,
    contentReady,
    onRetryContent,
    presentation,
  onArrivalChange,
      onIntroComplete,
      onArtworkFocus,
      onViewModeChange,
      onExitSpace,
    };
  }, [
    draft,
    selectedId,
    selectedDecorId,
    onSelect,
    onSelectDecor,
    onMoveDecor,
    onMoveArtwork,
    onViewPlacementChange,
    visitor,
    viewMode,
    editorMode,
    editorCutaway,
    playIntro,
    contentReady,
    onRetryContent,
    presentation,
  onArrivalChange,
    onIntroComplete,
    onArtworkFocus,
    onViewModeChange,
    onExitSpace,
  ]);
  useEffect(() => {
    if (!host.current) return;
    const element = host.current;
    const sceneStartedAt = performance.now();
    let sceneSetupReported = false;
    const initial = latest.current;
    let currentDraft = initial.draft;
    let sceneRevision = 0;
    let sceneTexturesPending = false;
    let currentSelectedId = initial.selectedId;
    let currentSelectedDecorId = initial.selectedDecorId;
    let mode: GallerySceneMode = initial.visitor
      ? initial.viewMode
      : initial.editorMode;
    let editorCutawayOpen = initial.editorCutaway;
    let disposed = false;
    const scene = new THREE.Scene();
    const template = getTemplate(currentDraft.templateId, currentDraft.scan);
    const [templateW, templateD] = template.dimensions;
    const dividerWidth = template.dividerWidth ?? PAVILION_DIVIDER_WIDTH;
    const quality = getRenderQuality();
    const premiumQuality = premiumQualityForTier(quality.tier);
    const camera = new THREE.PerspectiveCamera(
      mode === "walk" ? 62 : initial.visitor ? 46 : 48,
      1,
      0.1,
      160,
    );
    camera.position.set(...template.camera);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality.antialias,
        powerPreference:
          quality.tier === "low" ? "default" : "high-performance",
      });
    } catch {
      trackTelemetry("three_runtime_health", { runtime: "studio_viewer", outcome: "renderer_failed" });
      return showSceneError(element);
    }
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotionPreference = () => {
      element.dataset.motion = reducedMotion.matches ? "reduced" : "full";
    };
    reducedMotion.addEventListener("change", updateMotionPreference);
    renderer.setPixelRatio(quality.dpr);
    renderer.shadowMap.enabled = quality.shadows;
    // PCFSoftShadowMap is deprecated in current Three.js and aliases to PCF.
    // Keep one supported filtered path; tier differences live in map size,
    // light count and material/probe resolution instead.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // Rooms and light rigs are static between authored edits. Re-rendering all
    // shadow maps every animation frame was the largest avoidable mobile GPU
    // cost and also made reflection/shadow timing diverge under load.
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const initialLightingProfile = roomLightingProfile(
      currentDraft.templateId,
      currentDraft.lighting,
      quality.tier,
    );
    renderer.toneMappingExposure = initialLightingProfile.toneMappingExposure;
    configureSceneCanvas(
      renderer.domElement,
      initial.visitor
        ? "Interactive virtual Space. Focus this view to use keyboard movement."
        : mode === "walk"
          ? "Space Walk Preview. Focus this view to use keyboard movement."
          : "Interactive Studio arranger.",
    );
    renderer.domElement.dataset.sceneCanvas = "room";
    renderer.domElement.dataset.interaction = mode === "walk" ? "walk" : mode;
    element.dataset.quality = quality.tier;
    element.dataset.shadowFiltering = "pcf";
    element.dataset.surfaceAnisotropy = String(premiumQuality.surfaceAnisotropy);
    element.dataset.artworkAnisotropy = String(premiumQuality.artworkAnisotropy);
    element.dataset.reflectionProbeSize = String(premiumQuality.reflectionProbeSize);
    updateMotionPreference();
    element.dataset.sceneMode = mode;
    element.dataset.editing =
      !initial.visitor && mode === "arrange" ? "enabled" : "disabled";
    element.dataset.transition = "idle";
    element.dataset.rendererPersistent = "true";
    element.dataset.lightingPreset = currentDraft.lighting;
    element.dataset.toneMappingExposure =
      renderer.toneMappingExposure.toFixed(2);
    if (currentDraft.templateId === "pavilion")
      element.dataset.pavilionZone = "central-axis";
    element.appendChild(renderer.domElement);
    const focusCanvas = () =>
      renderer.domElement.focus({ preventScroll: true });
    renderer.domElement.addEventListener("pointerdown", focusCanvas);
    const lightTables = prepareAreaLighting();
    let baseEnvironmentTarget = createGalleryEnvironment(
      renderer,
      currentDraft.templateId,
    );
    scene.environment = baseEnvironmentTarget.texture;
    scene.environmentIntensity = initialLightingProfile.environmentIntensity;
    element.dataset.environmentIntensity =
      scene.environmentIntensity.toFixed(2);
    const controls = new OrbitControls(camera, renderer.domElement);
    if (initial.presentation) renderer.domElement.style.touchAction = "pan-y pinch-zoom";
    const largestDimension = Math.max(templateW, templateD);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.target.set(
      0,
      initial.visitor ? template.height * 0.36 : 1.6,
      initial.visitor ? 0 : -1.5,
    );
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = initial.visitor ? largestDimension * 0.42 : 1.45;
    controls.maxDistance = initial.visitor
      ? largestDimension * 1.75
      : arrangeZoomLimit(templateW, templateD, 0);
    camera.far = Math.max(camera.far, controls.maxDistance + largestDimension * 2);
    controls.enablePan =
      initial.visitor || currentDraft.templateId === "pavilion";
    controls.screenSpacePanning = true;
    controls.enableZoom = true;
    controls.zoomSpeed = 0.7;
    controls.zoomToCursor = true;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
    controls.touches.TWO = initial.visitor
      ? THREE.TOUCH.DOLLY_PAN
      : THREE.TOUCH.DOLLY_ROTATE;
    controls.autoRotate = false;
    if (
      !initial.visitor &&
      cameraState.current?.templateId === currentDraft.templateId
    ) {
      camera.position.copy(cameraState.current.position);
      controls.target.copy(cameraState.current.target);
    }
    const editorOpenTop =
      !initial.visitor && mode === "arrange" && editorCutawayOpen;
    const {
      w,
      d,
      h,
      finishes,
      decorObjects,
      floorMesh,
      wallSurfaces,
      exteriorWalls,
      architecture,
      roof,
      ceilingPlane,
      ceilingDetails,
    } = buildRoom(
      scene,
      currentDraft,
      mode === "arrange" ? currentSelectedDecorId : undefined,
      initial.visitor && mode === "overview",
      editorOpenTop,
      quality.tier,
    );
    const scanDetails = new THREE.Group();
    let scanned: ReturnType<typeof mountScannedRoom> | undefined;
    if (currentDraft.scan) {
      scene.add(scanDetails);
      scanned = mountScannedRoom(currentDraft.scan, scanDetails, quality.tier === 'low');
    }
    const storyArchitecture = initial.presentation ? createStoryArchitecture(scene, renderer, floorMesh, [...exteriorWalls, architecture], w, d, h) : undefined;
    let premiumEnvironment: PremiumEnvironmentHandle | undefined;
    const isCutawayActive = () =>
      latest.current.presentation ? Boolean(latest.current.presentation.current.cutaway) : initial.visitor
        ? mode === "overview"
        : mode === "arrange" && editorCutawayOpen;
    let shadowBudget = quality.shadowMapSize >= 2048 ? 3 : quality.shadowMapSize >= 1024 ? 2 : 1;
    const mountLights = (draft: GalleryDraft) => addLighting(
      scene, draft, w, d, h, isCutawayActive(), quality.shadowMapSize, quality.tier,
      premiumEnvironment?.loaded ?? false, shadowBudget,
    );
    let lighting = mountLights(currentDraft);
    const roomBounds = {
      minX: -w / 2 + 0.45,
      maxX: w / 2 - 0.45,
      minZ: -d / 2 + 0.45,
      maxZ: d / 2 - 0.45,
    };
    const artworkObjects: ArtworkObject[] = [];
    const artworkById = new Map<string, GalleryDraft["artworks"][number]>();
    const decorById = new Map<string, THREE.Group>();
    currentDraft.decor.forEach((item, index) => {
      const object = decorObjects[index];
      if (object) decorById.set(item.id, object);
    });
    let collision: PlanarCollisionSystem = createPlanarCollisionSystem([]);
    const rebuildCollision = () => {
      collision = createPlanarCollisionSystem(
        [
          ...planarCollidersFromObjects([architecture, ...decorById.values()], VISITOR_EYE_HEIGHT),
          ...currentDraft.scan ? scannedColliders(currentDraft.scan) : [],
        ],
        .36,
        roomBounds,
      );
    };
    if (currentDraft.scan) rebuildCollision();
    let onWalkIntent = () => undefined;
    let onWalkEscape = () => undefined;
    const navigation = createFirstPersonWalk(
      camera,
      renderer.domElement,
      () => roomBounds,
      (next, previous) => collision.resolve(next, previous),
      (from, to) => collision.findPath(from, to),
      () => onWalkIntent(),
      () => onWalkEscape(),
      !initial.presentation,
      defaultWalkPace(currentDraft.templateId),
    );
    const walkMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.25, 32),
      new THREE.MeshBasicMaterial({
        color: "#d9ff43",
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
      }),
    );
    walkMarker.rotation.x = -Math.PI / 2;
    walkMarker.position.y = 0.018;
    walkMarker.visible = false;
    walkMarker.userData.noWalkCollision = true;
    scene.add(walkMarker);
    const cameraQuaternionFor = (
      position: THREE.Vector3,
      target: THREE.Vector3,
    ) => {
      const probe = camera.clone();
      probe.position.copy(position);
      probe.lookAt(target);
      return probe.quaternion.clone();
    };
    const fitMobileArrange = () => {
      if ((!currentDraft.scan && element.clientWidth > 900) || initial.visitor) return;
      const pose = fitArrangeCamera(templateW, templateD, h, element.clientWidth / Math.max(1, element.clientHeight));
      camera.position.copy(pose.position); controls.target.copy(pose.target);
      controls.maxDistance = arrangeZoomLimit(templateW, templateD, pose.distance);
      camera.far = Math.max(160, controls.maxDistance + largestDimension * 2);
    };
    if (!cameraState.current) fitMobileArrange();
    const arrangeState = {
      position: camera.position.clone(),
      quaternion: cameraQuaternionFor(camera.position, controls.target),
      target: controls.target.clone(),
      fov: 48,
    };
    const finalLook = new THREE.Vector3(0, VISITOR_EYE_HEIGHT, -1);
    const enter = () => {
      const start = new THREE.Vector3(0, VISITOR_EYE_HEIGHT, d / 2 - (currentDraft.scan ? .55 : 1));
      return currentDraft.scan ? openWalkPosition(start, roomBounds, collision) : start;
    };
    const walkPosition = enter();
    const walkState = {
      position: walkPosition,
      quaternion: cameraQuaternionFor(walkPosition, finalLook),
      fov: navigation.preferredFov(),
    };
    const overviewTarget = new THREE.Vector3(0, h * 0.34, 0);
    const overviewPosition = new THREE.Vector3(
      templateW * 0.68,
      h + Math.max(5.2, templateW * 0.27),
      templateD * 0.78,
    );
    const overviewState = {
      position: overviewPosition.clone(),
      quaternion: cameraQuaternionFor(overviewPosition, overviewTarget),
      fov: 46,
    };
    if (mode === "walk") {
      camera.position.copy(walkState.position);
      camera.quaternion.copy(walkState.quaternion);
      camera.fov = walkState.fov;
    } else if (mode === "overview") {
      camera.position.copy(overviewState.position);
      camera.quaternion.copy(overviewState.quaternion);
      camera.fov = overviewState.fov;
      controls.target.copy(overviewTarget);
    } else {
      camera.position.copy(arrangeState.position);
      camera.quaternion.copy(arrangeState.quaternion);
      camera.fov = arrangeState.fov;
      controls.target.copy(arrangeState.target);
    }
    camera.updateProjectionMatrix();
    controls.enabled = mode !== "walk";
    controls.enablePan =
      mode === "overview" ||
      (mode === "arrange" && currentDraft.templateId === "pavilion");
    navigation.syncFromCamera();
    navigation.setEnabled(false);
    const status = createSceneStatus(element, "Preparing 3D Space…");
    let arrivalReady = false;
    let preparingArrival = false;
    let arrivalFailed = false;
    let environmentSettled = false;
    let arrivalRevision = 0;
    let preparationAbort = new AbortController();
    let intro: ReturnType<typeof createCinematicIntro> | null = null;
    element.dataset.arrival = "loading";
    latest.current.onArrivalChange?.("loading");
    element.dataset.intro = "waiting";
    const arrival = document.createElement("div");
    arrival.className = "space-arrival";
    const arrivalLabel = document.createElement("p");
    arrivalLabel.textContent = "LIEUVA / PREPARING YOUR SPACE";
    const arrivalTitle = document.createElement("strong");
    arrivalTitle.textContent = template.name;
    const arrivalDetail = document.createElement("span");
    const arrivalProgress = document.createElement("progress");
    arrivalProgress.max = 100;
    arrivalProgress.setAttribute("aria-label", "Space preparation progress");
    arrival.append(arrivalLabel, arrivalTitle, arrivalProgress, arrivalDetail);
    element.appendChild(arrival);
    const reportArrival = (message: string, progress?: number) => {
      if (arrivalReady || disposed) return;
      arrivalDetail.textContent = message;
      if (progress === undefined) arrivalProgress.removeAttribute("value");
      else arrivalProgress.value = Math.max(arrivalProgress.value, progress);
      status.update(message, progress);
    };
    const retryArrival = document.createElement("button");
    retryArrival.type = "button";
    retryArrival.textContent = "Try again";
    retryArrival.hidden = true;
    retryArrival.onclick = () => {
      if (!latest.current.contentReady && latest.current.onRetryContent)
        latest.current.onRetryContent();
      // Recreate scene-owned requests and GPU resources, retaining the current draft.
      setArrivalAttempt((attempt) => attempt + 1);
    };
    const failArrival = () => {
      if (disposed || arrivalReady) return;
      arrivalRevision += 1;
      preparationAbort.abort();
      arrivalFailed = true;
      arrival.classList.remove("is-ready");
      element.dataset.arrival = "error";
      latest.current.onArrivalChange?.("error");
      reportArrival("This Space could not finish loading. Check your connection and try again.");
      retryArrival.hidden = false;
    };
    // Covers architecture, collection hydration and GPU preparation as well as images.
    const arrivalDeadline = window.setTimeout(failArrival, 90_000);
    arrival.appendChild(retryArrival);
    reportArrival("Loading architecture and materials…");
    const beginIntro = () => {
      if (!arrivalReady || mode !== "walk" || introPlayed.current || !latest.current.playIntro) return;
      intro = createCinematicIntro(camera, galleryIntroTour(currentDraft), navigation,
        element, () => {
          introPlayed.current = true;
          walkState.position.copy(camera.position);
          walkState.quaternion.copy(camera.quaternion);
          latest.current.onIntroComplete?.();
        }, "Private view", currentDraft.title);
    };
    let activeGuidedTour: GalleryActiveTour | null = null;
    let smartGalleryViewIndex = -1;
    const applyCutawayMode = () => {
      const active = isCutawayActive();
      roof.visible = ceilingPlane.visible = ceilingDetails.visible = !active;
      scanned?.cutaway(active, currentDraft.ceiling);
      exteriorWalls.forEach((mesh) => {
        const material = mesh.material as THREE.MeshPhysicalMaterial;
        material.transparent = active;
        material.depthWrite = !active;
        material.side = active ? THREE.DoubleSide : THREE.FrontSide;
        if (!active) material.opacity = 1;
        material.needsUpdate = true;
      });
      architecture.traverse((object) => {
        if (object.userData.hideInCutaway) object.visible = !active;
        if (object.userData.roomPartition) {
          const mesh = object as THREE.Mesh;
          const material = mesh.material as THREE.MeshPhysicalMaterial;
          material.transparent = active;
          material.opacity = active && !initial.presentation ? 0.38 : 1;
          material.depthWrite = !active;
          material.needsUpdate = true;
        }
      });
      lighting.rig.traverse((object) => {
        if (object.userData.hideInCutaway) object.visible = !active;
      });
      premiumEnvironment?.apply(active, currentDraft);
      element.dataset.cutaway = active ? "active" : "inactive";
      element.dataset.roofPreference = editorCutawayOpen ? "open" : "ceiling";
      // The previous stationary frame no longer represents this roof state.
      element.dataset.renderIdle = "false";
      renderer.shadowMap.needsUpdate = true;
    };
    applyCutawayMode();
    let reflectionEnvironmentTarget: THREE.WebGLRenderTarget | null = null;
    let reflectionTimer = 0;
    let reflectionFrame = 0;
    let reflectionIdle = 0;
    let reflectionProgress = initial.presentation?.current.progress;
    const idleWindow = window as Window & {
      requestIdleCallback?: (
        callback: IdleRequestCallback,
        options?: IdleRequestOptions,
      ) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const cancelScheduledRoomReflection = () => {
      window.clearTimeout(reflectionTimer);
      reflectionTimer = 0;
      if (reflectionFrame) cancelAnimationFrame(reflectionFrame);
      reflectionFrame = 0;
      if (reflectionIdle && idleWindow.cancelIdleCallback)
        idleWindow.cancelIdleCallback(reflectionIdle);
      reflectionIdle = 0;
    };
    const roomProbe = new THREE.Vector3(0, h * .48,
      currentDraft.templateId === "pavilion" ? 9 : currentDraft.templateId === "nocturne" ? 3.2 : 0);
    const roomBoundsForProbe = new THREE.Vector3(w / 2, 0, d / 2);
    let probeFloor: THREE.MeshPhysicalMaterial | undefined;
    const bakeRoomReflection = () => {
      reflectionFrame = 0;
      if (disposed || quality.tier === "low") return;
      // A delayed probe callback can run before the next presentation RAF. Its
      // progress is then unchanged even though playback is active. Check the
      // explicit transport state too, so slow frames cannot admit a probe bake.
      // Avoid baking an untextured floor or wall after a slow swatch change.
      const presentation = latest.current.presentation?.current;
      if (arrivalReady && (sceneTexturesPending || draggedArtwork || draggedDecor || modeTransition || (presentation &&
        (presentation.playing?.current || reflectionProgress !== presentation.progress)))) {
        scheduleRoomReflection();
        return;
      }
      const visibility = new Map<THREE.Object3D, boolean>();
      const materialStates = new Map<
        THREE.Material,
        {
          transparent: boolean;
          opacity: number;
          depthWrite: boolean;
          side: THREE.Side;
        }
      >();
      const rememberVisibility = (object: THREE.Object3D, visible: boolean) => {
        if (!visibility.has(object)) visibility.set(object, object.visible);
        object.visible = visible;
      };
      const closeSurface = (mesh: THREE.Mesh) => {
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        materials.forEach((material) => {
          if (!materialStates.has(material))
            materialStates.set(material, {
              transparent: material.transparent,
              opacity: material.opacity,
              depthWrite: material.depthWrite,
              side: material.side,
            });
          material.transparent = false;
          material.opacity = 1;
          material.depthWrite = true;
          material.side = THREE.FrontSide;
          material.needsUpdate = true;
        });
      };
      [roof, ceilingPlane, ceilingDetails].forEach((object) =>
        rememberVisibility(object, true),
      );
      exteriorWalls.forEach(closeSurface);
      architecture.traverse((object) => {
        if (object.userData.hideInCutaway) rememberVisibility(object, true);
        if (object.userData.roomPartition && (object as THREE.Mesh).isMesh)
          closeSurface(object as THREE.Mesh);
      });
      lighting.rig.traverse((object) => {
        if (object.userData.hideInCutaway) rememberVisibility(object, true);
      });
      scene.traverse((object) => {
        if (
          object === walkMarker ||
          object.name === "decor-selection-marker" ||
          object.name === "artwork-selection-marker"
        )
          rememberVisibility(object, false);
      });
      premiumEnvironment?.apply(false, currentDraft);
      if (probeFloor !== floorMesh.material) {
        probeFloor = floorMesh.material;
        projectRoomProbe(probeFloor, roomProbe, roomBoundsForProbe);
      }
      roomBoundsForProbe.y = 0;
      // A closed-room capture cannot reuse cutaway shadows, or vice versa.
      if (isCutawayActive()) renderer.shadowMap.needsUpdate = true;
      let nextTarget: THREE.WebGLRenderTarget | null = null;
      try {
        nextTarget = captureRoomEnvironment(
          renderer,
          scene,
          baseEnvironmentTarget.texture,
          roomProbe,
          Math.max(w, d) * 1.8,
          premiumQuality.reflectionProbeSize,
        );
      } catch {
        element.dataset.reflections = "light-card-pmrem";
      } finally {
        visibility.forEach((visible, object) => {
          object.visible = visible;
        });
        materialStates.forEach((state, material) => {
          material.transparent = state.transparent;
          material.opacity = state.opacity;
          material.depthWrite = state.depthWrite;
          material.side = state.side;
          material.needsUpdate = true;
        });
        premiumEnvironment?.apply(isCutawayActive(), currentDraft);
        if (isCutawayActive()) renderer.shadowMap.needsUpdate = true;
      }
      if (nextTarget || reflectionEnvironmentTarget) {
        roomBoundsForProbe.y = currentDraft.templateId === "pavilion" && currentDraft.ceiling === "skylight" ? 8.9 : h;
      }
      if (!nextTarget) return;
      const previous = reflectionEnvironmentTarget;
      reflectionEnvironmentTarget = nextTarget;
      scene.environment = nextTarget.texture;
      sceneRevision += 1;
      previous?.dispose();
      element.dataset.reflections = "room-probe";
    };
    const scheduleRoomReflection = () => {
      if (!arrivalReady) return;
      if (quality.tier === "low") {
        element.dataset.reflections = "light-card-pmrem";
        return;
      }
      cancelScheduledRoomReflection();
      reflectionProgress = latest.current.presentation?.current.progress;
      element.dataset.reflections = "room-probe-pending";
      reflectionTimer = window.setTimeout(() => {
        reflectionTimer = 0;
        const queueBake = () => {
          reflectionIdle = 0;
          reflectionFrame = requestAnimationFrame(bakeRoomReflection);
        };
        if (idleWindow.requestIdleCallback)
          reflectionIdle = idleWindow.requestIdleCallback(queueBake, {
            timeout: 1_200,
          });
        else queueBake();
      }, 650);
    };
    scheduleRoomReflection();
    let modeTransition: ModeTransition | null = null;
    let orbitAnimation: {
      start: number;
      from: number;
      to: number;
      radius: number;
      y: number;
      rotateInPlace?: boolean;
    } | null = null;
    let wallCameraAnimation: {
      start: number;
      fromPosition: THREE.Vector3;
      fromTarget: THREE.Vector3;
      toPosition: THREE.Vector3;
      toTarget: THREE.Vector3;
    } | null = null;
    const inwardNormals: Record<WallId, THREE.Vector3> = {
      north: new THREE.Vector3(0, 0, 1),
      south: new THREE.Vector3(0, 0, -1),
      west: new THREE.Vector3(1, 0, 0),
      east: new THREE.Vector3(-1, 0, 0),
      "divider-front": new THREE.Vector3(0, 0, 1),
      "divider-back": new THREE.Vector3(0, 0, -1),
      "north-cross-west": new THREE.Vector3(0, 0, 1),
      "north-room-west": new THREE.Vector3(0, 0, -1),
      "north-cross-east": new THREE.Vector3(0, 0, 1),
      "north-room-east": new THREE.Vector3(0, 0, -1),
      "south-cross-west": new THREE.Vector3(0, 0, -1),
      "south-room-west": new THREE.Vector3(0, 0, 1),
      "south-cross-east": new THREE.Vector3(0, 0, -1),
      "south-room-east": new THREE.Vector3(0, 0, 1),
    };
    const setWalkPoseForSelected = () => {
      if (initial.visitor) return false;
      const artwork = currentDraft.artworks.find(
        (item) => item.id === currentSelectedId && !item.hidden,
      );
      if (!artwork) return false;
      const target = new THREE.Vector3(
        ...WALLS[artwork.wall].position(artwork.x, artwork.y, w, d),
      );
      const position = target
        .clone()
        .addScaledVector(
          inwardNormals[artwork.wall],
          currentDraft.templateId === "pavilion" ? 4.2 : 2.8,
        );
      position.set(
        THREE.MathUtils.clamp(position.x, roomBounds.minX, roomBounds.maxX),
        VISITOR_EYE_HEIGHT,
        THREE.MathUtils.clamp(position.z, roomBounds.minZ, roomBounds.maxZ),
      );
      if (currentDraft.scan) openWalkPosition(position, roomBounds, collision);
      walkState.position.copy(position);
      walkState.quaternion.copy(cameraQuaternionFor(position, target));
      walkState.fov = navigation.preferredFov();
      return true;
    };
    const setMode = (nextMode: GallerySceneMode) => {
      if (
        nextMode === mode ||
        (initial.visitor && nextMode === "arrange") ||
        (!initial.visitor && nextMode === "overview")
      )
        return;
      if (mode === "arrange") cancelEditorGesture();
      if (activeGuidedTour) stopGuidedTour("mode-change");
      intro?.skip();
      intro = null;
      latest.current.onArtworkFocus?.(null);
      walkMarker.visible = false;
      wallCameraAnimation = null;
      orbitAnimation = null;
      editorZoomDistance = null;
      if (mode === "arrange") {
        arrangeState.position.copy(camera.position);
        arrangeState.quaternion.copy(camera.quaternion);
        arrangeState.target.copy(controls.target);
        arrangeState.fov = camera.fov;
      } else if (mode === "walk") {
        walkState.position.copy(camera.position);
        walkState.quaternion.copy(camera.quaternion);
        walkState.fov = navigation.preferredFov();
        if (initial.visitor && nextMode === "overview") {
          overviewTarget.set(
            THREE.MathUtils.clamp(
              camera.position.x,
              roomBounds.minX,
              roomBounds.maxX,
            ),
            h * 0.34,
            THREE.MathUtils.clamp(
              camera.position.z - d * 0.08,
              roomBounds.minZ,
              roomBounds.maxZ,
            ),
          );
          overviewState.position
            .copy(overviewTarget)
            .add(
              new THREE.Vector3(
                templateW * 0.68,
                h + Math.max(5.2, templateW * 0.27),
                templateD * 0.58,
              ),
            );
          overviewState.quaternion.copy(
            cameraQuaternionFor(overviewState.position, overviewTarget),
          );
        }
      } else {
        overviewState.position.copy(camera.position);
        overviewState.quaternion.copy(camera.quaternion);
        overviewState.fov = camera.fov;
      }
      if (!initial.visitor && nextMode === "walk") setWalkPoseForSelected();
      mode = nextMode;
      applyCutawayMode();
      artworkObjects.forEach((object) => {
        const artwork = artworkById.get(object.userData.artworkId);
        if (artwork)
          syncArtworkObject(
            object,
            artwork,
            mode === "arrange" && currentSelectedId === artwork.id,
            w,
            d,
            premiumQuality.artworkAnisotropy,
          );
      });
      decorById.forEach((object, id) => {
        const item = currentDraft.decor.find(
          (candidate) => candidate.id === id,
        );
        if (item)
          syncDecorObject(
            object,
            item,
            mode === "arrange" && currentSelectedDecorId === id,
          );
      });
      element.dataset.sceneMode = mode;
      element.dataset.editorMode = initial.visitor
        ? "visitor"
        : mode === "walk"
          ? "walk-preview"
          : "arrange";
      element.dataset.editing =
        !initial.visitor && mode === "arrange" ? "enabled" : "disabled";
      element.dataset.dollhouse = mode === "overview" ? "active" : "inactive";
      element.dataset.transition = `to-${mode === "walk" && !initial.visitor ? "walk-preview" : mode}`;
      renderer.domElement.dataset.interaction = mode === "walk" ? "walk" : mode;
      renderer.domElement.setAttribute(
        "aria-label",
        initial.visitor
          ? "Interactive virtual Space. Focus this view to use keyboard movement."
          : mode === "walk"
            ? "Space Walk Preview. Focus this view to use keyboard movement."
            : "Interactive Studio arranger.",
      );
      controls.enabled = false;
      navigation.setEnabled(false);
      const targetState =
        mode === "walk"
          ? walkState
          : mode === "overview"
            ? overviewState
            : arrangeState;
      const finish = () => {
        camera.position.copy(targetState.position);
        camera.quaternion.copy(targetState.quaternion);
        camera.fov = targetState.fov;
        camera.updateProjectionMatrix();
        if (mode === "overview") {
          controls.target.copy(overviewTarget);
          controls.enablePan = true;
          controls.enabled = true;
          controls.update();
        } else if (mode === "arrange") {
          controls.target.copy(arrangeState.target);
          controls.enablePan = currentDraft.templateId === "pavilion";
          controls.enabled = true;
          controls.update();
        } else {
          controls.enabled = false;
          navigation.syncFromCamera();
          navigation.setEnabled(true);
          renderer.domElement.focus({ preventScroll: true });
        }
        modeTransition = null;
        element.dataset.transition = "idle";
        status.ready(
          mode === "walk" && !initial.visitor
            ? "Walk preview ready. Editing is locked."
            : mode === "arrange"
              ? "Arrange view ready."
              : mode === "overview"
                ? "Overview ready."
                : "Space Walk Preview ready.",
        );
      };
      modeTransition = {
        startedAt: performance.now(),
        fromPosition: camera.position.clone(),
        toPosition: targetState.position.clone(),
        fromQuaternion: camera.quaternion.clone(),
        toQuaternion: targetState.quaternion.clone(),
        fromFov: camera.fov,
        toFov: targetState.fov,
        finish,
      };
      if (reducedMotion.matches) finish();
    };
    const resetSceneView = () => {
      if (activeGuidedTour) stopGuidedTour("reset");
      wallCameraAnimation = null;
      orbitAnimation = null;
      modeTransition = null;
      navigation.setEnabled(false);
      if (mode === "arrange") {
        arrangeState.position.set(...template.camera);
        arrangeState.target.set(0, 1.6, -1.5);
        camera.position.copy(arrangeState.position); controls.target.copy(arrangeState.target);
        fitMobileArrange();
        arrangeState.position.copy(camera.position); arrangeState.target.copy(controls.target);
        arrangeState.quaternion.copy(
          cameraQuaternionFor(arrangeState.position, arrangeState.target),
        );
        arrangeState.fov = 48;
        camera.position.copy(arrangeState.position);
        camera.quaternion.copy(arrangeState.quaternion);
        camera.fov = arrangeState.fov;
        controls.target.copy(arrangeState.target);
        controls.enabled = true;
        controls.update();
      } else if (mode === "walk") {
        if (!setWalkPoseForSelected()) {
          walkState.position.copy(enter());
          walkState.quaternion.copy(
            cameraQuaternionFor(walkState.position, finalLook),
          );
          walkState.fov = navigation.preferredFov();
        }
        camera.position.copy(walkState.position);
        camera.quaternion.copy(walkState.quaternion);
        camera.fov = walkState.fov;
        navigation.syncFromCamera();
        navigation.setEnabled(true);
        renderer.domElement.focus({ preventScroll: true });
      } else {
        overviewTarget.set(0, h * 0.34, 0);
        overviewState.position.set(
          templateW * 0.68,
          h + Math.max(5.2, templateW * 0.27),
          templateD * 0.78,
        );
        overviewState.quaternion.copy(
          cameraQuaternionFor(overviewState.position, overviewTarget),
        );
        camera.position.copy(overviewState.position);
        camera.quaternion.copy(overviewState.quaternion);
        camera.fov = overviewState.fov;
        controls.target.copy(overviewTarget);
        controls.enabled = true;
        controls.update();
      }
      camera.updateProjectionMatrix();
      element.dataset.transition = "idle";
      status.ready(
        mode === "walk" && currentSelectedId
          ? "View reset in front of the selected artwork."
          : "View reset.",
      );
    };
    const setEditorCutawayMode = (open: boolean) => {
      if (initial.visitor || editorCutawayOpen === open) return;
      editorCutawayOpen = open;
      applyCutawayMode();
      status.ready(
        open ? "Open-roof arrange view ready." : "Ceiling preview ready.",
      );
    };
    const focusWallView = (wall: WallId) => {
      if (initial.visitor || mode !== "arrange") return;
      const artwork =
        currentDraft.artworks.find(
          (item) => item.id === currentSelectedId && item.wall === wall,
        ) ?? currentDraft.artworks.find((item) => item.wall === wall);
      const x = artwork?.x ?? 0;
      const y = artwork?.y ?? Math.min(2.35, h * 0.48);
      const [px, py, pz] = WALLS[wall].position(x, y, w, d);
      const toTarget = new THREE.Vector3(px, py, pz);
      const distance = currentDraft.templateId === "pavilion" ? 8.2 : 5.4;
      const toPosition = toTarget
        .clone()
        .addScaledVector(inwardNormals[wall], distance);
      toPosition.y = THREE.MathUtils.clamp(py + 0.55, 2.05, h - 0.45);
      toPosition.x = THREE.MathUtils.clamp(
        toPosition.x,
        roomBounds.minX,
        roomBounds.maxX,
      );
      toPosition.z = THREE.MathUtils.clamp(
        toPosition.z,
        roomBounds.minZ,
        roomBounds.maxZ,
      );
      if (reducedMotion.matches) {
        camera.position.copy(toPosition);
        controls.target.copy(toTarget);
        camera.lookAt(toTarget);
        controls.update();
      } else {
        wallCameraAnimation = {
          start: performance.now(),
          fromPosition: camera.position.clone(),
          fromTarget: controls.target.clone(),
          toPosition,
          toTarget,
        };
        orbitAnimation = null;
        controls.enabled = false;
      }
    };
    const focusPavilionZoneView = (zoneId: PavilionZoneId) => {
      if (
        (initial.visitor ? mode !== "overview" : mode !== "arrange") ||
        currentDraft.templateId !== "pavilion"
      )
        return;
      const zone = PAVILION_ZONES.find((item) => item.id === zoneId);
      const view = pavilionZoneCamera(zoneId, template.dimensions, h);
      const toPosition = new THREE.Vector3(...view.position);
      const toTarget = new THREE.Vector3(...view.target);
      orbitAnimation = null;
      element.dataset.pavilionZone = zoneId;
      status.ready(`${zone?.label ?? "Forum zone"} ready.`);
      if (reducedMotion.matches) {
        camera.position.copy(toPosition);
        controls.target.copy(toTarget);
        camera.lookAt(toTarget);
        controls.update();
      } else {
        wallCameraAnimation = {
          start: performance.now(),
          fromPosition: camera.position.clone(),
          fromTarget: controls.target.clone(),
          toPosition,
          toTarget,
        };
        controls.enabled = false;
      }
    };
    const focusArtworkView = (id: string) => {
      if (!initial.visitor || mode !== "walk" || activeGuidedTour) return;
      const pose = galleryTourPoses().find((item) => item.artworkId === id);
      if (!pose) return;
      navigation.setEnabled(false);
      const finish = () => {
        camera.position.copy(pose.position);
        camera.quaternion.copy(pose.quaternion);
        camera.fov = navigation.preferredFov();
        camera.updateProjectionMatrix();
        navigation.syncFromCamera();
        navigation.setEnabled(true);
        setSmartViewLabel(pose.label);
        modeTransition = null;
        element.dataset.transition = "idle";
      };
      modeTransition = {
        startedAt: performance.now(),
        durationMs: 560,
        fromPosition: camera.position.clone(),
        fromQuaternion: camera.quaternion.clone(),
        fromFov: camera.fov,
        toPosition: pose.position.clone(),
        toQuaternion: pose.quaternion.clone(),
        toFov: navigation.preferredFov(),
        finish,
      };
      element.dataset.transition = "active";
      if (reducedMotion.matches) finish();
      status.ready(`${pose.label} ready.`);
    };
    roomTurn.current = (direction) => {
      if (!controls || mode !== "arrange" || orbitAnimation) return;
      const offset = camera.position.clone().sub(controls.target);
      const from = Math.atan2(offset.x, offset.z);
      const animation = {
        start: performance.now(),
        from,
        to: from + (direction * Math.PI) / 4,
        radius: Math.max(
          currentDraft.templateId === "pavilion" ? 8 : 0,
          Math.hypot(offset.x, offset.z),
        ),
        y: camera.position.y,
        rotateInPlace: currentDraft.templateId === "pavilion",
      };
      if (reducedMotion.matches) {
        const angle = animation.to;
        if (animation.rotateInPlace)
          controls.target.set(
            camera.position.x + Math.sin(angle) * animation.radius,
            VISITOR_EYE_HEIGHT,
            camera.position.z + Math.cos(angle) * animation.radius,
          );
        else
          camera.position.set(
            controls.target.x + Math.sin(angle) * animation.radius,
            animation.y,
            controls.target.z + Math.cos(angle) * animation.radius,
          );
        camera.lookAt(controls.target);
        controls.update();
      } else {
        orbitAnimation = animation;
        controls.enabled = false;
      }
    };
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let focusedArtwork: THREE.Object3D | null = null;
    let focusedArtworkId: string | null = null;
    let draggedDecor: THREE.Group | null = null;
    const decorGrabOffset = new THREE.Vector3();
    let draggedArtwork: ArtworkObject | null = null;
    let draggedArtworkPlacement: {
      id: string;
      wall: WallId;
      x: number;
      y: number;
    } | null = null;
    let dragPointerId = -1;
    let pointerStartX = 0;
    let pointerStartY = 0;
    let pointerTravel = 0;
    let suppressSceneClick = false;
    let editorPinching = false;
    let editorPinchDistance = 0;
    let editorZoomDistance: number | null = null;
    let lastTouchActivationAt = -Infinity;
    const editorTouches = new Map<number, { x: number; y: number }>();
    const isArranging = () => !initial.visitor && mode === "arrange";
    const setPointer = (event: PointerEvent) => {
      const box = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        -((event.clientY - box.top) / box.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
    };
    const closestVisibleWall = () => {
      const hit = raycaster.intersectObjects(
        [...wallSurfaces, architecture],
        true,
      ).find(({ object }) => {
        if (object.userData.aura_role === "collider") return false;
        for (let parent: THREE.Object3D | null = object; parent; parent = parent.parent)
          if (!parent.visible) return false;
        return true;
      });
      return hit?.object.userData.wallId ? hit : undefined;
    };
    const placementFromWallHit = (
      wallHit: THREE.Intersection<THREE.Object3D>,
      artwork: GalleryDraft["artworks"][number],
    ) => {
      const wallId = wallHit.object.userData.wallId as WallId;
      const height = 1.5 * artwork.scale;
      const width = height * artwork.aspect;
      const availableWidth = isShortGalleryWall(wallId)
        ? wallId.startsWith("divider") ? dividerWidth : w / 4
        : wallId === "north" || wallId === "south"
          ? w
          : d;
      const horizontal =
        wallId === "west" || wallId === "east"
          ? wallHit.point.z
          : wallHit.point.x;
      const maxX = Math.max(0.15, availableWidth / 2 - width / 2 - 0.12);
      const wallHeight = isShortGalleryWall(wallId) ? h - 0.75 : h;
      return {
        wall: wallId,
        x: THREE.MathUtils.clamp(horizontal, -maxX, maxX),
        y: THREE.MathUtils.clamp(
          wallHit.point.y,
          height / 2 + 0.14,
          wallHeight - height / 2 - 0.12,
        ),
      };
    };
    const pinchDistance = () => {
      const points = [...editorTouches.values()];
      return points.length < 2
        ? 0
        : Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    };
    // A transform shown while a pointer is held is only a preview. Restore
    // the validated draft even on release, before asking React to commit.
    const restoreEditorDrag = () => {
      if (draggedDecor) {
        const id = draggedDecor.userData.decorId;
        const persisted = currentDraft.decor.find((item) => item.id === id);
        if (persisted) syncDecorObject(draggedDecor, persisted, currentSelectedDecorId === id);
      }
      if (draggedArtwork && draggedArtworkPlacement) {
        const persisted = artworkById.get(draggedArtworkPlacement.id);
        if (persisted) syncArtworkObject(
          draggedArtwork, persisted, currentSelectedId === persisted.id,
          w, d, premiumQuality.artworkAnisotropy,
        );
      }
      const pointerId = dragPointerId;
      dragPointerId = -1;
      draggedDecor = null;
      draggedArtwork = null;
      draggedArtworkPlacement = null;
      renderer.domElement.classList.remove("is-dragging-object", "is-dragging-artwork");
      if (pointerId !== -1 && renderer.domElement.hasPointerCapture(pointerId))
        renderer.domElement.releasePointerCapture(pointerId);
      renderer.shadowMap.needsUpdate = true;
    };
    const cancelEditorGesture = () => {
      if (dragPointerId === -1 && !editorTouches.size && !editorPinching) return;
      const wasEditing = dragPointerId !== -1 || editorPinching;
      restoreEditorDrag();
      editorTouches.clear();
      editorPinching = false;
      editorPinchDistance = 0;
      editorZoomDistance = null;
      if (wasEditing && isArranging()) controls.enabled = true;
      suppressSceneClick = true;
    };
    const lostEditorCapture = (event: PointerEvent) => {
      if (event.pointerId === dragPointerId) cancelEditorGesture();
    };
    const visibleEditorTarget = ({ object }: THREE.Intersection<THREE.Object3D>) => {
      for (let parent: THREE.Object3D | null = object; parent; parent = parent.parent)
        if (!parent.visible) return false;
      return true;
    };
    const editorPointerDown = (event: PointerEvent) => {
      if (!isArranging() || event.button !== 0) return;
      if (event.pointerType === "touch") {
        editorTouches.set(event.pointerId, {
          x: event.clientX,
          y: event.clientY,
        });
        if (editorTouches.size >= 2) {
          editorPinching = true;
          editorPinchDistance = pinchDistance();
          editorZoomDistance = camera.position.distanceTo(controls.target);
          restoreEditorDrag();
          controls.enabled = false;
          suppressSceneClick = true;
          return;
        }
      }
      if (dragPointerId !== -1) return;
      suppressSceneClick = false;
      pointerStartX = event.clientX;
      pointerStartY = event.clientY;
      pointerTravel = 0;
      setPointer(event);
      const hit = raycaster.intersectObjects(
        [...artworkObjects, ...decorById.values()],
        true,
      ).find(visibleEditorTarget);
      const artworkId = hit?.object.userData.artworkId as string | undefined;
      const decorId = hit?.object.userData.decorId as string | undefined;
      if (artworkId) {
        if (artworkById.get(artworkId)?.locked) return;
        draggedArtwork =
          artworkObjects.find(
            (item) => item.userData.artworkId === artworkId,
          ) ?? null;
        const artwork = artworkById.get(artworkId);
        if (draggedArtwork && artwork)
          draggedArtworkPlacement = {
            id: artworkId,
            wall: artwork.wall,
            x: artwork.x,
            y: artwork.y,
          };
      } else if (decorId) {
        draggedDecor = decorById.get(decorId) ?? null;
        const floorHit = raycaster.intersectObject(floorMesh, false)[0];
        decorGrabOffset.set(0, 0, 0);
        if (draggedDecor && floorHit)
          decorGrabOffset.copy(draggedDecor.position).sub(floorHit.point);
      }
      if (!draggedArtwork && !draggedDecor) return;
      dragPointerId = event.pointerId;
      controls.enabled = false;
      renderer.domElement.classList.add(
        draggedArtwork ? "is-dragging-artwork" : "is-dragging-object",
      );
      if (event.isTrusted)
        renderer.domElement.setPointerCapture(event.pointerId);
    };
    const editorPointerMove = (event: PointerEvent) => {
      if (!isArranging()) return;
      if (event.pointerType === "touch" && editorTouches.has(event.pointerId)) {
        editorTouches.set(event.pointerId, {
          x: event.clientX,
          y: event.clientY,
        });
        if (editorPinching && editorTouches.size >= 2) {
          const distance = pinchDistance();
          if (editorPinchDistance > 0 && distance > 0)
            editorZoomDistance = THREE.MathUtils.clamp(
              (editorZoomDistance ??
                camera.position.distanceTo(controls.target)) *
                (editorPinchDistance / distance),
              controls.minDistance,
              controls.maxDistance,
            );
          editorPinchDistance = distance;
          suppressSceneClick = true;
          event.preventDefault();
          return;
        }
      }
      pointerTravel = Math.max(
        pointerTravel,
        Math.hypot(
          event.clientX - pointerStartX,
          event.clientY - pointerStartY,
        ),
      );
      if (event.pointerId !== dragPointerId) return;
      setPointer(event);
      if (draggedDecor) {
        const floorHit = raycaster.intersectObject(floorMesh, false)[0];
        if (!floorHit) return;
        draggedDecor.position.x = THREE.MathUtils.clamp(
          floorHit.point.x + decorGrabOffset.x,
          roomBounds.minX,
          roomBounds.maxX,
        );
        draggedDecor.position.z = THREE.MathUtils.clamp(
          floorHit.point.z + decorGrabOffset.z,
          roomBounds.minZ,
          roomBounds.maxZ,
        );
        renderer.shadowMap.needsUpdate = true;
        suppressSceneClick = true;
        return;
      }
      if (draggedArtwork && draggedArtworkPlacement) {
        const wallHit = closestVisibleWall();
        const artwork = artworkById.get(draggedArtworkPlacement.id);
        if (!wallHit || !artwork) return;
        const placement = placementFromWallHit(wallHit, artwork);
        const config = WALLS[placement.wall];
        const [px, py, pz] = config.position(placement.x, placement.y, w, d);
        draggedArtwork.position.set(px, py, pz);
        draggedArtwork.rotation.set(...config.rotation);
        draggedArtwork.userData.wall = placement.wall;
        draggedArtworkPlacement = { id: artwork.id, ...placement };
        renderer.shadowMap.needsUpdate = true;
        suppressSceneClick = true;
      }
    };
    const editorPointerUp = (event: PointerEvent) => {
      if (isArranging() && event.pointerType === "touch") {
        editorTouches.delete(event.pointerId);
        if (editorPinching) {
          if (!editorTouches.size) {
            editorPinching = false;
            editorPinchDistance = 0;
            controls.enabled = true;
          }
          suppressSceneClick = true;
          return;
        }
      }
      if (!isArranging() || event.pointerId !== dragPointerId) {
        if (isArranging() && pointerTravel > 5) suppressSceneClick = true;
        return;
      }
      const decor = draggedDecor && {
        id: draggedDecor.userData.decorId as string,
        x: draggedDecor.position.x,
        z: draggedDecor.position.z,
      };
      const placement = draggedArtworkPlacement;
      restoreEditorDrag();
      controls.enabled = true;
      if (decor) {
        latest.current.onSelectDecor?.(decor.id);
        if (pointerTravel > 2) latest.current.onMoveDecor?.(decor.id, decor.x, decor.z);
      }
      if (placement) {
        latest.current.onSelect?.(placement.id);
        if (pointerTravel > 2)
          latest.current.onMoveArtwork?.(placement.id, placement.wall, placement.x, placement.y);
      }
      suppressSceneClick = pointerTravel > 2;
    };
    const handlePointer = (event: PointerEvent) => {
      const touchActivation = event.type === "pointerup" && event.pointerType === "touch";
      if (event.type === "click" && performance.now() - lastTouchActivationAt < 700) return;
      if (touchActivation) {
        lastTouchActivationAt = performance.now();
        if (!navigation.consumeClick()) return;
      }
      setPointer(event);
      const artHit = raycaster.intersectObjects(artworkObjects, true).find(visibleEditorTarget);
      const artworkId = artHit?.object.userData.artworkId as string | undefined;
      if (isArranging()) {
        if (suppressSceneClick) {
          suppressSceneClick = false;
          return;
        }
        const objectHit =
          artHit ??
          raycaster.intersectObjects([...decorById.values()], true).find(visibleEditorTarget);
        const decorId = objectHit?.object.userData.decorId as
          | string
          | undefined;
        if (artworkId) latest.current.onSelect?.(artworkId);
        else if (decorId) latest.current.onSelectDecor?.(decorId);
        else if (currentSelectedDecorId) {
          const floorHit = raycaster.intersectObject(floorMesh, false)[0];
          if (floorHit)
            latest.current.onMoveDecor?.(
              currentSelectedDecorId,
              THREE.MathUtils.clamp(
                floorHit.point.x,
                roomBounds.minX,
                roomBounds.maxX,
              ),
              THREE.MathUtils.clamp(
                floorHit.point.z,
                roomBounds.minZ,
                roomBounds.maxZ,
              ),
            );
        } else if (currentSelectedId) {
          const wallHit = closestVisibleWall();
          const artwork = artworkById.get(currentSelectedId);
          if (wallHit && artwork) {
            const placement = placementFromWallHit(wallHit, artwork);
            latest.current.onMoveArtwork?.(
              currentSelectedId,
              placement.wall,
              placement.x,
              placement.y,
            );
          }
        }
        return;
      }
      const exitSign = scene.getObjectByName("lieuva-home-exit-sign");
      if (
        mode === "walk" &&
        exitSign &&
        raycaster.intersectObject(exitSign, false).length > 0 &&
        latest.current.onExitSpace
      ) {
        latest.current.onExitSpace();
        return;
      }
      if (artworkId && artHit) {
        const artwork = artworkById.get(artworkId);
        if (!artwork) return;
        focusedArtwork =
          artworkObjects.find(
            (item) => item.userData.artworkId === artworkId,
          ) ?? artHit.object;
        focusedArtworkId = artworkId;
        latest.current.onArtworkFocus?.({
          id: artwork.id,
          title: artwork.title,
          artist: currentDraft.artist,
          description: artwork.description,
          year: artwork.year,
          image: artwork.src,
          medium: artwork.medium,
          dimensions: artwork.dimensions,
        });
        return;
      }
      if (mode !== "walk" || (!touchActivation && !navigation.consumeClick())) return;
      const floorHit = raycaster.intersectObject(floorMesh, false)[0];
      if (floorHit) {
        focusedArtwork = null;
        focusedArtworkId = null;
        latest.current.onArtworkFocus?.(null);
        if (navigation.moveTo(floorHit.point)) {
          walkMarker.position.set(floorHit.point.x, 0.018, floorHit.point.z);
          walkMarker.visible = true;
        }
      }
    };
    renderer.domElement.addEventListener("pointerdown", editorPointerDown);
    renderer.domElement.addEventListener("pointermove", editorPointerMove);
    renderer.domElement.addEventListener("pointerup", editorPointerUp);
    renderer.domElement.addEventListener("pointercancel", cancelEditorGesture);
    renderer.domElement.addEventListener("lostpointercapture", lostEditorCapture);
    window.addEventListener("blur", cancelEditorGesture);
    renderer.domElement.addEventListener("pointerup", handlePointer);
    renderer.domElement.addEventListener("click", handlePointer);
    const syncDraft = (
      next: GalleryDraft,
      nextSelectedId?: string,
      nextSelectedDecorId?: string,
    ) => {
      const scanChanged = next.scan && next.scan !== currentDraft.scan &&
        JSON.stringify(next.scan) !== JSON.stringify(currentDraft.scan);
      if (scanChanged && next.scan) {
        for (const child of [...scanDetails.children]) disposeAndRemove(scanDetails, child);
        scanned = mountScannedRoom(next.scan, scanDetails, quality.tier === 'low');
      }
      const decorChanged = scanChanged || decorKey(next) !== decorKey(currentDraft);
      const surfacesChanged = next.floor !== currentDraft.floor || next.wall !== currentDraft.wall ||
        next.ceiling !== currentDraft.ceiling;
      const previousArt = currentDraft.artworks;
      const rigChanged = next.lighting !== currentDraft.lighting || next.artworks.length !== previousArt.length ||
        next.artworks.some((item, i) => item.id !== previousArt[i].id || item.hidden !== previousArt[i].hidden);
      const moved = rigChanged || next.artworks.some(({ wall, x, y }, i) =>
        wall !== previousArt[i].wall || x !== previousArt[i].x || y !== previousArt[i].y);
      const shadowChanged = moved || decorChanged || next.ceiling !== currentDraft.ceiling ||
        next.artworks.some(({ aspect, scale, frame, mat }, i) => aspect !== previousArt[i].aspect ||
          scale !== previousArt[i].scale || frame !== previousArt[i].frame || mat !== previousArt[i].mat);
      if (next.wall !== currentDraft.wall)
        updateRoomSurface(scene, next, finishes, "wall");
      if (next.floor !== currentDraft.floor)
        updateRoomSurface(scene, next, finishes, "floor");
      if ((next.ceiling ?? "gallery") !== (currentDraft.ceiling ?? "gallery"))
        updateRoomSurface(scene, next, finishes, "ceiling");
      const nextArtworkIds = new Set(next.artworks.map((item) => item.id));
      artworkObjects.slice().forEach((object) => {
        if (nextArtworkIds.has(object.userData.artworkId)) return;
        disposeAndRemove(scene, object);
        artworkObjects.splice(artworkObjects.indexOf(object), 1);
        artworkById.delete(object.userData.artworkId);
      });
      next.artworks.forEach((artwork) => {
        let object = artworkObjects.find(
          (item) => item.userData.artworkId === artwork.id,
        );
        if (!object) {
          object = createArtworkObject(
            artwork,
            isArranging() && nextSelectedId === artwork.id,
            w,
            d,
            premiumQuality.artworkAnisotropy,
          );
          scene.add(object);
          artworkObjects.push(object);
        } else
          syncArtworkObject(
            object,
            artwork,
            isArranging() && nextSelectedId === artwork.id,
            w,
            d,
            premiumQuality.artworkAnisotropy,
          );
        artworkById.set(artwork.id, artwork);
      });
      const nextDecorIds = new Set(next.decor.map((item) => item.id));
      [...decorById].forEach(([id, object]) => {
        if (!nextDecorIds.has(id)) {
          disposeAndRemove(scene, object);
          decorById.delete(id);
        }
      });
      next.decor.forEach((item) => {
        let object = decorById.get(item.id);
        const previousItem = currentDraft.decor.find(
          (candidate) => candidate.id === item.id,
        );
        if (
          !object ||
          previousItem?.type !== item.type ||
          previousItem?.potColor !== item.potColor
        ) {
          if (object) disposeAndRemove(scene, object);
          object = createDecor(
            item,
            isArranging() && nextSelectedDecorId === item.id,
          );
          scene.add(object);
          decorById.set(item.id, object);
        } else
          syncDecorObject(
            object,
            item,
            isArranging() && nextSelectedDecorId === item.id,
          );
      });
      if (rigChanged) {
        disposeAndRemove(scene, lighting.rig);
        lighting = mountLights(next);
        applyCutawayMode();
      } else if (moved || next.ceiling !== currentDraft.ceiling)
        updateLightingLayout(lighting, next, w, d, h);
      currentDraft = next;
      if (scanChanged || surfacesChanged) scanned?.cutaway(isCutawayActive(), next.ceiling);
      sceneRevision += 1;
      element.dataset.renderIdle = "false";
      if (initial.presentation) element.dataset.presentationIdle = "false";
      arrivalRevision += 1;
      preparationAbort.abort();
      preparationAbort = new AbortController();
      // Arrival already waits for every texture. Only observe later requests
      // when the edit could actually introduce a new image.
      if (arrivalReady && (sceneTexturesPending || surfacesChanged || decorChanged || rigChanged ||
        next.artworks.some((art, i) => art.src !== previousArt[i].src))) {
        // Late images must redraw stationary story and Arrange views as well.
        const request = arrivalRevision;
        sceneTexturesPending = true;
        void waitForSceneTextures(scene, preparationAbort.signal)
          .catch(() => { /* Existing texture fallbacks/readiness own failures. */ })
          .finally(() => {
            if (!disposed && request === arrivalRevision) {
              sceneTexturesPending = false;
              sceneRevision += 1;
            }
          });
      }
      premiumEnvironment?.apply(isCutawayActive(), currentDraft);
      currentSelectedId = nextSelectedId;
      currentSelectedDecorId = nextSelectedDecorId;
      if (decorChanged) {
        rebuildCollision();
        if (next.scan) openWalkPosition(walkState.position, roomBounds, collision);
      }
      if (surfacesChanged || decorChanged || rigChanged) scheduleRoomReflection();
      if (shadowChanged) renderer.shadowMap.needsUpdate = true;
      element.dataset.ceiling = next.ceiling ?? "gallery";
      element.dataset.lightingPreset = next.lighting;
      element.dataset.artLights = String(lighting.count);
      element.dataset.lightScope = "room";
      element.dataset.wall = next.wall;
      element.dataset.floor = next.floor;
      element.dataset.sceneMode = mode;
      element.dataset.editorMode = initial.visitor
        ? "visitor"
        : mode === "walk"
          ? "walk-preview"
          : "arrange";
      element.dataset.editing =
        !initial.visitor && mode === "arrange" ? "enabled" : "disabled";
      element.dataset.dollhouse = mode === "overview" ? "active" : "inactive";
      element.dataset.cutaway = isCutawayActive() ? "active" : "inactive";
      storyArchitecture?.bind();
      element.dataset.roomDimensions = `${w} × ${d} × ${h}`;
      element.dataset.visitorEyeHeight = String(VISITOR_EYE_HEIGHT);
      if (next.scan) {
        element.dataset.scanFurniture = String(next.scan.version === 2 ? next.scan.furnishings.length : 0);
        element.dataset.scanOpenings = String(next.scan.openings.length);
      }
      element.dataset.architecture =
        next.scan ? "scanned-room" : next.templateId === "pavilion"
          ? "central-axis-four-side-galleries"
          : next.templateId;
      element.dataset.artworkLayout = next.artworks
        .map((artwork) =>
          [
            artwork.wall,
            artwork.x.toFixed(3),
            artwork.y.toFixed(3),
            artwork.scale.toFixed(3),
            artwork.aspect.toFixed(3),
            artwork.frame ?? "black",
            artwork.locked ? "locked" : "free",
            artwork.hidden ? "hidden" : "visible",
          ].join(":"),
        )
        .join("|");
      element.dataset.decorLayout = next.decor
        .map((item) =>
          [
            item.type,
            item.x.toFixed(3),
            item.z.toFixed(3),
            item.rotation.toFixed(3),
            item.scale.toFixed(3),
          ].join(":"),
        )
        .join("|");
    };
    storyArchitecture?.bind();
    syncDraft(currentDraft, currentSelectedId, currentSelectedDecorId);
    rebuildCollision();
    if (!currentDraft.scan && premiumEnvironmentRequested(window.location.search)) {
      premiumEnvironment = attachPremiumEnvironment({
        requestKey: arrivalAttempt ? String(arrivalAttempt) : undefined,
        templateId: currentDraft.templateId, mobile: quality.tier === "low" ||
          window.matchMedia("(pointer: coarse)").matches || Math.min(window.innerWidth, window.innerHeight) < 700,
        element, floor: floorMesh, exteriorWalls, architecture, roof,
        ceiling: ceilingPlane, ceilingDetails,
        prepareMaterial: (material, geometry) =>
          prepareRoomMaterial(material, geometry, finishes, premiumQuality.surfaceAnisotropy),
        // The procedural shell and the GLB replacement share the active swatches.
        disposeTree: (root) => disposeObjectTree(root, sceneTextures(scene)),
        onProgress: (progress) => reportArrival("Loading architecture and materials…", progress * .7),
        onSettled: () => { environmentSettled = true; },
        onReady: () => {
          if (disposed) return;
          disposeAndRemove(scene, lighting.rig);
          lighting = mountLights(currentDraft);
          storyArchitecture?.bind();
          rebuildCollision(); applyCutawayMode();
          scheduleRoomReflection();
          renderer.shadowMap.needsUpdate = true;
        },
      });
    }
    if (!premiumEnvironment) { element.dataset.environment = "procedural"; environmentSettled = true; }
    const capture: GallerySceneCapture = async (options = {}) => {
      await Promise.all([premiumEnvironment?.ready, lightTables]);
      await waitForSceneTextures(scene);
      if (disposed) throw new Error("The 3D Space is no longer available.");
      const sourceWidth = Math.max(1, renderer.domElement.width);
      const sourceHeight = Math.max(1, renderer.domElement.height);
      const maxWidth = THREE.MathUtils.clamp(
        Math.round(options.maxWidth ?? 1280),
        64,
        4096,
      );
      const maxHeight = THREE.MathUtils.clamp(
        Math.round(options.maxHeight ?? 960),
        64,
        4096,
      );
      const scale = Math.min(
        1,
        maxWidth / sourceWidth,
        maxHeight / sourceHeight,
      );
      const width = Math.max(1, Math.round(sourceWidth * scale));
      const height = Math.max(1, Math.round(sourceHeight * scale));
      const output = document.createElement("canvas");
      output.width = width;
      output.height = height;
      const context = output.getContext("2d");
      if (!context)
        throw new Error(
          "The Space preview image could not be prepared in this browser.",
        );
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      context.drawImage(renderer.domElement, 0, 0, width, height);
      const requestedType = options.mimeType ?? "image/webp";
      const qualityValue = THREE.MathUtils.clamp(
        options.quality ?? 0.82,
        0.35,
        1,
      );
      let dataUrl = output.toDataURL(requestedType, qualityValue);
      if (
        requestedType === "image/webp" &&
        !dataUrl.startsWith("data:image/webp")
      )
        dataUrl = output.toDataURL("image/jpeg", qualityValue);
      const mimeType = dataUrl.slice(5, dataUrl.indexOf(";"));
      element.dataset.lastCapture = `${width}x${height}`;
      return { dataUrl, width, height, mimeType, mode };
    };
    element.dataset.captureReady = "false";
    const galleryTourPoses = () => {
      const entranceTarget = new THREE.Vector3(0, VISITOR_EYE_HEIGHT, -1);
      const entrance = camera.position.clone().setY(VISITOR_EYE_HEIGHT);
      const center = currentDraft.scan ? enter() : new THREE.Vector3(0, VISITOR_EYE_HEIGHT, currentDraft.templateId === "pavilion" ? 9 : 3);
      const poses: GalleryTourPose[] = [
        {
          position: entrance,
          quaternion: camera.quaternion.clone(),
          label: "Your starting view",
          isStop: true,
        },
        {
          position: center,
          quaternion: cameraQuaternionFor(center, new THREE.Vector3(0, VISITOR_EYE_HEIGHT, -d * 0.34)),
          label: "Room overview",
          isStop: true,
        },
      ];
      currentDraft.artworks
        .filter((artwork) => !artwork.hidden)
        .slice(0, 12)
        .forEach((artwork) => {
          const target = new THREE.Vector3(
            ...WALLS[artwork.wall].position(artwork.x, artwork.y, w, d),
          );
          const distance = THREE.MathUtils.clamp(2.5 + artwork.scale * 0.45, 2.7, 4.8);
          const position = target.clone().addScaledVector(inwardNormals[artwork.wall], distance);
          position.set(
            THREE.MathUtils.clamp(position.x, roomBounds.minX, roomBounds.maxX),
            VISITOR_EYE_HEIGHT,
            THREE.MathUtils.clamp(position.z, roomBounds.minZ, roomBounds.maxZ),
          );
          const previous = poses.at(-1)?.position ?? entrance;
          collision.resolve(position, previous);
          poses.push({
            position,
            quaternion: cameraQuaternionFor(position, target),
            label: artwork.title || "Untitled artwork",
            artworkId: artwork.id,
            isStop: true,
          });
        });
      if (poses.length === 2)
        poses.push({
          position: entrance.clone(),
          quaternion: cameraQuaternionFor(entrance, entranceTarget),
          label: "Visitor view",
          isStop: true,
        });
      const routed: GalleryTourPose[] = [poses[0]];
      for (const destination of poses.slice(1)) {
        const from = routed.at(-1)?.position ?? poses[0].position;
        const path = collision.findPath(from, destination.position);
        if (!path) continue;
        if (path.length) {
          path.slice(0, -1).forEach((point, index) => {
            if (point.distanceToSquared(from) < 0.04) return;
            const next = path[index + 1] ?? destination.position;
            routed.push({
              position: point.clone().setY(VISITOR_EYE_HEIGHT),
              quaternion: cameraQuaternionFor(point, next.clone().setY(VISITOR_EYE_HEIGHT)),
              label: destination.label,
              isStop: false,
            });
          });
        }
        routed.push(destination);
      }
      return routed;
    };
    const publishGalleryTourState = (
      status: VisitorTourState["status"],
      progress: number,
      pose: GalleryTourPose,
      index: number,
      poses: GalleryTourPose[],
    ) => {
      if (disposed) return;
      const stops = poses.filter((item) => item.isStop !== false);
      const currentStop = poses
        .slice(0, index + 1)
        .filter((item) => item.isStop !== false).length;
      setTourState({
        status,
        progress,
        currentLabel: pose.label,
        currentStop: Math.max(1, Math.min(stops.length, currentStop)),
        stopCount: stops.length,
      });
      element.dataset.guidedTour = status;
      element.dataset.tourStop = pose.label;
    };
    const stopGuidedTour = (
      result: "skipped" | "completed" | "mode-change" | "reset" = "skipped",
    ) => {
      if (!activeGuidedTour) return;
      activeGuidedTour = null;
      element.dataset.guidedTour = "idle";
      element.dataset.lastTourResult = result;
      setTourState(IDLE_VISITOR_TOUR);
      if (mode === "walk") {
        walkState.position.copy(camera.position);
        walkState.quaternion.copy(camera.quaternion);
        walkState.fov = navigation.preferredFov();
        navigation.syncFromCamera();
        navigation.setEnabled(true);
      }
    };
    const pauseOrResumeGuidedTour = () => {
      if (!activeGuidedTour) return;
      const now = performance.now();
      if (activeGuidedTour.pausedAt !== undefined) {
        activeGuidedTour.startedAt += now - activeGuidedTour.pausedAt;
        activeGuidedTour.pausedAt = undefined;
        navigation.setEnabled(false);
        const pose = activeGuidedTour.poses[Math.max(0, activeGuidedTour.segment + 1)];
        publishGalleryTourState(
          "playing",
          THREE.MathUtils.clamp((now - activeGuidedTour.startedAt) / activeGuidedTour.duration, 0, 1),
          pose,
          Math.max(0, activeGuidedTour.segment + 1),
          activeGuidedTour.poses,
        );
      } else {
        activeGuidedTour.pausedAt = now;
        navigation.syncFromCamera();
        navigation.setEnabled(true);
        const pose = activeGuidedTour.poses[Math.max(0, activeGuidedTour.segment + 1)];
        publishGalleryTourState(
          "paused",
          THREE.MathUtils.clamp((now - activeGuidedTour.startedAt) / activeGuidedTour.duration, 0, 1),
          pose,
          Math.max(0, activeGuidedTour.segment + 1),
          activeGuidedTour.poses,
        );
      }
    };
    const stepGuidedTour = (direction: -1 | 1) => {
      if (!activeGuidedTour) return;
      const tour = activeGuidedTour;
      const stopIndexes = tour.poses.flatMap((pose, poseIndex) =>
        pose.isStop === false ? [] : [poseIndex],
      );
      const current = stopIndexes.findIndex((poseIndex) => poseIndex >= tour.segment + 1);
      const stopIndex = THREE.MathUtils.clamp(
        (current < 0 ? stopIndexes.length - 1 : current) + direction,
        0,
        stopIndexes.length - 1,
      );
      const index = stopIndexes[stopIndex];
      const pose = tour.poses[index];
      const progress = index ? tour.timing.segments[index - 1].end / tour.duration : 0;
      tour.segment = Math.max(-1, index - 1);
      tour.startedAt = performance.now() - progress * tour.duration;
      tour.pausedAt = performance.now();
      navigation.setEnabled(false);
      const finish = () => {
        camera.position.copy(pose.position);
        camera.quaternion.copy(pose.quaternion);
        camera.fov = navigation.preferredFov();
        camera.updateProjectionMatrix();
        modeTransition = null;
        navigation.syncFromCamera();
        navigation.setEnabled(true);
      };
      finish();
      if (!reducedMotion.matches) renderer.domElement.animate([{ opacity: .2 }, { opacity: 1 }], { duration: 260 });
      publishGalleryTourState("paused", progress, pose, index, tour.poses);
    };
    const startGuidedTour = () => {
      if (disposed || !arrivalReady || mode !== "walk" || activeGuidedTour) return;
      intro?.dispose();
      intro = null;
      latest.current.onArtworkFocus?.(null);
      walkMarker.visible = false;
      const poses = galleryTourPoses();
      if (poses.length < 2) return;
      const featured = poses.find((pose) => pose.artworkId) ?? poses[1];
      if (reducedMotion.matches) {
        camera.position.copy(featured.position);
        camera.quaternion.copy(featured.quaternion);
        camera.fov = navigation.preferredFov();
        camera.updateProjectionMatrix();
        navigation.syncFromCamera();
        navigation.setEnabled(true);
        element.dataset.lastTourResult = "reduced-instant";
        setSmartViewLabel(featured.label);
        setTourState(IDLE_VISITOR_TOUR);
        return;
      }
      camera.position.copy(poses[0].position);
      camera.quaternion.copy(poses[0].quaternion);
      camera.fov = navigation.preferredFov();
      camera.updateProjectionMatrix();
      navigation.setEnabled(false);
      const timing = cameraTourTiming(poses);
      element.dataset.tourDuration = String(Math.round(timing.duration));
      activeGuidedTour = {
        timing,
        poses,
        startedAt: performance.now(),
        duration: timing.duration,
        segment: -1,
        lastUiUpdate: 0,
      };
      publishGalleryTourState("playing", 0, poses[0], 0, poses);
    };
    const smartView = () => {
      if (mode !== "walk" || activeGuidedTour) return;
      const poses = galleryTourPoses().filter((pose) => pose.artworkId);
      if (!poses.length) return;
      smartGalleryViewIndex = (smartGalleryViewIndex + 1) % poses.length;
      const pose = poses[smartGalleryViewIndex];
      camera.position.copy(pose.position);
      camera.quaternion.copy(pose.quaternion);
      camera.fov = navigation.preferredFov();
      camera.updateProjectionMatrix();
      navigation.syncFromCamera();
      navigation.setEnabled(true);
      setSmartViewLabel(pose.label);
      element.dataset.smartViewLabel = pose.label;
    };
    onWalkIntent = () => {
      if (activeGuidedTour && activeGuidedTour.pausedAt === undefined)
        pauseOrResumeGuidedTour();
    };
    onWalkEscape = () => {
      if (activeGuidedTour) stopGuidedTour("skipped");
      else if (initial.visitor) latest.current.onViewModeChange?.("overview");
      else setEditorMode("arrange");
    };
    runtime.current = {
      sync: syncDraft,
      setViewMode: (next) => {
        if (initial.visitor) setMode(next);
      },
      setEditorMode: (next) => {
        if (!initial.visitor) setMode(next);
      },
      setEditorCutaway: setEditorCutawayMode,
      zoomArrange: (direction) => {
        if (mode !== "arrange" || modeTransition) return;
        orbitAnimation = null; wallCameraAnimation = null; editorZoomDistance = null;
        const distance = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target) * 1.35 ** direction, controls.minDistance, controls.maxDistance);
        camera.position.sub(controls.target).setLength(distance).add(controls.target);
        controls.enabled = true; controls.update();
      },
      resetView: resetSceneView,
      focusWall: focusWallView,
      focusArtwork: focusArtworkView,
      focusPavilionZone: focusPavilionZoneView,
      startGuidedTour,
      skipGuidedTour: () => stopGuidedTour("skipped"),
      pauseOrResumeGuidedTour,
      stepGuidedTour,
      smartView,
      setTouchMovement: navigation.setTouchMovement,
      capture,
    };
    const overviewCenter = new THREE.Vector3(0, h * 0.34, 0);
    const overviewDirection = new THREE.Vector3();
    const wallNormals: Record<string, THREE.Vector3> = {
      north: new THREE.Vector3(0, 0, -1),
      south: new THREE.Vector3(0, 0, 1),
      west: new THREE.Vector3(-1, 0, 0),
      east: new THREE.Vector3(1, 0, 0),
    };
    let lastCutawayAt = performance.now();
    const updateCutaway = (now: number) => {
      const amount = 1 - Math.exp(-Math.max(0, now - lastCutawayAt) / 100);
      lastCutawayAt = now;
      if (!isCutawayActive()) return false;
      let changed = false;
      overviewDirection
        .subVectors(camera.position, overviewCenter)
        .setY(0)
        .normalize();
      const insideRoom = Math.abs(camera.position.x) < w / 2 - 0.2 &&
        Math.abs(camera.position.z) < d / 2 - 0.2 && camera.position.y < h - 0.25;
      exteriorWalls.forEach((mesh) => {
        const material = mesh.material as THREE.MeshPhysicalMaterial;
        const facing =
          wallNormals[String(mesh.userData.wallId)]?.dot(overviewDirection) ??
          -1;
        const targetOpacity =
          initial.presentation ? (insideRoom || facing <= .42 ? 1 : 0) : insideRoom ? 1 : facing > 0.42
            ? 0.045
            : facing > -0.16
              ? 0.28
              : mode === "overview"
                ? 0.9
                : 0.78;
        scanned?.face(mesh.userData.wallId, insideRoom || facing <= .42);
        const nextOpacity = Math.abs(material.opacity - targetOpacity) < .001
          ? targetOpacity : THREE.MathUtils.lerp(material.opacity, targetOpacity, amount);
        changed ||= nextOpacity !== material.opacity;
        material.opacity = nextOpacity;
      });
      return changed;
    };
    let frame = 0;
    let previousAspect = 0;
    const resize = () => {
      sceneRevision += 1;
      const width = element.clientWidth;
      const height = element.clientHeight;
      renderer.setSize(width, height, false);
      const aspect = width / Math.max(height, 1);
      if (!initial.visitor) {
        const fit = fitArrangeCamera(w, d, h, aspect);
        controls.maxDistance = arrangeZoomLimit(w, d, fit.distance);
        camera.far = Math.max(160, controls.maxDistance + largestDimension * 2);
        element.dataset.arrangeZoomLimit = String(controls.maxDistance);
        element.dataset.cameraFar = String(camera.far);
      }
      if (!initial.visitor && mode === "arrange" && (currentDraft.scan || width <= 900) && previousAspect && aspect !== previousAspect) {
        const direction = camera.position.clone().sub(controls.target);
        const before = fitArrangeCamera(w, d, h, previousAspect, direction);
        const after = fitArrangeCamera(w, d, h, aspect, direction);
        camera.position.copy(direction.multiplyScalar(after.distance / before.distance).add(controls.target));
        arrangeState.position.copy(camera.position);
        arrangeState.quaternion.copy(camera.quaternion);
      }
      previousAspect = aspect;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    const setShadowBudget = (tier: "low" | "balanced") => {
      const low = tier === "low";
      trackTelemetry("three_runtime_health", { runtime: "studio_viewer",
        outcome: low ? "quality_downgrade" : "quality_recovery", quality: tier });
      // Keep directional contact shadows and the measured spot budget when
      // adding artwork or changing lighting presets after an adaptive step.
      shadowBudget = low ? 1 : 2;
      lighting.installations.forEach(({ spot }, index) => {
        spot.castShadow = index < shadowBudget;
      });
      renderer.shadowMap.needsUpdate = true;
      element.dataset.quality = tier;
    };
    const adaptiveDpr = createAdaptiveDpr(renderer, quality, () => setShadowBudget("low"), () => setShadowBudget("balanced"));
    const cameraDirection = new THREE.Vector3();
    const artworkDirection = new THREE.Vector3();
    const artworkPosition = new THREE.Vector3();
    const exitPortalPosition = new THREE.Vector3();
    const exitPortalDirection = new THREE.Vector3();
    let exitPromptVisible = false;
    const insertionDirection = new THREE.Vector3();
    const insertionPoint = new THREE.Vector3();
    const insertionHorizontal = new THREE.Vector3();
    const editorCameraOffset = new THREE.Vector3();
    let placementFrame = 0;
    let lastDiagnosticsAt = Number.NEGATIVE_INFINITY;
    let lastPerformanceDiagnosticsAt = Number.NEGATIVE_INFINITY;
    let lastPresentationShadow = "";
    let lastPresentationReflection = "";
    let lastRenderedProgress = Number.NaN;
    let lastRenderedRevision = -1;
    let renderedFrames = 0;
    const renderedPosition = new THREE.Vector3();
    const renderedQuaternion = new THREE.Quaternion();
    const renderedProjection = new THREE.Matrix4();
    let renderRunning = false;
    const renderActivity: ReturnType<typeof observeRenderActivity> = {
      active: () => true,
      dispose: () => undefined,
    };
    const wakeRender = () => {
      if (renderRunning || !renderActivity.active()) return;
      renderRunning = true;
      frame = requestAnimationFrame(animate);
    };
    let contextLostAt: number | undefined;
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLostAt = performance.now();
      cancelScheduledRoomReflection();
      cancelAnimationFrame(frame);
      renderRunning = false;
      navigation.setEnabled(false);
      controls.enabled = false;
      trackTelemetry("three_runtime_health", {
        runtime: "studio_viewer",
        outcome: "context_lost",
      });
    };
    const handleContextRestored = () => {
      if (contextLostAt !== undefined) {
        const suspendedFor = performance.now() - contextLostAt;
        if (activeGuidedTour && activeGuidedTour.pausedAt === undefined)
          activeGuidedTour.startedAt += suspendedFor;
        if (modeTransition) modeTransition.startedAt += suspendedFor;
        if (wallCameraAnimation) wallCameraAnimation.start += suspendedFor;
        if (orbitAnimation) orbitAnimation.start += suspendedFor;
        contextLostAt = undefined;
      }
      // Both PMREMs live only on the GPU. Restore the light cards first so
      // even the low tier has a valid environment on its first restored draw.
      reflectionEnvironmentTarget?.dispose();
      reflectionEnvironmentTarget = null;
      roomBoundsForProbe.y = 0;
      baseEnvironmentTarget.dispose();
      baseEnvironmentTarget = createGalleryEnvironment(renderer, currentDraft.templateId);
      scene.environment = baseEnvironmentTarget.texture;
      scheduleRoomReflection();
      sceneRevision += 1;
      renderer.shadowMap.needsUpdate = true;
      const introRunning = Boolean(intro && !intro.isComplete());
      const guidedTourPlaying = Boolean(
        activeGuidedTour && activeGuidedTour.pausedAt === undefined,
      );
      if (mode === "walk") {
        controls.enabled = false;
        navigation.setEnabled(
          arrivalReady && !introRunning && !modeTransition && !guidedTourPlaying,
        );
      } else {
        navigation.setEnabled(false);
        controls.enabled = Boolean(
          arrivalReady && !introRunning && !modeTransition &&
          !wallCameraAnimation && !orbitAnimation && !activeGuidedTour,
        );
      }
      trackTelemetry("three_runtime_health", {
        runtime: "studio_viewer",
        outcome: "context_restored",
      });
      wakeRender();
    };
    renderer.domElement.addEventListener("webglcontextlost", handleContextLost);
    renderer.domElement.addEventListener(
      "webglcontextrestored",
      handleContextRestored,
    );
    const animate = (now = performance.now()) => {
      if (!renderActivity.active()) {
        renderRunning = false;
        return;
      }
      if (!arrivalReady && !arrivalFailed && environmentSettled && !preparingArrival) {
        if (!latest.current.contentReady) reportArrival("Preparing the collection…", 72);
        else {
          preparingArrival = true;
          const revision = arrivalRevision;
          void (async () => {
            reportArrival("Preparing the collection…", 78);
            await Promise.all([waitForSceneTextures(scene, preparationAbort.signal), lightTables]);
            if (disposed || revision !== arrivalRevision || !latest.current.contentReady) return;
            reportArrival("Lighting your Space…", 90);
            cancelScheduledRoomReflection();
            sceneTextures(scene).forEach((texture) => renderer.initTexture(texture));
            bakeRoomReflection();
            const compilation = renderer.compileAsync(scene, camera);
            // Submit the prepared scene behind the overlay. Some WebGL drivers
            // only advance parallel shader completion once a draw is submitted.
            renderer.render(scene, camera);
            await compilation;
            if (disposed || revision !== arrivalRevision || arrivalFailed) return;
            renderer.render(scene, camera);
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            if (disposed || revision !== arrivalRevision || !latest.current.contentReady) return;
            renderer.render(scene, camera);
            reportArrival("Ready to enter", 100);
            // Reveal the already rendered first pose before advancing the dolly.
            if (mode === "walk" && latest.current.playIntro && !introPlayed.current) {
              const tour = galleryIntroTour(currentDraft);
              camera.position.copy(tour.positions[0]); camera.lookAt(tour.looks[0]);
              renderer.render(scene, camera);
            }
            arrival.classList.add("is-ready");
            await new Promise<void>((resolve) => window.setTimeout(resolve, reducedMotion.matches ? 0 : 240));
            if (disposed) return;
            if (revision !== arrivalRevision || !latest.current.contentReady) {
              arrival.classList.remove("is-ready"); arrivalProgress.value = 70; return;
            }
            adaptiveDpr.resetSampling();
            arrivalReady = true;
            window.clearTimeout(arrivalDeadline);
            element.dataset.arrival = "ready";
            latest.current.onArrivalChange?.("ready");
            element.dataset.captureReady = "true";
            element.dataset.sceneReadyMs = String(Math.round(performance.now() - sceneStartedAt));
            if (!sceneSetupReported) {
              sceneSetupReported = true;
              trackTelemetry("three_milestone", {
                runtime: initial.visitor ? "published_viewer" : "studio",
                stage: "interactive",
                metric: "scene_setup",
                duration_ms: performance.now() - sceneStartedAt,
                template: currentDraft.templateId,
                quality: quality.tier,
                viewport: window.matchMedia("(max-width: 767px)").matches ? "mobile" : "desktop",
              });
            }
            status.ready();
            arrival.remove();
            navigation.setEnabled(mode === "walk");
            beginIntro();
          })().catch(() => {
            if (!disposed && revision === arrivalRevision) failArrival();
          }).finally(() => { preparingArrival = false; });
        }
      }
      intro?.update();
      if (activeGuidedTour && activeGuidedTour.pausedAt === undefined) {
        const tour = activeGuidedTour;
        const raw = THREE.MathUtils.clamp((now - tour.startedAt) / tour.duration, 0, 1);
        const { index: segment, amount: local } = cameraTourFrame(tour.timing, now - tour.startedAt);
        const from = tour.poses[segment];
        const to = tour.poses[segment + 1];
        camera.position.lerpVectors(from.position, to.position, local);
        camera.quaternion.slerpQuaternions(from.quaternion, to.quaternion, local);
        camera.fov = navigation.preferredFov();
        camera.updateProjectionMatrix();
        if (tour.segment !== segment || now - tour.lastUiUpdate > 120) {
          tour.segment = segment;
          tour.lastUiUpdate = now;
          publishGalleryTourState("playing", raw, to, segment + 1, tour.poses);
        }
        if (raw >= 1) stopGuidedTour("completed");
      } else if (mode === "walk" && !modeTransition) navigation.update();
      const cutawayChanging = updateCutaway(now);
      if (modeTransition) {
        const raw = Math.min(1, (now - modeTransition.startedAt) / (modeTransition.durationMs ?? 320));
        const eased = raw * raw * (3 - 2 * raw);
        camera.position.lerpVectors(
          modeTransition.fromPosition,
          modeTransition.toPosition,
          eased,
        );
        camera.quaternion.slerpQuaternions(
          modeTransition.fromQuaternion,
          modeTransition.toQuaternion,
          eased,
        );
        camera.fov = THREE.MathUtils.lerp(
          modeTransition.fromFov,
          modeTransition.toFov,
          eased,
        );
        camera.updateProjectionMatrix();
        if (raw >= 1) modeTransition.finish();
      }
      if (wallCameraAnimation) {
        const raw = Math.min(1, (now - wallCameraAnimation.start) / 680);
        const eased = raw * raw * (3 - 2 * raw);
        camera.position.lerpVectors(
          wallCameraAnimation.fromPosition,
          wallCameraAnimation.toPosition,
          eased,
        );
        controls.target.lerpVectors(
          wallCameraAnimation.fromTarget,
          wallCameraAnimation.toTarget,
          eased,
        );
        camera.lookAt(controls.target);
        if (raw >= 1) {
          wallCameraAnimation = null;
          controls.enabled = true;
        }
      }
      if (orbitAnimation) {
        const raw = Math.min(1, (now - orbitAnimation.start) / 520);
        const eased = raw * raw * (3 - 2 * raw);
        const angle = THREE.MathUtils.lerp(
          orbitAnimation.from,
          orbitAnimation.to,
          eased,
        );
        if (orbitAnimation.rotateInPlace)
          controls.target.set(
            camera.position.x + Math.sin(angle) * orbitAnimation.radius,
            VISITOR_EYE_HEIGHT,
            camera.position.z + Math.cos(angle) * orbitAnimation.radius,
          );
        else
          camera.position.set(
            controls.target.x + Math.sin(angle) * orbitAnimation.radius,
            orbitAnimation.y,
            controls.target.z + Math.cos(angle) * orbitAnimation.radius,
          );
        camera.lookAt(controls.target);
        if (raw >= 1) {
          orbitAnimation = null;
          controls.enabled = true;
        }
      }
      if (editorZoomDistance !== null) {
        editorCameraOffset.copy(camera.position).sub(controls.target);
        const distance = editorCameraOffset.length();
        const nextDistance = THREE.MathUtils.lerp(
          distance,
          editorZoomDistance,
          0.2,
        );
        if (distance > 0.0001)
          camera.position
            .copy(controls.target)
            .add(editorCameraOffset.multiplyScalar(nextDistance / distance));
        if (Math.abs(nextDistance - editorZoomDistance) < 0.004)
          editorZoomDistance = null;
      }
      if (!modeTransition && mode !== "walk") controls.update();
      if (!initial.visitor && mode === "arrange" && !modeTransition) {
        if (
          !cameraState.current ||
          cameraState.current.templateId !== currentDraft.templateId
        )
          cameraState.current = {
            templateId: currentDraft.templateId,
            position: camera.position.clone(),
            target: controls.target.clone(),
          };
        else {
          cameraState.current.position.copy(camera.position);
          cameraState.current.target.copy(controls.target);
        }
        if (
          latest.current.onViewPlacementChange &&
          placementFrame++ % 18 === 0
        ) {
          camera.getWorldDirection(insertionDirection);
          insertionHorizontal.copy(insertionDirection).setY(0);
          if (insertionHorizontal.lengthSq() < 0.001)
            insertionHorizontal.set(0, 0, -1);
          insertionHorizontal.normalize();
          const floorDistance =
            insertionDirection.y < -0.08
              ? THREE.MathUtils.clamp(
                  -camera.position.y / insertionDirection.y,
                  1.8,
                  7,
                )
              : 3.2;
          insertionPoint
            .copy(camera.position)
            .addScaledVector(insertionHorizontal, floorDistance);
          latest.current.onViewPlacementChange(
            THREE.MathUtils.clamp(
              insertionPoint.x,
              roomBounds.minX,
              roomBounds.maxX,
            ),
            THREE.MathUtils.clamp(
              insertionPoint.z,
              roomBounds.minZ,
              roomBounds.maxZ,
            ),
          );
        }
        artworkObjects.forEach((object) => {
          if (object.userData.wall === "south")
            object.visible = !artworkById.get(object.userData.artworkId)?.hidden && camera.position.z < d / 2 - 0.12;
        });
      }
      if (walkMarker.visible) {
        walkMarker.rotation.z += 0.008;
        const material = walkMarker.material as THREE.MeshBasicMaterial;
        material.opacity = 0.5 + Math.sin(now * 0.006) * 0.25;
        if (!navigation.hasDestination()) walkMarker.visible = false;
      }
      if (focusedArtwork && focusedArtworkId && mode === "walk") {
        camera.getWorldDirection(cameraDirection);
        focusedArtwork.getWorldPosition(artworkPosition);
        artworkDirection.subVectors(artworkPosition, camera.position);
        const distance = artworkDirection.length();
        const facing = cameraDirection.dot(artworkDirection.normalize());
        if (facing < 0.48 || distance > 8) {
          focusedArtwork = null;
          focusedArtworkId = null;
          latest.current.onArtworkFocus?.(null);
        }
      }
      // These attributes are observability hooks, not rendering inputs. Updating
      // them at 60 fps created strings, DOM mutations and avoidable GC pauses.
      if (now - lastDiagnosticsAt >= 120) {
        lastDiagnosticsAt = now;
        const exitSign = scene.getObjectByName("lieuva-home-exit-sign");
        let nextExitPromptVisible = false;
        if (initial.visitor && mode === "walk" && exitSign) {
          camera.getWorldDirection(cameraDirection);
          exitSign.getWorldPosition(exitPortalPosition);
          exitPortalDirection.subVectors(exitPortalPosition, camera.position);
          const exitDistance = exitPortalDirection.length();
          nextExitPromptVisible = exitDistance <= 14
            && cameraDirection.dot(exitPortalDirection.normalize()) >= 0.82;
        }
        if (nextExitPromptVisible !== exitPromptVisible) {
          exitPromptVisible = nextExitPromptVisible;
          setExitPortalFocused(nextExitPromptVisible);
          element.dataset.exitPortalFocus = nextExitPromptVisible ? "true" : "false";
        }
        element.dataset.cameraPosition = camera.position
          .toArray()
          .map((value) => value.toFixed(3))
          .join(",");
        element.dataset.cameraYaw = camera.rotation.y.toFixed(3);
        element.dataset.cameraFov = camera.fov.toFixed(1);
        if (mode === "arrange" || mode === "overview")
          element.dataset.cameraTarget = controls.target
            .toArray()
            .map((value) => value.toFixed(3))
            .join(",");
        else delete element.dataset.cameraTarget;
        element.dataset.intro =
          !arrivalReady ? "waiting" : intro && !intro.isComplete() ? "active" : "complete";
      }
      if (now - lastPerformanceDiagnosticsAt >= 1000) {
        lastPerformanceDiagnosticsAt = now;
        element.dataset.drawCalls = String(renderer.info.render.calls);
        element.dataset.triangles = String(renderer.info.render.triangles);
        element.dataset.textureCount = String(renderer.info.memory.textures);
      }
      const presentation = latest.current.presentation?.current;
      if (presentation) {
        // A six-face probe is expensive on software GPUs. Retain the prepared
        // reflection while moving; bake the unchanged-quality replacement once
        // the shot rests. This also keeps manual material previews up to date.
        if (presentation.progress !== reflectionProgress && (reflectionTimer || reflectionIdle || reflectionFrame))
          scheduleRoomReflection();
        const nextCutaway = presentation.cutaway ? "active" : "inactive";
        if (element.dataset.cutaway !== nextCutaway) applyCutawayMode();
        const revealed = storyReveals(presentation.progress);
        storyArchitecture?.update(revealed.floor, revealed.walls, revealed.light);
        lighting.installations.forEach(installation => {
          if (!installation.artworkId) return;
          const index = currentDraft.artworks.findIndex(art => art.id === installation.artworkId);
          const spot = installation.spot;
          spot.userData.storyIntensity ??= spot.intensity;
          spot.intensity = spot.userData.storyIntensity * (revealed.art[index] ?? 1);
        });
        artworkObjects.forEach((object, index) => {
          const value = revealed.art[index] ?? 1;
          object.visible = value > .001;
          object.scale.setScalar(.96 + .04 * value);
          object.position.y = (artworkById.get(object.userData.artworkId)?.y ?? 1.75) - (1 - value) * .12;
        });
        for (const item of currentDraft.decor) {
          const object = decorById.get(item.id);
          if (object) { object.visible = revealed.decor > .001; object.scale.setScalar(item.scale * revealed.decor); }
        }
        const shadowState = [revealed.floor, revealed.walls, ...revealed.art, revealed.decor].map(v => v.toFixed(2)).join(':');
        if (shadowState !== lastPresentationShadow) {
          renderer.shadowMap.needsUpdate = true;
          lastPresentationShadow = shadowState;
        }
        const reflectionState = [revealed.floor, revealed.walls, ...revealed.art, revealed.decor].map(v => v === 1).join(':');
        if (reflectionState !== lastPresentationReflection) {
          scheduleRoomReflection();
          lastPresentationReflection = reflectionState;
        }
        renderer.domElement.style.touchAction = presentation.interactive ? "none" : "pan-y pinch-zoom";
        if (!presentation.interactive) {
          navigation.setEnabled(false);
          camera.position.set(...presentation.position);
          camera.lookAt(new THREE.Vector3(...presentation.target));
          if (presentation.fov && camera.fov !== presentation.fov) { camera.fov = presentation.fov; camera.updateProjectionMatrix(); }
        } else if (element.dataset.presentation !== "interactive") {
          navigation.syncFromCamera();
          navigation.setEnabled(arrivalReady);
        }
        element.dataset.presentation = presentation.interactive ? "interactive" : "story";
      }
      if (arrivalReady) {
        // Stationary story/Arrange views retain their full-quality frame. Keep
        // checking inputs, but do not saturate the GPU with identical draws.
        // OrbitControls can oscillate by floating-point roundoff after a resize.
        // A micrometre / microradian threshold stops identical GPU draws while
        // still accumulating movement relative to the last actually drawn pose.
        const cameraChanged = camera.position.distanceToSquared(renderedPosition) > 1e-12 ||
          1 - Math.abs(camera.quaternion.dot(renderedQuaternion)) > 1e-12 || !camera.projectionMatrix.equals(renderedProjection);
        const continuous = presentation ? presentation.interactive : initial.visitor || mode === "walk";
        const needsFrame = continuous || cameraChanged || cutawayChanging ||
          (presentation && presentation.progress !== lastRenderedProgress) ||
          sceneRevision !== lastRenderedRevision || renderer.shadowMap.needsUpdate;
        if (needsFrame) {
          adaptiveDpr.update(now);
          renderer.render(scene, camera);
          lastRenderedProgress = presentation?.interactive ? Number.NaN : presentation?.progress ?? Number.NaN;
          lastRenderedRevision = sceneRevision;
          renderedPosition.copy(camera.position);
          renderedQuaternion.copy(camera.quaternion);
          renderedProjection.copy(camera.projectionMatrix);
          element.dataset.renderFrames = String(++renderedFrames);
          if (presentation) {
            element.dataset.presentationFrames = String(renderedFrames);
            element.dataset.presentationProgress = String(presentation.progress);
          }
        } else adaptiveDpr.resetSampling(now);
        element.dataset.renderIdle = String(!needsFrame &&
          !sceneTexturesPending && !reflectionTimer && !reflectionIdle && !reflectionFrame);
        if (presentation) element.dataset.presentationIdle = element.dataset.renderIdle;
      }
      frame = requestAnimationFrame(animate);
    };
    let inactiveAt: number | undefined;
    const observedRenderActivity = observeRenderActivity(element, (active) => {
      if (!active) {
        inactiveAt = performance.now();
        cancelAnimationFrame(frame);
        renderRunning = false;
      } else {
        sceneRevision += 1;
        if (inactiveAt !== undefined && activeGuidedTour && activeGuidedTour.pausedAt === undefined)
          activeGuidedTour.startedAt += performance.now() - inactiveAt;
        if (inactiveAt !== undefined) adaptiveDpr.resetSampling();
        inactiveAt = undefined;
        wakeRender();
      }
    });
    renderActivity.active = observedRenderActivity.active;
    renderActivity.dispose = observedRenderActivity.dispose;
    wakeRender();
    return () => {
      disposed = true;
      window.clearTimeout(arrivalDeadline);
      preparationAbort.abort();
      premiumEnvironment?.dispose();
      runtime.current = null;
      cancelAnimationFrame(frame);
      renderActivity.dispose();
      roomTurn.current = null;
      observer.disconnect();
      reducedMotion.removeEventListener("change", updateMotionPreference);
      renderer.domElement.removeEventListener("pointerdown", focusCanvas);
      renderer.domElement.removeEventListener("pointerdown", editorPointerDown);
      renderer.domElement.removeEventListener("pointermove", editorPointerMove);
      renderer.domElement.removeEventListener("pointerup", editorPointerUp);
      renderer.domElement.removeEventListener("pointercancel", cancelEditorGesture);
      renderer.domElement.removeEventListener("lostpointercapture", lostEditorCapture);
      window.removeEventListener("blur", cancelEditorGesture);
      renderer.domElement.removeEventListener("pointerup", handlePointer);
      renderer.domElement.removeEventListener("click", handlePointer);
      renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", handleContextRestored);
      intro?.dispose();
      navigation.dispose();
      controls.dispose();
      status.remove();
      arrival.remove();
      cancelScheduledRoomReflection();
      reflectionEnvironmentTarget?.dispose();
      baseEnvironmentTarget.dispose();
      disposeObjectTree(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      setExitPortalFocused(false);
    };
  }, [runtimeKey, arrivalAttempt]);
  useEffect(() => {
    runtime.current?.sync(draft, selectedId, selectedDecorId);
  }, [draft, selectedId, selectedDecorId]);
  useEffect(() => {
    if (visitor) runtime.current?.setViewMode(viewMode);
  }, [viewMode, visitor]);
  useEffect(() => {
    if (!visitor) runtime.current?.setEditorMode(editorMode);
  }, [editorMode, visitor]);
  useEffect(() => {
    if (!visitor) onEditorModeChange?.(editorMode);
  }, [editorMode, onEditorModeChange, visitor]);
  useEffect(() => {
    if (!visitor) runtime.current?.setEditorCutaway(editorCutaway);
  }, [editorCutaway, visitor]);
  useEffect(() => {
    if (!visitor && focusWall) runtime.current?.focusWall(focusWall.wall);
  }, [focusWall, visitor]);
  useEffect(() => {
    if (visitor && focusArtwork) runtime.current?.focusArtwork(focusArtwork.id);
  }, [focusArtwork, visitor]);
  useEffect(() => {
    onCaptureReady?.(runtime.current?.capture ?? null);
    return () => {
      onCaptureReady?.(null);
    };
  }, [onCaptureReady, runtimeKey]);
  const arranging = !visitor && editorMode === "arrange";
  const visibleWorks = artworkCount ?? draft.artworks.filter((item) => !item.hidden).length;
  const emptyScan = draft.scan && !visibleWorks;
  const sceneClass = visitor
    ? `gallery-scene--${viewMode}`
    : editorMode === "walk"
      ? "gallery-scene--edit gallery-scene--walk gallery-scene--editor-walk"
      : "gallery-scene--edit gallery-scene--editor-arrange";
  return (
    <div
      className={`gallery-scene ${sceneClass} ${arranging && selectedDecorId ? "gallery-scene--placing" : ""} ${arranging && selectedId ? "gallery-scene--placing-art" : ""}`}
      data-editor-view={
        visitor ? undefined : editorMode === "walk" ? "walk-preview" : "arrange"
      }
      ref={host}
    >
      {!presentation && (visitor || editorMode === "walk") && (
        <VisitorControls
          mode={visitor ? viewMode : editorMode}
          modeOptions={
            visitor
              ? [
                  { value: "walk", label: "Walk", icon: "⌖" },
                  { value: "overview", label: "Overview", icon: "◫" },
                ]
              : [
                  { value: "arrange", label: "Arrange", icon: "◇" },
                  { value: "walk", label: "Walk preview", icon: "⌖" },
                ]
          }
          onModeChange={(next) => {
            if (visitor) onViewModeChange?.(next as GalleryViewMode);
            else setEditorMode(next as GalleryEditorMode);
          }}
          tour={tourState}
          tourAvailable={(visitor ? viewMode : editorMode) === "walk"}
          tourDescription={emptyScan ? "Room overview" : undefined}
          onStartOrSkipTour={() =>
            tourState.status === "idle"
              ? runtime.current?.startGuidedTour()
              : runtime.current?.skipGuidedTour()
          }
          onPauseOrResumeTour={() => runtime.current?.pauseOrResumeGuidedTour()}
          onStepTour={(direction) => runtime.current?.stepGuidedTour(direction)}
          onSmartView={emptyScan ? undefined : () => runtime.current?.smartView()}
          smartViewLabel={smartViewLabel}
          onResetView={() => runtime.current?.resetView()}
          artworkCount={visibleWorks}
          artworkDirectoryExpanded={artworkDirectoryExpanded}
          artworkDirectoryUnavailable={artworkDirectoryUnavailable}
          artworkButtonRef={artworkButtonRef}
          onOpenArtworkDirectory={emptyScan ? undefined : onOpenArtworkDirectory}
          compactLabel={visitor ? "Space controls" : "Walk Preview controls"}
          firstEntryHint={visitor}
          onTouchMove={(direction) => runtime.current?.setTouchMovement(direction)}
        />
      )}
      {visitor && exitPortalFocused && (
        <button
          type="button"
          className="exit-portal-prompt"
          onClick={() => onExitSpace?.()}
          aria-label="Return to the LIEUVA homepage"
        >
          <small>Exit sign</small>
          <strong>Back to homepage</strong>
          <span>Tap the sign or this prompt&nbsp; →</span>
        </button>
      )}
      {!visitor && arranging && (
        <>
          <div
            className="builder-scene-controls"
            data-editor-view-switch="true"
          >
            <div
              className="builder-scene-switch builder-scene-switch--primary"
              role="group"
              aria-label="Editor view"
            >
              <button
                type="button"
                data-scene-mode-option="arrange"
                className={editorMode === "arrange" ? "active" : ""}
                aria-pressed={editorMode === "arrange"}
                onClick={() => setEditorMode("arrange")}
              >
                Arrange
              </button>
              <button
                type="button"
                data-scene-mode-option="walk-preview"
                className=""
                aria-pressed={false}
                onClick={() => setEditorMode("walk")}
              >
                Walk preview
              </button>
            </div>
            <div
              className="builder-scene-switch builder-scene-switch--secondary"
              role="group"
              aria-label="Arrange roof view"
            >
              <button
                type="button"
                data-roof-option="open"
                className={editorCutaway ? "active" : ""}
                aria-pressed={editorCutaway}
                onClick={() => setEditorCutaway(true)}
              >
                Open roof
              </button>
              <button
                type="button"
                data-roof-option="ceiling"
                className={!editorCutaway ? "active" : ""}
                aria-pressed={!editorCutaway}
                onClick={() => setEditorCutaway(false)}
              >
                Preview ceiling
              </button>
            </div>
            <button
              type="button"
              className="builder-reset-view"
              data-builder-reset-view
              onClick={() => runtime.current?.resetView()}
            >
              Reset view
            </button>
          </div>
          <>
            <button
              className="room-turn room-turn--left"
              type="button"
              onClick={() => roomTurn.current?.(-1)}
              aria-label="Rotate room 45 degrees left"
            >
              ←
            </button>
            <button
              className="room-turn room-turn--right"
              type="button"
              onClick={() => roomTurn.current?.(1)}
              aria-label="Rotate room 45 degrees right"
            >
              →
            </button>
            <div className="arrange-zoom" role="group" aria-label="Arrange zoom">
              <button type="button" onClick={() => runtime.current?.zoomArrange(1)} aria-label="Zoom out">−</button>
              <button type="button" onClick={() => runtime.current?.zoomArrange(-1)} aria-label="Zoom in">+</button>
            </div>
          </>
        </>
      )}
      {draft.templateId === "pavilion" &&
        (arranging || (visitor && viewMode === "overview")) && (
          <nav
            className="pavilion-zone-nav"
            aria-label="Grand Forum camera zones"
          >
            <div className="pavilion-zone-nav__heading">
              <span>Grand Forum map</span>
              <small>Jump to zone</small>
            </div>
            <div
              className="pavilion-zone-map"
              role="group"
              aria-label="Choose a Forum camera zone"
            >
              {PAVILION_ZONES.map((zone) => (
                <button
                  key={zone.id}
                  type="button"
                  data-zone={zone.id}
                  className={activePavilionZone === zone.id ? "active" : ""}
                  aria-pressed={activePavilionZone === zone.id}
                  aria-label={`Jump camera to ${zone.label}`}
                  title={zone.label}
                  onClick={() => {
                    setActivePavilionZone(zone.id);
                    runtime.current?.focusPavilionZone(zone.id);
                  }}
                >
                  <span>{zone.shortLabel}</span>
                </button>
              ))}
            </div>
            <p>Five camera zones · one Project</p>
          </nav>
        )}
      <div className="scene-hint">
        <span className="movement-hint__desktop">
          {visitor
            ? viewMode === "walk"
              ? `${VISITOR_KEYBOARD_HINT} · Drag to look`
              : "Dollhouse overview · Walls fade as you orbit · Scroll or pinch to zoom"
            : editorMode === "walk"
              ? `Walk preview · ${VISITOR_KEYBOARD_HINT} · Click floor to move`
              : selectedDecorId
                ? "Drag object · Click floor to place · Camera stays here"
                : selectedId
                  ? "Choose wall → click to place → drag to refine"
                  : draft.templateId === "pavilion"
                    ? "Forum arrange · Use map to jump · Right-drag to pan · Scroll to zoom"
                    : editorCutaway
                      ? "Open-roof arrange view · Drag to orbit · Scroll or pinch to zoom"
                      : "Ceiling preview · Drag to orbit · Scroll or pinch to zoom"}
        </span>
        <span className="movement-hint__mobile">
          {visitor || editorMode === "walk"
            ? "Drag to look · Tap floor to walk · Pinch to zoom"
            : selectedDecorId
              ? "Drag object · Tap floor to place"
              : selectedId
                ? "Choose wall · Tap to place · Drag to refine"
                : draft.templateId === "pavilion"
                  ? "Use map to jump · Drag to orbit · Pinch to zoom"
                  : "Drag to orbit · Pinch to zoom"}
        </span>
      </div>
    </div>
  );
}

export const GalleryScene = memo(
  GallerySceneRenderer,
  (previous, next) =>
    sceneDraftKey(previous.draft, previous.visitor ?? false) ===
      sceneDraftKey(next.draft, next.visitor ?? false) &&
    previous.draft.artworks.every((art, i) => art.src === next.draft.artworks[i]?.src) &&
    previous.selectedId === next.selectedId &&
    previous.selectedDecorId === next.selectedDecorId &&
    previous.focusWall?.token === next.focusWall?.token &&
    previous.focusWall?.wall === next.focusWall?.wall &&
    previous.focusArtwork?.token === next.focusArtwork?.token &&
    previous.focusArtwork?.id === next.focusArtwork?.id &&
    previous.onSelect === next.onSelect &&
    previous.onSelectDecor === next.onSelectDecor &&
    previous.onMoveDecor === next.onMoveDecor &&
    previous.onMoveArtwork === next.onMoveArtwork &&
    previous.onViewPlacementChange === next.onViewPlacementChange &&
    previous.visitor === next.visitor &&
    previous.viewMode === next.viewMode &&
    previous.playIntro === next.playIntro &&
    previous.contentReady === next.contentReady &&
    previous.onRetryContent === next.onRetryContent &&
    previous.presentation === next.presentation &&
    previous.onArrivalChange === next.onArrivalChange &&
    previous.onIntroComplete === next.onIntroComplete &&
    previous.onArtworkFocus === next.onArtworkFocus &&
    previous.onCaptureReady === next.onCaptureReady &&
    previous.onViewModeChange === next.onViewModeChange &&
    previous.onEditorModeChange === next.onEditorModeChange &&
    previous.artworkCount === next.artworkCount &&
    previous.artworkDirectoryExpanded === next.artworkDirectoryExpanded &&
    previous.artworkDirectoryUnavailable === next.artworkDirectoryUnavailable &&
    previous.artworkButtonRef === next.artworkButtonRef &&
    previous.onOpenArtworkDirectory === next.onOpenArtworkDirectory &&
    previous.onExitSpace === next.onExitSpace
);

export interface DannyDemoSceneProps {
  viewMode?: GalleryViewMode;
  playIntro?: boolean;
  onIntroComplete?: () => void;
  onArtworkFocus?: (artwork: ArtworkFocusInfo | null) => void;
  onLoadProgress?: (progress: number) => void;
  onViewModeChange?: (mode: GalleryViewMode) => void;
  artworkCount?: number;
  artworkDirectoryExpanded?: boolean;
  artworkDirectoryUnavailable?: boolean;
  artworkButtonRef?: RefObject<HTMLButtonElement | null>;
  onOpenArtworkDirectory?: () => void;
}

type DannyViewAnchor = {
  object: THREE.Object3D;
  id: string;
  label: string;
  kind: string;
  order: number;
  targetName?: string;
};

type DannyRouteWaypoint = {
  object: THREE.Object3D;
  routeId: string;
  order: number;
};
type DannyTourPose = {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  label: string;
  isView: boolean;
};
type DannyActiveTour = {
  startedAt: number;
  duration: number;
  poses: DannyTourPose[];
  timing: TourTiming;
  segment: number;
  pausedAt?: number;
  lastUiUpdate: number;
};
type DannyDemoRuntime = {
  setMode: (mode: GalleryViewMode) => void;
  startGuidedTour: () => void;
  skipGuidedTour: () => void;
  pauseOrResumeGuidedTour: () => void;
  stepGuidedTour: (direction: -1 | 1) => void;
  smartView: () => void;
  resetView: () => void;
  setTouchMovement: (direction?: "forward" | "backward" | "left" | "right") => void;
};


export function DannyDemoScene({
  viewMode = "walk",
  playIntro = false,
  onIntroComplete,
  onArtworkFocus,
  onLoadProgress,
  onViewModeChange,
  artworkCount,
  artworkDirectoryExpanded,
  artworkDirectoryUnavailable,
  artworkButtonRef,
  onOpenArtworkDirectory,
}: DannyDemoSceneProps) {
  const host = useRef<HTMLDivElement>(null);
  const introPlayed = useRef(false);
  const modeRuntime = useRef<DannyDemoRuntime | null>(null);
  const latest = useRef({
    viewMode,
    playIntro,
    onIntroComplete,
    onArtworkFocus,
    onLoadProgress,
    onViewModeChange,
  });
  const [sceneReady, setSceneReady] = useState(false);
  const [tourState, setTourState] = useState<VisitorTourState>(IDLE_VISITOR_TOUR);
  const [smartViewLabel, setSmartViewLabel] = useState("Authored views");
  useEffect(() => {
    latest.current = {
      viewMode,
      playIntro,
      onIntroComplete,
      onArtworkFocus,
      onLoadProgress,
      onViewModeChange,
    };
  }, [
    viewMode,
    playIntro,
    onIntroComplete,
    onArtworkFocus,
    onLoadProgress,
    onViewModeChange,
  ]);
  useEffect(() => {
    if (!host.current) return;
    const element = host.current;
    const initial = latest.current;
    const sceneStartedAt = performance.now();
    let mode = initial.viewMode;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0e100e");
    const quality = getRenderQuality();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const camera = new THREE.PerspectiveCamera(
      mode === "walk" ? 62 : 46,
      1,
      0.04,
      120,
    );
    camera.position.set(0, VISITOR_EYE_HEIGHT, 4.8);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality.antialias,
        powerPreference:
          quality.tier === "low" ? "default" : "high-performance",
      });
    } catch {
      trackTelemetry("three_runtime_health", { runtime: "danny", outcome: "renderer_failed" });
      return showSceneError(element);
    }
    renderer.setPixelRatio(quality.dpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure =
      quality.tier === "low" ? 1.04 : quality.tier === "high" ? 0.96 : 1;
    renderer.shadowMap.enabled = quality.tier !== "low";
    renderer.shadowMap.type = THREE.PCFShadowMap;
    configureSceneCanvas(
      renderer.domElement,
      "Danny Hirsch virtual exhibition. Focus this view to use keyboard movement.",
    );
    renderer.domElement.dataset.sceneCanvas = "danny";
    element.dataset.visitorEyeHeight = String(VISITOR_EYE_HEIGHT);
    element.dataset.quality = quality.tier;
    element.dataset.motion = reducedMotion.matches ? "reduced" : "full";
    element.dataset.rendererPersistent = "true";
    element.dataset.guidedTour = "idle";
    element.dataset.tourAutoplay =
      quality.tier === "low" ? "disabled-low-tier" : "disabled";
    element.dataset.tourPacing = "distance-and-turn";
    element.dataset.lightingPreset = "threshold-baked-v3";
    element.dataset.toneMappingExposure =
      renderer.toneMappingExposure.toFixed(2);
    element.appendChild(renderer.domElement);

    const roomEnvironment = new RoomEnvironment();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const environment = pmremGenerator.fromScene(roomEnvironment, 0.04).texture;
    roomEnvironment.dispose();
    pmremGenerator.dispose();
    scene.environment = environment;
    scene.environmentIntensity =
      quality.tier === "low" ? 0.58 : quality.tier === "high" ? 0.74 : 0.68;
    element.dataset.environmentIntensity =
      scene.environmentIntensity.toFixed(2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.target.set(0, 2.35, 3.5);
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 8;
    controls.maxDistance = 44;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.zoomSpeed = 0.7;
    controls.zoomToCursor = true;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
    controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    controls.autoRotate = false;
    scene.add(
      new THREE.AmbientLight(
        "#fffdf8",
        quality.tier === "low" ? 0.46 : 0.38,
      ),
      new THREE.HemisphereLight(
        "#f5f2ea",
        "#242622",
        quality.tier === "low" ? 0.64 : 0.55,
      ),
    );

    let bounds: Bounds = { minX: -7, maxX: 7, minZ: -8, maxZ: 16 };
    let collision = createPlanarCollisionSystem([]);
    let onDannyWalkIntent = () => undefined;
    let onDannyWalkEscape = () => undefined;
    const navigation = createFirstPersonWalk(
      camera,
      renderer.domElement,
      () => bounds,
      (next, previous) => collision.resolve(next, previous),
      (from, to) => collision.findPath(from, to),
      () => onDannyWalkIntent(),
      () => onDannyWalkEscape(),
    );
    navigation.setEnabled(false);
    let destroyed = false;
    let loaded = false;
    let demoModel: THREE.Object3D | null = null;
    let intro: ReturnType<typeof createCinematicIntro> | null = null;
    let modelErrorCleanup: (() => void) | null = null;
    let mixer: THREE.AnimationMixer | null = null;
    let previousFrame = performance.now();
    let modeTransition: ModeTransition | null = null;
    let activeTour: DannyActiveTour | null = null;
    let smartViewIndex = -1;
    let viewAnchors: DannyViewAnchor[] = [];
    let routeWaypoints: DannyRouteWaypoint[] = [];
    let tourPoses: DannyTourPose[] = [];
    let effectiveQualityTier = quality.tier;
    // Load the showcase renderer only for Threshold, in parallel with the GLB.
    const floorModule = import("../showcase/floorReflection").catch(() => undefined);
    let reflection: Reflector | undefined;
    const sizeReflection = () => {
      if (!reflection) return;
      const size = effectiveQualityTier === "low" ? 512
        : window.matchMedia("(pointer: coarse), (max-width: 767px)").matches ? 768
        : effectiveQualityTier === "high" ? 1536 : 1024;
      reflection.getRenderTarget().setSize(size, size);
      (reflection.material as THREE.ShaderMaterial).uniforms.texel.value.set(1 / size, 1 / size);
    };
    let authoredLights: THREE.Light[] = [];
    element.dataset.dollhouse = mode === "walk" ? "inactive" : "active";

    type MaterialSnapshot = {
      transparent: boolean;
      opacity: number;
      depthWrite: boolean;
      side: THREE.Side;
    };
    const status = createSceneStatus(element, "Loading exhibition — 0%");
    const artworkHitObjects: THREE.Object3D[] = [];
    const artworkHotspots: Array<{
      object: THREE.Object3D;
      focusAnchor: THREE.Object3D;
      info: ArtworkFocusInfo;
    }> = [];
    const floorObjects: THREE.Object3D[] = [];
    const artworkTargets: THREE.Object3D[] = [];
    const colliderNodes: THREE.Object3D[] = [];
    const viewNodes: THREE.Object3D[] = [];
    const routeNodes: THREE.Object3D[] = [];
    const applyAuthoredLightBudget = () => {
      const selection = selectDannyAuthoredLights(
        authoredLights,
        effectiveQualityTier,
      );
      authoredLights.forEach((light) => {
        light.castShadow = false;
      });
      const shadowLight =
        effectiveQualityTier === "low"
          ? undefined
          : selection.active.find(
              (light) =>
                (light as THREE.SpotLight).isSpotLight ||
                (light as THREE.DirectionalLight).isDirectionalLight,
            );
      if (shadowLight) {
        shadowLight.castShadow = true;
        const shadow = (
          shadowLight as THREE.Light & { shadow?: THREE.LightShadow }
        ).shadow;
        if (shadow) {
          const size = effectiveQualityTier === "high" ? 1024 : 512;
          shadow.mapSize.set(size, size);
          shadow.bias = -0.00035;
          shadow.normalBias = 0.028;
        }
      }
      element.dataset.activeAuthoredLights = String(selection.active.length);
      element.dataset.authoredLightBudget = String(selection.budget);
      element.dataset.shadowLight = shadowLight?.name || "environment-only";
      return selection.active.length;
    };
    const ceilingObjects = new Set<THREE.Object3D>();
    const wallMaterials = new Map<THREE.Material, MaterialSnapshot>();
    const overviewOccluderMaterials = new Map<
      THREE.Material,
      MaterialSnapshot
    >();
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const lookMatrix = new THREE.Matrix4();
    const walkMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.25, 32),
      new THREE.MeshBasicMaterial({
        color: "#d9ff43",
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
      }),
    );
    walkMarker.rotation.x = -Math.PI / 2;
    walkMarker.visible = false;
    walkMarker.userData.noWalkCollision = true;
    scene.add(walkMarker);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 42),
      new THREE.MeshBasicMaterial({
        color: "#171a17",
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.045, 4);
    ground.visible = mode === "overview";
    ground.userData.noWalkCollision = true;
    scene.add(ground);
    const walkState = {
      position: new THREE.Vector3(0, VISITOR_EYE_HEIGHT, 4.8),
      quaternion: camera.quaternion.clone(),
      fov: navigation.preferredFov(),
    };
    const overviewState = {
      position: new THREE.Vector3(16.5, 14.5, 24),
      quaternion: new THREE.Quaternion(),
      fov: 46,
    };
    const overviewTarget = new THREE.Vector3(0, 2.35, 3.5);
    camera.position.copy(overviewState.position);
    camera.lookAt(overviewTarget);
    overviewState.quaternion.copy(camera.quaternion);
    camera.position.copy(walkState.position);
    camera.quaternion.copy(walkState.quaternion);

    const quaternionForLook = (
      position: THREE.Vector3,
      target: THREE.Vector3,
    ) =>
      new THREE.Quaternion().setFromRotationMatrix(
        lookMatrix.lookAt(position, target, camera.up),
      );
    const frameHall = () => {
      const w = Math.max(1, element.clientWidth);
      const h = Math.max(1, element.clientHeight);
      // Leave space for the touch controls below the artwork in portrait.
      if (mode === "walk" && w / h < 0.75) camera.setViewOffset(w, h, 0, h * 0.1, w, h);
      else {
        camera.aspect = w / h;
        camera.clearViewOffset();
      }
    };
    const applyPresentation = () => {
      const overview = mode === "overview";
      frameHall();
      ground.visible = overview;
      if (reflection) {
        reflection.visible = !overview;
        reflection.forceUpdate = true;
      }
      ceilingObjects.forEach((object) => {
        object.visible = !overview;
      });
      wallMaterials.forEach((snapshot, material) => {
        material.transparent = overview ? true : snapshot.transparent;
        material.opacity = overview ? 0.09 : snapshot.opacity;
        material.depthWrite = overview ? false : snapshot.depthWrite;
        material.side = snapshot.side;
        material.needsUpdate = true;
      });
      overviewOccluderMaterials.forEach((snapshot, material) => {
        material.transparent = overview ? true : snapshot.transparent;
        material.opacity = overview ? 0.16 : snapshot.opacity;
        material.depthWrite = overview ? false : snapshot.depthWrite;
        material.side = overview ? THREE.DoubleSide : snapshot.side;
        material.needsUpdate = true;
      });
    };
    const resumeInteraction = () => {
      if (mode === "overview") {
        navigation.setEnabled(false);
        controls.target.copy(overviewTarget);
        controls.enabled = loaded;
        controls.update();
      } else {
        controls.enabled = false;
        navigation.syncFromCamera();
        navigation.setEnabled(loaded);
        renderer.domElement.focus({ preventScroll: true });
      }
    };
    const setGuidedTourState = (
      playing: boolean,
      result = playing ? "playing" : "idle",
    ) => {
      element.dataset.guidedTour = playing ? "playing" : "idle";
      element.dataset.lastTourResult = result;
      if (!destroyed) {
        if (!playing) setTourState(IDLE_VISITOR_TOUR);
      }
    };
    const publishDannyTourState = (
      status: VisitorTourState["status"],
      progress: number,
      poseIndex: number,
    ) => {
      if (destroyed || !tourPoses.length) return;
      const pose = tourPoses[THREE.MathUtils.clamp(poseIndex, 0, tourPoses.length - 1)];
      const viewPoses = tourPoses.filter((candidate) => candidate.isView);
      const currentStop = Math.max(
        1,
        tourPoses.slice(0, poseIndex + 1).filter((candidate) => candidate.isView).length,
      );
      setTourState({
        status,
        progress,
        currentLabel: pose.label,
        currentStop: Math.min(viewPoses.length, currentStop),
        stopCount: viewPoses.length,
      });
      element.dataset.guidedTour = status;
      element.dataset.tourStop = pose.label;
    };
    const stopGuidedTour = (
      result: "skipped" | "completed" | "mode-change" | "reset" = "skipped",
    ) => {
      if (!activeTour) return;
      activeTour = null;
      if (mode === "walk") {
        walkState.position.copy(camera.position);
        walkState.quaternion.copy(camera.quaternion);
        walkState.fov = navigation.preferredFov();
      }
      setGuidedTourState(false, result);
      resumeInteraction();
    };
    const progressForDannyPose = (poseIndex: number) => {
      if (!activeTour || poseIndex <= 0) return 0;
      return activeTour.timing.segments[poseIndex - 1].end / activeTour.duration;
    };
    const pauseOrResumeGuidedTour = () => {
      if (!activeTour) return;
      const now = performance.now();
      if (activeTour.pausedAt !== undefined) {
        activeTour.startedAt += now - activeTour.pausedAt;
        activeTour.pausedAt = undefined;
        navigation.setEnabled(false);
        controls.enabled = false;
        publishDannyTourState(
          "playing",
          THREE.MathUtils.clamp((now - activeTour.startedAt) / activeTour.duration, 0, 1),
          Math.max(0, activeTour.segment + 1),
        );
      } else {
        activeTour.pausedAt = now;
        resumeInteraction();
        publishDannyTourState(
          "paused",
          THREE.MathUtils.clamp((now - activeTour.startedAt) / activeTour.duration, 0, 1),
          Math.max(0, activeTour.segment + 1),
        );
      }
    };
    const stepGuidedTour = (direction: -1 | 1) => {
      if (!activeTour) return;
      const viewIndices = activeTour.poses
        .map((pose, index) => (pose.isView ? index : -1))
        .filter((index) => index >= 0);
      if (!viewIndices.length) return;
      const currentPose = Math.max(0, activeTour.segment + 1);
      const currentView = Math.max(
        0,
        viewIndices.findIndex((index) => index >= currentPose),
      );
      const targetView = THREE.MathUtils.clamp(currentView + direction, 0, viewIndices.length - 1);
      const poseIndex = viewIndices[targetView];
      const pose = activeTour.poses[poseIndex];
      const progress = progressForDannyPose(poseIndex);
      camera.position.copy(pose.position);
      camera.quaternion.copy(pose.quaternion);
      camera.fov = navigation.preferredFov();
      camera.updateProjectionMatrix();
      activeTour.segment = Math.max(-1, poseIndex - 1);
      activeTour.startedAt = performance.now() - progress * activeTour.duration;
      activeTour.pausedAt = performance.now();
      resumeInteraction();
      publishDannyTourState("paused", progress, poseIndex);
    };
    const transitionToPose = (
      position: THREE.Vector3,
      quaternion: THREE.Quaternion,
      fov: number,
      overviewFocus?: THREE.Vector3,
    ) => {
      element.dataset.motion = reducedMotion.matches ? "reduced" : "full";
      controls.enabled = false;
      navigation.setEnabled(false);
      modeTransition = null;
      const finish = () => {
        camera.position.copy(position);
        camera.quaternion.copy(quaternion);
        camera.fov = fov;
        camera.updateProjectionMatrix();
        if (overviewFocus) overviewTarget.copy(overviewFocus);
        if (mode === "walk") {
          walkState.position.copy(camera.position);
          walkState.quaternion.copy(camera.quaternion);
          walkState.fov = navigation.preferredFov();
        } else {
          overviewState.position.copy(camera.position);
          overviewState.quaternion.copy(camera.quaternion);
          overviewState.fov = camera.fov;
        }
        modeTransition = null;
        resumeInteraction();
      };
      if (reducedMotion.matches) {
        finish();
        return;
      }
      modeTransition = {
        startedAt: performance.now(),
        fromPosition: camera.position.clone(),
        toPosition: position.clone(),
        fromQuaternion: camera.quaternion.clone(),
        toQuaternion: quaternion.clone(),
        fromFov: camera.fov,
        toFov: fov,
        finish,
      };
    };
    const anchorPosition = (anchor: DannyViewAnchor) => {
      const position = anchor.object.getWorldPosition(new THREE.Vector3());
      if (mode === "walk")
        position.y = Number(
          anchor.object.userData.eye_height || position.y || VISITOR_EYE_HEIGHT,
        );
      return position;
    };
    const anchorQuaternion = (
      anchor: DannyViewAnchor,
      position: THREE.Vector3,
    ) => {
      const target = anchor.targetName
        ? demoModel?.getObjectByName(anchor.targetName)
        : anchor.kind === "entrance"
          ? demoModel?.getObjectByName("Walk_LookTarget")
          : null;
      if (target)
        return quaternionForLook(
          position,
          target.getWorldPosition(new THREE.Vector3()),
        );
      return anchor.object.getWorldQuaternion(new THREE.Quaternion());
    };
    const focusAnchor = (anchor: DannyViewAnchor) => {
      const authoredPosition = anchorPosition(anchor);
      if (mode === "overview") {
        const focus = authoredPosition.clone();
        focus.y = Math.max(0.8, focus.y);
        const offset = camera.position.clone().sub(controls.target);
        if (offset.lengthSq() < 16) offset.set(16.5, 12.6, 20.5);
        const distance = THREE.MathUtils.clamp(offset.length(), 11, 34);
        offset.normalize().multiplyScalar(distance);
        const position = focus.clone().add(offset);
        transitionToPose(
          position,
          quaternionForLook(position, focus),
          46,
          focus,
        );
      } else {
        transitionToPose(
          authoredPosition,
          anchorQuaternion(anchor, authoredPosition),
          navigation.preferredFov(),
        );
      }
      element.dataset.smartView = anchor.id;
      element.dataset.smartViewLabel = anchor.label;
      setSmartViewLabel(anchor.label);
    };
    const smartView = () => {
      if (!loaded || !viewAnchors.length) return;
      intro?.skip();
      intro = null;
      stopGuidedTour("skipped");
      latest.current.onArtworkFocus?.(null);
      walkMarker.visible = false;
      const candidates = viewAnchors.filter(
        (anchor) => anchor.kind !== "entrance" && anchor.kind !== "overview",
      );
      if (!candidates.length) return;
      smartViewIndex = (smartViewIndex + 1) % candidates.length;
      focusAnchor(candidates[smartViewIndex]);
    };
    const resetView = () => {
      if (!loaded) return;
      intro?.skip();
      intro = null;
      stopGuidedTour("reset");
      latest.current.onArtworkFocus?.(null);
      walkMarker.visible = false;
      smartViewIndex = -1;
      setSmartViewLabel("Authored views");
      element.dataset.smartView = "reset";
      if (mode === "walk") {
        const entrance = viewAnchors.find(
          (anchor) => anchor.kind === "entrance" || anchor.id === "entrance",
        );
        if (entrance) {
          focusAnchor(entrance);
          return;
        }
        transitionToPose(walkState.position, walkState.quaternion, navigation.preferredFov());
        return;
      }
      const overviewAnchor = viewAnchors.find(
        (anchor) => anchor.kind === "overview" || anchor.id === "overview",
      );
      const focus = overviewAnchor
        ? overviewAnchor.object.getWorldPosition(new THREE.Vector3())
        : new THREE.Vector3(0, 2.35, 3.5);
      overviewTarget.copy(focus);
      const position = new THREE.Vector3(16.5, 14.5, 24);
      transitionToPose(position, quaternionForLook(position, focus), 46, focus);
    };
    const startGuidedTour = () => {
      if (!loaded || mode !== "walk" || tourPoses.length < 2 || activeTour)
        return;
      element.dataset.motion = reducedMotion.matches ? "reduced" : "full";
      intro?.skip();
      intro = null;
      latest.current.onArtworkFocus?.(null);
      walkMarker.visible = false;
      navigation.setEnabled(false);
      controls.enabled = false;
      modeTransition = null;
      if (reducedMotion.matches) {
        const featured =
          tourPoses.find((pose) => /wARTrobe/i.test(pose.label)) ??
          tourPoses[tourPoses.length - 1];
        camera.position.copy(featured.position);
        camera.quaternion.copy(featured.quaternion);
        camera.fov = navigation.preferredFov();
        camera.updateProjectionMatrix();
        walkState.position.copy(camera.position);
        walkState.quaternion.copy(camera.quaternion);
        walkState.fov = navigation.preferredFov();
        element.dataset.smartViewLabel = featured.label;
        element.dataset.lastTourResult = "reduced-instant";
        setSmartViewLabel(featured.label);
        setGuidedTourState(false, "reduced-instant");
        resumeInteraction();
        return;
      }
      camera.position.copy(tourPoses[0].position);
      camera.quaternion.copy(tourPoses[0].quaternion);
      camera.fov = navigation.preferredFov();
      camera.updateProjectionMatrix();
      const timing = cameraTourTiming(tourPoses.map((pose) => ({ ...pose, isStop: pose.isView })));
      element.dataset.tourDuration = String(Math.round(timing.duration));
      activeTour = {
        startedAt: performance.now(),
        duration: timing.duration,
        poses: tourPoses,
        timing,
        segment: -1,
        lastUiUpdate: 0,
      };
      setGuidedTourState(true);
      publishDannyTourState("playing", 0, 0);
    };
    const setMode = (nextMode: GalleryViewMode) => {
      if (nextMode === mode) return;
      intro?.skip();
      intro = null;
      stopGuidedTour("mode-change");
      latest.current.onArtworkFocus?.(null);
      walkMarker.visible = false;
      if (mode === "walk") {
        walkState.position.copy(camera.position);
        walkState.quaternion.copy(camera.quaternion);
        walkState.fov = navigation.preferredFov();
      } else {
        overviewState.position.copy(camera.position);
        overviewState.quaternion.copy(camera.quaternion);
        overviewState.fov = camera.fov;
      }
      mode = nextMode;
      applyPresentation();
      element.dataset.dollhouse = mode === "overview" ? "active" : "inactive";
      controls.enabled = false;
      navigation.setEnabled(false);
      const target = mode === "walk" ? walkState : overviewState;
      const finish = () => {
        camera.position.copy(target.position);
        camera.quaternion.copy(target.quaternion);
        camera.fov = target.fov;
        camera.updateProjectionMatrix();
        modeTransition = null;
        resumeInteraction();
      };
      if (reducedMotion.matches) {
        finish();
        return;
      }
      modeTransition = {
        startedAt: performance.now(),
        fromPosition: camera.position.clone(),
        toPosition: target.position.clone(),
        fromQuaternion: camera.quaternion.clone(),
        toQuaternion: target.quaternion.clone(),
        fromFov: camera.fov,
        toFov: target.fov,
        finish,
      };
    };
    onDannyWalkIntent = () => {
      if (activeTour && activeTour.pausedAt === undefined)
        pauseOrResumeGuidedTour();
    };
    onDannyWalkEscape = () => {
      if (activeTour) stopGuidedTour("skipped");
      else latest.current.onViewModeChange?.("overview");
    };
    modeRuntime.current = {
      setMode,
      startGuidedTour,
      skipGuidedTour: () => stopGuidedTour("skipped"),
      pauseOrResumeGuidedTour,
      stepGuidedTour,
      smartView,
      resetView,
      setTouchMovement: navigation.setTouchMovement,
    };
    if (mode === "overview") {
      camera.position.copy(overviewState.position);
      camera.quaternion.copy(overviewState.quaternion);
      camera.fov = 46;
      controls.enabled = true;
    } else controls.enabled = false;
    camera.updateProjectionMatrix();

    const screenSpaceArtworkHit = (
      event: PointerEvent,
      canvasBounds: DOMRect,
    ) => {
      const padding =
        event.pointerType === "touch" ||
        window.matchMedia("(pointer: coarse)").matches
          ? 34
          : 20;
      let best: {
        object: THREE.Object3D;
        focusAnchor: THREE.Object3D;
        info: ArtworkFocusInfo;
        score: number;
      } | null = null;
      const worldBounds = new THREE.Box3();
      const worldCenter = new THREE.Vector3();
      const projected = new THREE.Vector3();
      const corner = new THREE.Vector3();
      for (const hotspot of artworkHotspots) {
        worldBounds.setFromObject(hotspot.object, true);
        if (worldBounds.isEmpty()) continue;
        worldBounds.getCenter(worldCenter);
        projected.copy(worldCenter).project(camera);
        if (projected.z < -1 || projected.z > 1) continue;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (let x = 0; x < 2; x += 1)
          for (let y = 0; y < 2; y += 1)
            for (let z = 0; z < 2; z += 1) {
              corner
                .set(
                  x ? worldBounds.max.x : worldBounds.min.x,
                  y ? worldBounds.max.y : worldBounds.min.y,
                  z ? worldBounds.max.z : worldBounds.min.z,
                )
                .project(camera);
              const screenX =
                (corner.x + 1) * 0.5 * canvasBounds.width + canvasBounds.left;
              const screenY =
                (1 - corner.y) * 0.5 * canvasBounds.height + canvasBounds.top;
              minX = Math.min(minX, screenX);
              maxX = Math.max(maxX, screenX);
              minY = Math.min(minY, screenY);
              maxY = Math.max(maxY, screenY);
            }
        if (
          event.clientX < minX - padding ||
          event.clientX > maxX + padding ||
          event.clientY < minY - padding ||
          event.clientY > maxY + padding
        )
          continue;
        const edgeX = Math.max(minX - event.clientX, 0, event.clientX - maxX);
        const edgeY = Math.max(minY - event.clientY, 0, event.clientY - maxY);
        const score =
          (edgeX * edgeX + edgeY * edgeY) * 10 +
          camera.position.distanceToSquared(worldCenter);
        if (!best || score < best.score) best = { ...hotspot, score };
      }
      return best;
    };
    const handlePointer = (event: PointerEvent) => {
      if (activeTour || modeTransition) return;
      const box = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        -((event.clientY - box.top) / box.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const artHit = raycaster.intersectObjects(artworkHitObjects, true)[0];
      let focusNode: THREE.Object3D | null = artHit?.object ?? null;
      while (focusNode && !focusNode.userData.focusInfo)
        focusNode = focusNode.parent;
      const fallback = focusNode ? null : screenSpaceArtworkHit(event, box);
      const info =
        (focusNode?.userData.focusInfo as ArtworkFocusInfo | undefined) ??
        fallback?.info;
      if (info) {
        latest.current.onArtworkFocus?.(info);
        element.dataset.artworkHitMode = focusNode
          ? "raycast"
          : "screen-fallback";
        element.dataset.lastArtworkHit = info.id;
        return;
      }
      element.dataset.artworkHitMode = "none";
      if (mode !== "walk" || !navigation.consumeClick()) return;
      const floorHit = raycaster.intersectObjects(floorObjects, true)[0];
      if (floorHit) {
        latest.current.onArtworkFocus?.(null);
        if (navigation.moveTo(floorHit.point)) {
          walkMarker.position.copy(floorHit.point);
          walkMarker.position.y += 0.02;
          walkMarker.visible = true;
        }
      }
    };
    renderer.domElement.addEventListener("click", handlePointer);

    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const anisotropy = Math.min(
      renderer.capabilities.getMaxAnisotropy(),
      quality.tier === "low" ? 2 : 4,
    );
    const modelUrl =
      quality.tier === "low"
        ? publicAssetUrl("./assets/demo/danny-gallery-mobile-v3.glb")
        : publicAssetUrl("./assets/demo/danny-gallery-v3.glb");
    element.dataset.modelVariant = quality.tier === "low" ? "mobile" : "full";
    element.dataset.meshoptWorkers = String(ensureMeshoptWorkers());
    loader.load(
      modelUrl,
      (gltf) => {
        if (destroyed) {
          disposeObjectTree(gltf.scene);
          return;
        }
        demoModel = gltf.scene;
        scene.add(demoModel);
        demoModel.updateMatrixWorld(true);
        let hiddenCatalogueLabels = 0;
        let maxAuthoredLightIntensity = 0;
        authoredLights = [];
        const detectedArtworks: Array<{
          object: THREE.Object3D;
          info: ArtworkFocusInfo;
        }> = [];
        gltf.scene.traverse((object) => {
          const metadata = object.userData as Record<string, unknown>;
          const navigationRole = String(
            metadata.navigation_role ?? "",
          ).toLowerCase();
          const assetRole = String(metadata.asset_role ?? "").toLowerCase();
          const isCollider =
            object.name.startsWith("COLLIDER_") ||
            navigationRole === "collider" ||
            metadata.kind === "aabb";
          const isViewAnchor =
            navigationRole === "view_anchor" || metadata.kind === "view";
          const isRouteWaypoint =
            navigationRole === "clear_route_waypoint" ||
            /^route_/i.test(object.name);
          const isViewNode = isViewAnchor || isRouteWaypoint;
          if (isViewAnchor) viewNodes.push(object);
          if (isRouteWaypoint) routeNodes.push(object);
          const isCatalogueLabel = /^catalogue_label_/i.test(object.name);
          if (
            (object as THREE.Camera).isCamera ||
            isCollider ||
            isViewNode ||
            isCatalogueLabel
          )
            object.visible = false;
          if (isCatalogueLabel) hiddenCatalogueLabels += 1;
          if (isCollider && metadata.demo_hidden !== true)
            colliderNodes.push(object);
          if ((object as THREE.Light).isLight) {
            const light = object as THREE.Light;
            authoredLights.push(light);
            light.visible = false;
            normalizeDannyLight(light);
            maxAuthoredLightIntensity = Math.max(
              maxAuthoredLightIntensity,
              light.intensity,
            );
          }
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh || isCatalogueLabel) return;
          const materials = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
          let isArtwork =
            assetRole.includes("genuine_artwork") ||
            assetRole.includes("genuine_wartrobe") ||
            /^surface_detail_|^wartrobe_genuine/i.test(object.name);
          let isFloor = false;
          materials.forEach((raw) => {
            const material = raw as THREE.MeshStandardMaterial;
            const name = `${object.name} ${material.name}`.toLowerCase();
            const metadataRole = String(
              metadata.theme_role || material.userData?.theme_role || "",
            ).toLowerCase();
            const isCeiling =
              metadataRole === "ceiling" || /ceiling|roof/.test(name);
            // The alternate marble panel is vertical, behind wARTrobe.
            const isWall = object.name === "ARCH_Floor_Alt" ||
              metadataRole === "wall" || /(^|_)wall/.test(name);
            const isOverviewOccluder = /door|backing|recess|partition/.test(
              `${name} ${metadataRole}`,
            );
            isArtwork ||=
              metadataRole === "artwork" ||
              /surface_detail|artwork|wartrobe_genuine/.test(name);
            isFloor ||= !isWall && (metadataRole === "floor" || /floor|ground/.test(name));
            if (isCeiling) ceilingObjects.add(object);
            const snapshot = {
              transparent: material.transparent,
              opacity: material.opacity,
              depthWrite: material.depthWrite,
              side: material.side,
            };
            if (isWall && !wallMaterials.has(material))
              wallMaterials.set(material, snapshot);
            else if (
              isOverviewOccluder &&
              !isArtwork &&
              !overviewOccluderMaterials.has(material)
            )
              overviewOccluderMaterials.set(material, snapshot);
            // The GLB carries baked surfaces and the unmodified works as
            // unlit sRGB. Only the annex uses the live room environment.
            if (material.map) material.map.anisotropy = anisotropy;
            if (raw instanceof THREE.MeshBasicMaterial) raw.toneMapped = false;
            else material.envMapIntensity = material.userData.envMapIntensity ?? 1;
          });
          mesh.receiveShadow = true;
          mesh.castShadow =
            quality.tier !== "low" &&
            !isArtwork &&
            /frame|bench|vessel|plant|botanical|sculpture|plaque/.test(
              object.name.toLowerCase(),
            );
          if (isArtwork) {
            const info: ArtworkFocusInfo = {
              id: String(metadata.asset_id || object.uuid),
              title: String(
                metadata.title ||
                  metadata.display_label ||
                  object.name.replaceAll("_", " "),
              ),
              artist: "Danny Hirsch",
              description: metadata.description
                ? String(metadata.description)
                : undefined,
              year: metadata.year ? String(metadata.year) : undefined,
              medium: metadata.medium ? String(metadata.medium) : undefined,
              dimensions: metadata.dimensions
                ? String(metadata.dimensions)
                : undefined,
              availability: metadata.availability
                ? String(metadata.availability)
                : undefined,
            };
            object.userData.focusInfo = info;
            detectedArtworks.push({ object, info });
            artworkTargets.push(object);
          }
          if (isFloor) floorObjects.push(object);
        });
        applyAuthoredLightBudget();
        void floorModule.then((floor) => {
          if (destroyed || !floor) return;
          // One pass over both marble fields. The 1 mm offset clears the tile
          // faces while all navigation remains on the original floor meshes.
          reflection = floor.createFloorReflection(true, {
            geometry: new THREE.PlaneGeometry(13.56, 23.62),
            center: new THREE.Vector3(0, 0.036, 4.15),
            seamless: true,
            polished: true,
          });
          reflection.name = "Threshold marble reflection";
          reflection.visible = mode === "walk";
          reflection.renderOrder = -1;
          // The oblique near plane can catch the far end of a slab. Keep the
          // receiver out of its own reflection, including the grouted base.
          const draw = reflection.onBeforeRender;
          const target = reflection.getRenderTarget();
          target.scissorTest = true;
          const lastCamera = new THREE.Matrix4();
          const lastProjection = new THREE.Matrix4();
          let lastWidth = 0;
          reflection.onBeforeRender = function (...args) {
            // The main hall is static. Retain the mirror at rest, except when
            // facing the annex with its animated water or after a GPU reset.
            const view = args[2];
            if (view.matrixWorld.elements[10] > 0.75 && view.position.z < 7 &&
              lastWidth === target.width && lastCamera.equals(view.matrixWorld) &&
              lastProjection.equals(view.projectionMatrix) && !this.forceUpdate) return;
            lastWidth = target.width;
            lastCamera.copy(view.matrixWorld);
            lastProjection.copy(view.projectionMatrix);
            target.scissor.set(0, 0, target.width, floor.obsidianReflectionRows(args[2], target.height));
            const shown = floorObjects.filter(object => object.visible);
            for (const object of shown) object.visible = false;
            try {
              draw.apply(this, args);
            } finally {
              for (const object of shown) object.visible = true;
            }
          };
          (reflection.material as THREE.ShaderMaterial).toneMapped = false;
          sizeReflection();
          scene.add(reflection);
        });
        detectedArtworks.forEach(({ object, info }) => {
          const box = new THREE.Box3().setFromObject(object, true);
          if (box.isEmpty()) {
            object.userData.focusAnchor = object;
            artworkHotspots.push({ object, focusAnchor: object, info });
            artworkHitObjects.push(object);
            return;
          }
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const hitTarget = new THREE.Mesh(
            new THREE.BoxGeometry(
              Math.max(0.44, size.x + 0.46),
              Math.max(0.44, size.y + 0.46),
              Math.max(0.24, size.z + 0.32),
            ),
            new THREE.MeshBasicMaterial({
              transparent: true,
              opacity: 0,
              depthWrite: false,
              colorWrite: false,
            }),
          );
          hitTarget.position.copy(center);
          hitTarget.userData.focusInfo = info;
          hitTarget.userData.focusTarget = object;
          hitTarget.userData.focusAnchor = hitTarget;
          hitTarget.userData.hotspot = "authored-artwork";
          hitTarget.name = `artwork-hit-${info.id}`;
          scene.add(hitTarget);
          artworkHotspots.push({ object, focusAnchor: hitTarget, info });
          artworkHitObjects.push(hitTarget);
        });

        const start =
          gltf.scene.getObjectByName("Walk_Start") ??
          gltf.scene.getObjectByName("VIEW_Entrance");
        const target = gltf.scene.getObjectByName("Walk_LookTarget");
        const minimum = gltf.scene.getObjectByName("Walk_Bounds_Min");
        const maximum = gltf.scene.getObjectByName("Walk_Bounds_Max");
        const overviewAnchor = gltf.scene.getObjectByName("VIEW_Overview");
        if (minimum && maximum) {
          const a = minimum.getWorldPosition(new THREE.Vector3());
          const b = maximum.getWorldPosition(new THREE.Vector3());
          bounds = {
            minX: Math.min(a.x, b.x) + 0.35,
            maxX: Math.max(a.x, b.x) - 0.35,
            minZ: Math.min(a.z, b.z) + 0.35,
            maxZ: Math.max(a.z, b.z) - 0.35,
          };
        }
        collision = createPlanarCollisionSystem(
          planarCollidersFromAuthoredNodes(colliderNodes),
          .36,
          bounds,
        );
        if (start) {
          walkState.position.copy(start.getWorldPosition(new THREE.Vector3()));
          walkState.position.y = Number(
            start.userData.eye_height || VISITOR_EYE_HEIGHT,
          );
        }
        const lookTarget =
          target?.getWorldPosition(new THREE.Vector3()) ??
          new THREE.Vector3(0, 2.4, -2.8);
        const savedPosition = camera.position.clone();
        const savedQuaternion = camera.quaternion.clone();
        camera.position.copy(walkState.position);
        camera.lookAt(lookTarget);
        walkState.quaternion.copy(camera.quaternion);
        if (overviewAnchor)
          overviewTarget.copy(
            overviewAnchor.getWorldPosition(new THREE.Vector3()),
          );
        camera.position.copy(overviewState.position);
        camera.lookAt(overviewTarget);
        overviewState.quaternion.copy(camera.quaternion);
        camera.position.copy(savedPosition);
        camera.quaternion.copy(savedQuaternion);

        viewAnchors = viewNodes
          .map((object) => {
            const metadata = object.userData as Record<string, unknown>;
            const kind = String(metadata.view_kind || "authored");
            const surfaceOrder = Number(metadata.surface_index || 0);
            const authoredOrder = Number(metadata.order);
            const order = Number.isFinite(authoredOrder)
              ? 40 + authoredOrder
              : kind === "surface_detail"
                ? 10 + surfaceOrder
                : kind === "focal_object"
                  ? 20
                  : kind === "demo_room"
                    ? 30
                    : kind === "site_panel"
                      ? 60 +
                        Number(
                          String(metadata.view_id || "").replace(/\D/g, "") ||
                            0,
                        )
                      : kind === "entrance"
                        ? 0
                        : 90;
            return {
              object,
              id: String(
                metadata.view_id ||
                  object.name.replace(/^VIEW_/i, "").toLowerCase(),
              ),
              label: String(
                metadata.view_label || object.name.replaceAll("_", " "),
              ),
              kind,
              order,
              targetName: metadata.target_node
                ? String(metadata.target_node)
                : undefined,
            };
          })
          .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
        routeWaypoints = routeNodes
          .map((object) => ({
            object,
            routeId: String(object.userData.route_id || "route"),
            order: Number(object.userData.route_order || 0),
          }))
          .sort(
            (a, b) => a.routeId.localeCompare(b.routeId) || a.order - b.order,
          );
        const tourSequence: Array<{
          object: THREE.Object3D;
          label: string;
          isView: boolean;
          targetName?: string;
        }> = [];
        const anchorById = new Map(
          viewAnchors.map((anchor) => [anchor.id, anchor]),
        );
        const pushAnchor = (id: string) => {
          const anchor = anchorById.get(id);
          if (anchor)
            tourSequence.push({
              object: anchor.object,
              label: anchor.label,
              isView: true,
              targetName: anchor.targetName,
            });
        };
        const route = (id: string) =>
          routeWaypoints.filter((waypoint) => waypoint.routeId === id);
        const pushRoute = (waypoints: DannyRouteWaypoint[], reverse = false) =>
          (reverse ? [...waypoints].reverse() : waypoints).forEach((waypoint) =>
            tourSequence.push({
              object: waypoint.object,
              label:
                waypoint.routeId === "private-room"
                  ? "Privacy Room"
                  : "Info & Contact Room",
              isView: false,
            }),
          );
        const privateRoute = route("private-room");
        const contactRoute = route("contact-room");
        pushAnchor("entrance");
        pushAnchor("demo_gallery_hall");
        pushAnchor("surface_01");
        pushAnchor("surface_02");
        pushAnchor("surface_03");
        pushAnchor("wartrobe");
        pushAnchor("surface_04");
        pushAnchor("surface_05");
        pushAnchor("surface_06");
        pushAnchor("entrance");
        if (privateRoute.length) {
          pushRoute(privateRoute);
          pushAnchor("demo_private_room");
          pushAnchor("site_03");
          pushRoute(privateRoute, true);
          pushAnchor("entrance");
        }
        if (contactRoute.length) {
          pushRoute(contactRoute);
          pushAnchor("demo_contact_room");
          pushAnchor("site_01");
          pushAnchor("site_02");
          pushAnchor("site_04");
          pushRoute(contactRoute, true);
          pushAnchor("entrance");
        }
        tourPoses = tourSequence.map((step, index) => {
          const position = step.object.getWorldPosition(new THREE.Vector3());
          position.y = step.isView
            ? Number(
                step.object.userData.eye_height ||
                  position.y ||
                  VISITOR_EYE_HEIGHT,
              )
            : VISITOR_EYE_HEIGHT;
          const next =
            tourSequence[
              Math.min(index + 1, tourSequence.length - 1)
            ]?.object.getWorldPosition(new THREE.Vector3()) ?? lookTarget;
          next.y = Math.max(VISITOR_EYE_HEIGHT, next.y);
          const authoredTarget = step.targetName
            ? gltf.scene
                .getObjectByName(step.targetName)
                ?.getWorldPosition(new THREE.Vector3())
            : null;
          const look =
            authoredTarget ??
            (step.object.userData.view_kind === "entrance" ? lookTarget : next);
          return {
            position,
            quaternion: quaternionForLook(position, look),
            label: step.label,
            isView: step.isView,
          };
        });
        void (async () => {
          status.update("Lighting the exhibition…", 95);
          sceneTextures(scene).forEach((texture) => renderer.initTexture(texture));
          await renderer.compileAsync(scene, camera);
          if (destroyed) return;
          renderer.render(scene, camera);
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          if (destroyed) return;
          renderer.render(scene, camera);
        loaded = true;
        element.dataset.colliders = String(colliderNodes.length);
        element.dataset.artworkTargets = String(artworkHitObjects.length);
        element.dataset.artworkHotspots = String(artworkHotspots.length);
        element.dataset.artworkHitStrategy = "raycast+screen-space";
        element.dataset.catalogueLabelsHidden = String(hiddenCatalogueLabels);
        element.dataset.overviewOccluders = String(
          overviewOccluderMaterials.size,
        );
        element.dataset.maxAuthoredLightIntensity =
          maxAuthoredLightIntensity.toFixed(2);
        element.dataset.authoredLights = String(authoredLights.length);
        element.dataset.viewAnchors = String(viewAnchors.length);
        element.dataset.routeWaypoints = String(routeWaypoints.length);
        element.dataset.smartViewCount = String(
          viewAnchors.filter(
            (anchor) =>
              anchor.kind !== "entrance" && anchor.kind !== "overview",
          ).length,
        );
        element.dataset.tourStops = String(
          tourPoses.filter((pose) => pose.isView).length,
        );
        applyPresentation();
        if (!reducedMotion.matches && gltf.animations.length) {
          mixer = new THREE.AnimationMixer(gltf.scene);
          gltf.animations
            .filter((clip) => /botanical|water/i.test(clip.name))
            .forEach((clip) => mixer?.clipAction(clip).play());
        }
        if (mode === "walk") {
          camera.position.copy(walkState.position);
          camera.quaternion.copy(walkState.quaternion);
          camera.fov = navigation.preferredFov();
          camera.updateProjectionMatrix();
          navigation.syncFromCamera();
          if (
            latest.current.playIntro &&
            quality.tier !== "low" &&
            !introPlayed.current
          ) {
            const tour = [
              walkState.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
              walkState.position.clone().add(new THREE.Vector3(0, .6, -.35)),
              walkState.position.clone(),
            ];
            const tourLooks = tour.map(() => lookTarget.clone());
            intro = createCinematicIntro(
              camera,
              { positions: tour, looks: tourLooks, finalLook: lookTarget },
              navigation,
              element,
              () => {
                introPlayed.current = true;
                latest.current.onIntroComplete?.();
              },
              "Featured exhibition",
              "Threshold — Danny Hirsch",
            );
          } else navigation.setEnabled(true);
        } else {
          camera.position.copy(overviewState.position);
          camera.quaternion.copy(overviewState.quaternion);
          camera.fov = 46;
          camera.updateProjectionMatrix();
          controls.target.copy(overviewTarget);
          controls.enabled = true;
          controls.update();
        }
        status.ready("Danny Hirsch exhibition ready");
        setSceneReady(true);
        trackTelemetry("three_milestone", {
          runtime: "danny", stage: "interactive", quality: quality.tier,
          metric: "scene_setup", duration_ms: performance.now() - sceneStartedAt,
          viewport: window.matchMedia("(max-width: 767px)").matches ? "mobile" : "desktop",
        });
        latest.current.onLoadProgress?.(100);
        })().catch(() => {
          if (destroyed) return;
          status.update("Exhibition could not finish loading");
          modelErrorCleanup = showSceneError(element, "The exhibition could not finish preparing. Please reload to try again.");
        });
      },
      (event) => {
        if (!event.total) {
          status.update("Loading exhibition…");
          return;
        }
        const progress = Math.min(99, (event.loaded / event.total) * 100);
        status.update(
          `Loading exhibition — ${Math.round(progress)}%`,
          progress,
        );
        latest.current.onLoadProgress?.(progress);
      },
      () => {
        if (destroyed) return;
        element.dataset.error = "true";
        trackTelemetry("three_runtime_health", { runtime: "danny", outcome: "model_failed" });
        status.update("Exhibition failed to load");
        modelErrorCleanup = showSceneError(
          element,
          "The exhibition model could not be loaded. Please check your connection and try again.",
        );
      },
    );

    const updateMotionPreference = () => {
      element.dataset.motion = reducedMotion.matches ? "reduced" : "full";
      if (!reducedMotion.matches) return;
      intro?.skip();
      if (activeTour && activeTour.pausedAt === undefined) {
        const featured =
          activeTour.poses.find((pose) => /wARTrobe/i.test(pose.label)) ??
          activeTour.poses[activeTour.poses.length - 1];
        camera.position.copy(featured.position);
        camera.quaternion.copy(featured.quaternion);
        camera.fov = navigation.preferredFov();
        camera.updateProjectionMatrix();
        activeTour = null;
        setGuidedTourState(false, "reduced-instant");
        resumeInteraction();
      }
      modeTransition?.finish();
    };
    reducedMotion.addEventListener("change", updateMotionPreference);
    let frame = 0;
    const resize = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      renderer.setSize(width, height, false);
      frameHall();
      sizeReflection();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    const adaptiveDpr = createAdaptiveDpr(renderer, quality, () => {
      trackTelemetry("three_runtime_health", { runtime: "danny", outcome: "quality_downgrade", quality: "low" });
      effectiveQualityTier = "low";
      sizeReflection();
      applyAuthoredLightBudget();
      element.dataset.quality = "low";
      element.dataset.tourAutoplay = "disabled-low-tier";
    }, () => {
      trackTelemetry("three_runtime_health", { runtime: "danny", outcome: "quality_recovery", quality: "balanced" });
      effectiveQualityTier = "balanced";
      sizeReflection();
      applyAuthoredLightBudget();
      element.dataset.quality = "balanced";
      delete element.dataset.tourAutoplay;
    });
    let lastDannyDiagnosticsAt = Number.NEGATIVE_INFINITY;
    let renderedFrames = 0;
    let renderRunning = false;
    const renderActivity: ReturnType<typeof observeRenderActivity> = {
      active: () => true,
      dispose: () => undefined,
    };
    const wakeRender = () => {
      if (renderRunning || !renderActivity.active()) return;
      renderRunning = true;
      frame = requestAnimationFrame(animate);
    };
    let contextLostAt: number | undefined;
    const handleDannyContextLost = (event: Event) => {
      event.preventDefault();
      contextLostAt = performance.now();
      cancelAnimationFrame(frame);
      renderRunning = false;
      navigation.setEnabled(false);
      controls.enabled = false;
      trackTelemetry("three_runtime_health", {
        runtime: "danny",
        outcome: "context_lost",
      });
    };
    const handleDannyContextRestored = () => {
      const restoredAt = performance.now();
      if (contextLostAt !== undefined) {
        const suspendedFor = restoredAt - contextLostAt;
        if (activeTour && activeTour.pausedAt === undefined)
          activeTour.startedAt += suspendedFor;
        if (modeTransition) modeTransition.startedAt += suspendedFor;
        contextLostAt = undefined;
      }
      previousFrame = restoredAt;
      if (
        loaded && !modeTransition &&
        (!activeTour || activeTour.pausedAt !== undefined) &&
        (!intro || intro.isComplete())
      )
        resumeInteraction();
      renderer.shadowMap.needsUpdate = true;
      if (reflection) reflection.forceUpdate = true;
      trackTelemetry("three_runtime_health", {
        runtime: "danny",
        outcome: "context_restored",
      });
      wakeRender();
    };
    renderer.domElement.addEventListener(
      "webglcontextlost",
      handleDannyContextLost,
    );
    renderer.domElement.addEventListener(
      "webglcontextrestored",
      handleDannyContextRestored,
    );
    const animate = (now = performance.now()) => {
      if (!renderActivity.active()) {
        renderRunning = false;
        return;
      }
      const delta = Math.min((now - previousFrame) / 1000, 0.05);
      previousFrame = now;
      intro?.update();
      if (!reducedMotion.matches) mixer?.update(delta);
      if (activeTour && activeTour.pausedAt === undefined) {
        const raw = Math.min(
          1,
          (now - activeTour.startedAt) / activeTour.duration,
        );
        const { index: segment, amount: local } = cameraTourFrame(activeTour.timing, now - activeTour.startedAt);
        const from = activeTour.poses[segment];
        const to = activeTour.poses[segment + 1];
        camera.position.lerpVectors(from.position, to.position, local);
        camera.quaternion.slerpQuaternions(
          from.quaternion,
          to.quaternion,
          local,
        );
        camera.fov = navigation.preferredFov();
        camera.updateProjectionMatrix();
        if (activeTour.segment !== segment || now - activeTour.lastUiUpdate > 120) {
          activeTour.segment = segment;
          activeTour.lastUiUpdate = now;
          element.dataset.tourStop = to.label;
          setSmartViewLabel(to.label);
          publishDannyTourState("playing", raw, segment + 1);
        }
        if (raw >= 1) stopGuidedTour("completed");
      } else {
        if (mode === "walk" && !modeTransition) navigation.update();
        if (mode === "overview" && !modeTransition) controls.update();
      }
      if (modeTransition) {
        const raw = Math.min(1, (now - modeTransition.startedAt) / 320);
        const eased = raw * raw * (3 - 2 * raw);
        camera.position.lerpVectors(
          modeTransition.fromPosition,
          modeTransition.toPosition,
          eased,
        );
        camera.quaternion.slerpQuaternions(
          modeTransition.fromQuaternion,
          modeTransition.toQuaternion,
          eased,
        );
        camera.fov = THREE.MathUtils.lerp(
          modeTransition.fromFov,
          modeTransition.toFov,
          eased,
        );
        camera.updateProjectionMatrix();
        if (raw >= 1) modeTransition.finish();
      }
      if (walkMarker.visible) {
        walkMarker.rotation.z += 0.008;
        const material = walkMarker.material as THREE.MeshBasicMaterial;
        material.opacity = 0.5 + Math.sin(now * 0.006) * 0.25;
        if (!navigation.hasDestination()) walkMarker.visible = false;
      }
      if (now - lastDannyDiagnosticsAt >= 120) {
        lastDannyDiagnosticsAt = now;
        element.dataset.cameraPosition = camera.position
          .toArray()
          .map((value) => value.toFixed(2))
          .join(",");
        element.dataset.cameraYaw = camera.rotation.y.toFixed(3);
        element.dataset.cameraFov = camera.fov.toFixed(1);
        element.dataset.intro =
          intro && !intro.isComplete() ? "active" : "complete";
      }
      adaptiveDpr.update(now);
      renderer.render(scene, camera);
      element.dataset.renderFrames = String(++renderedFrames);
      frame = requestAnimationFrame(animate);
    };
    let inactiveAt: number | undefined;
    const observedRenderActivity = observeRenderActivity(element, (active) => {
      if (!active) {
        inactiveAt = performance.now(); cancelAnimationFrame(frame); renderRunning = false;
      } else {
        if (inactiveAt !== undefined && activeTour && activeTour.pausedAt === undefined)
          activeTour.startedAt += performance.now() - inactiveAt;
        inactiveAt = undefined; wakeRender();
      }
    });
    renderActivity.active = observedRenderActivity.active;
    renderActivity.dispose = observedRenderActivity.dispose;
    wakeRender();
    return () => {
      destroyed = true;
      modeRuntime.current = null;
      cancelAnimationFrame(frame);
      renderActivity.dispose();
      observer.disconnect();
      reducedMotion.removeEventListener("change", updateMotionPreference);
      renderer.domElement.removeEventListener("click", handlePointer);
      renderer.domElement.removeEventListener("webglcontextlost", handleDannyContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", handleDannyContextRestored);
      intro?.dispose();
      mixer?.stopAllAction();
      modelErrorCleanup?.();
      navigation.dispose();
      controls.dispose();
      status.remove();
      if (demoModel) {
        scene.remove(demoModel);
        disposeObjectTree(demoModel);
        demoModel = null;
      }
      reflection?.geometry.dispose();
      reflection?.dispose();
      artworkHitObjects.forEach((object) => {
        if (object.parent === scene) disposeAndRemove(scene, object);
      });
      disposeObjectTree(walkMarker);
      disposeObjectTree(ground);
      environment.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);
  useEffect(() => {
    modeRuntime.current?.setMode(viewMode);
  }, [viewMode]);
  return (
    <div className={`gallery-scene gallery-scene--${viewMode}`} ref={host}>
      <VisitorControls
        mode={viewMode}
        modeOptions={[
          { value: "walk", label: "Walk", icon: "⌖" },
          { value: "overview", label: "Overview", icon: "◫" },
        ]}
        onModeChange={(next) => onViewModeChange?.(next)}
        tour={tourState}
        tourAvailable={sceneReady && viewMode === "walk"}
        onStartOrSkipTour={() =>
          tourState.status !== "idle"
            ? modeRuntime.current?.skipGuidedTour()
            : modeRuntime.current?.startGuidedTour()
        }
        onPauseOrResumeTour={() => modeRuntime.current?.pauseOrResumeGuidedTour()}
        onStepTour={(direction) => modeRuntime.current?.stepGuidedTour(direction)}
        onSmartView={() => modeRuntime.current?.smartView()}
        smartViewLabel={smartViewLabel}
        onResetView={() => modeRuntime.current?.resetView()}
        artworkCount={artworkCount}
        artworkDirectoryExpanded={artworkDirectoryExpanded}
        artworkDirectoryUnavailable={artworkDirectoryUnavailable}
        artworkButtonRef={artworkButtonRef}
        onOpenArtworkDirectory={onOpenArtworkDirectory}
        onTouchMove={(direction) => modeRuntime.current?.setTouchMovement(direction)}
      />
      <div className="scene-hint">
        <span className="movement-hint__desktop">
          {viewMode === "walk"
            ? `Danny Hirsch Arts · ${VISITOR_KEYBOARD_HINT}`
            : "Danny Hirsch Arts · Open-roof dollhouse overview"}
        </span>
        <span className="movement-hint__mobile">
          {viewMode === "walk"
            ? "Drag to look · Tap floor to walk · Pinch to zoom"
            : "Drag to orbit · Pinch to zoom"}
        </span>
      </div>
    </div>
  );
}
