import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { loadShowcaseModel } from './showcaseModel';
import { loadShowcaseProbes } from './pavilionProbes';
import { bakedSurface, prepareGlazing } from './showcaseMaterials';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createFirstPersonWalk } from '../gallery/scene/firstPersonWalk';
import { fitArrangeCamera, arrangeZoomLimit } from '../gallery/scene/arrangeCamera';
import { defaultWalkFov } from '../gallery/scene/walkPreferences';
import { VISITOR_KEYBOARD_HINT } from '../gallery/visitorKeyboard';
import { createObsidianNavigation, obsidianBounds } from './navigation';
import { createFloorReflection, installOverviewCutaway } from './floorReflection';
import data from './obsidian.json';
import { createShowcaseDirector } from './showcaseDirector';
import { applyFlight } from './cameraFlight';
import { ENTRY_FLIGHTS, SHOWCASE_STOPS } from './showcaseFlights';
import { forestRooms } from './forestRooms';
import { createShowcaseQuality, slowHouseConnection } from './showcaseQuality';
import { installForestIrradiance } from './forestIrradiance';
import { prepareForestWater } from './forestWater';
import { createForestMirrors } from './forestMirrors';
import { createForestSky } from './forestSky';
import { installForestFoliage } from './forestFoliage';
import { createForestNight } from './forestNight';
import { installForestPondOcclusion } from './forestPondOcclusion';
import type { VisitorTourState } from '../gallery/visitorTourState';

export interface ShowcaseSceneConfig {
  id: string; title: string;
  rooms: { start: number[]; look?: number[] }[];
  bounds: typeof obsidianBounds;
  size: [number, number, number]; center: [number, number, number];
  navigation: () => Pick<ReturnType<typeof createObsidianNavigation>, 'resolve' | 'findPath'>;
  roomAt: (position: THREE.Vector3) => number;
  sculpture?: boolean;
  architecture?: boolean;
  eyeHeight?: number;
  assetVersion?: string;
}
const obsidianConfig: ShowcaseSceneConfig = {
  id: 'obsidian', title: 'Obsidian', rooms: data.rooms, bounds: obsidianBounds, assetVersion: '?v=2',
  size: [34,8,4.5], center: [17,0,-4], navigation: createObsidianNavigation,
  roomAt: position => position.x < 12 ? 0 : position.x < 22 ? 1 : 2,
};
export type ObsidianMode = 'walk' | 'overview';
export interface ObsidianControls {
  room(index: number): void;
  mode(value: ObsidianMode): void;
  reset(): void;
  zoom(direction: -1 | 1): void;
  pause(value: boolean): void;
  lighting?(night: boolean): Promise<void>;
  tour(command: 'start' | 'stop' | 'pause' | number): void;
  flight(command: 'start' | 'stop' | 'pause' | number): void;
}

export default function ObsidianScene({ controlsRef, startInFlight, onProgress, onReady, onError, onRoom, onArtwork, onMode, onTour, onFlight, config = obsidianConfig }: {
  config?: ShowcaseSceneConfig;
  startInFlight?: boolean;
  controlsRef: { current: ObsidianControls | null };
  onProgress?: (percent: number) => void;
  onReady: () => void;
  onError: () => void;
  onRoom: (index: number) => void;
  onArtwork: (id: string) => void;
  onMode: (mode: ObsidianMode) => void;
  onTour?: (state: VisitorTourState) => void;
  onFlight?: (state: VisitorTourState) => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = mount.current!;
    let disposed = false;
    let renderer: THREE.WebGLRenderer;
    // Dense foliage on a high-density screen benefits more from detail at
    // display scale than from multisampling a low-resolution drawing buffer.
    const retinaForest = !!config.architecture && devicePixelRatio >= 1.5;
    try { renderer = new THREE.WebGLRenderer({ antialias: !retinaForest, powerPreference: 'high-performance' }); }
    catch { onError(); return; }
    const detailed = Boolean(config.sculpture || config.architecture);
    const compact = matchMedia('(max-width: 767px), (pointer: coarse)').matches;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1;
    const canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', `Explore ${config.title}. ${VISITOR_KEYBOARD_HINT}. Drag to look, tap the floor to walk, pinch or scroll to zoom.`);
    host.append(canvas);
    const scene = new THREE.Scene();
    const forestSky = config.id === 'forest-fold-house' ? createForestSky() : undefined;
    if (forestSky) renderer.toneMappingExposure = Math.SQRT2;
    scene.background = new THREE.Color(config.architecture ? '#acb7bb' : config.sculpture ? '#cac2b2' : '#100e0b');
    if (forestSky) scene.background = forestSky.day;
    const abort = new AbortController();
    // Keep Forest and Obsidian 4K maps off low-memory desktops and
    // honour data saver. Both tiers share the same geometry.
    const device = navigator as Navigator & {deviceMemory?:number; connection?:{saveData?:boolean;effectiveType?:string;downlink?:number}};
    const light = compact || (device.deviceMemory ?? 8) <= 4 || !!device.connection?.saveData || /2g|3g/.test(device.connection?.effectiveType ?? '');
    const separate = Boolean(forestSky);
    const assetRoot = `/assets/showcases/${config.id}/${separate ? 'desktop-v6/' : ''}`;
    const poster = host.parentElement?.querySelector<HTMLImageElement>('.obsidian__poster');
    const timings = separate && poster ? performance.getEntriesByName(poster.src, 'resource') : [];
    const mobile = config.sculpture ? compact : light || (separate && slowHouseConnection(
      device.connection?.downlink, timings[timings.length - 1] as PerformanceResourceTiming | undefined,
    ));
    const filename = separate ? `forest-${mobile ? 'mobile' : 'desktop'}-v9.gltf` : `${config.id}-${mobile ? 'mobile' : 'desktop'}${config.sculpture ? '-v3' : ''}.glb`;
    const probes = detailed ? loadShowcaseProbes(abort.signal, separate) : undefined;
    // Start transfer before building the walking graph and controls.
    const loading = loadShowcaseModel(assetRoot, filename + (config.assetVersion ?? ''), abort.signal, value => onProgress?.(value));
    const walkMarker = new THREE.Mesh(new THREE.RingGeometry(.18, .25, 32), new THREE.MeshBasicMaterial({
      color: '#d9ff43', transparent: true, opacity: .78, side: THREE.DoubleSide, depthWrite: false,
    }));
    walkMarker.rotation.x = -Math.PI / 2;
    walkMarker.visible = false;
    scene.add(walkMarker);
    const camera = new THREE.PerspectiveCamera(defaultWalkFov(compact), 1, .04, 180);
    camera.position.fromArray(config.rooms[0].start);
    camera.lookAt(new THREE.Vector3().fromArray(config.rooms[0].look ?? [5,1.75,-3.6]));
    let currentRoom = 0, raf = 0, frames = 0, paused = false, scheduledAt = 0, gpuTimer = 0;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    let gpuFence: WebGLSync | null = null;
    let mode: ObsidianMode = 'walk';
    let model: THREE.Group | undefined;
    let reflection: ReturnType<typeof createFloorReflection> | undefined;
    let mirrors: ReturnType<typeof createForestMirrors> | undefined;
    let disposePondOcclusion: (() => void) | undefined;
    let forestNight: ReturnType<typeof createForestNight> | undefined;
    const overview = { value: false };
    const savedWalk = { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
    const ray = new THREE.Raycaster();
    let dirty = false, dragging = false;
    const schedule = () => {
      if (gpuFence) { dirty = true; return; }
      if (!disposed && !raf && !document.hidden) { scheduledAt = performance.now(); raf = requestAnimationFrame(render); }
    };
    const navigation = config.navigation();
    const walk = createFirstPersonWalk(camera, canvas, () => config.bounds,
      navigation.resolve, navigation.findPath, schedule, () => canvas.blur(), true, 1, config.eyeHeight);
    walk.setEnabled(false);
    const orbit = new OrbitControls(camera, canvas);
    // OrbitControls initializes toward its default target even while disabled.
    camera.quaternion.copy(savedWalk.quaternion);
    walk.syncFromCamera();
    orbit.enabled = false;
    orbit.enableDamping = true;
    orbit.dampingFactor = .075;
    orbit.minDistance = 5;
    orbit.maxPolarAngle = Math.PI / 2 - .04;
    orbit.zoomSpeed = .7;
    orbit.zoomToCursor = true;
    orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    orbit.addEventListener('change', schedule);
    const fitOverview = () => {
      // View along the long axis in portrait, so three galleries occupy the
      // available height instead of shrinking into a thin horizontal strip.
      const direction = camera.aspect < .8 ? new THREE.Vector3(1, 2.4, .15) : new THREE.Vector3(.5, 1.25, 1);
      const fit = fitArrangeCamera(...config.size, camera.aspect, direction);
      const center = new THREE.Vector3(...config.center);
      camera.fov = 48;
      camera.clearViewOffset();
      camera.position.copy(fit.position).sub(fit.target).multiplyScalar(camera.aspect < .8 ? 1.25 : 1).add(fit.target).add(center);
      if (camera.aspect < .8) camera.setViewOffset(host.clientWidth, host.clientHeight, 0, host.clientHeight * .06, host.clientWidth, host.clientHeight);
      orbit.target.copy(fit.target).add(center);
      orbit.maxDistance = arrangeZoomLimit(config.size[0], config.size[1], fit.distance);
      camera.far = Math.max(180, orbit.maxDistance + 50);
      camera.updateProjectionMatrix();
      orbit.update();
    };
    const switchMode = (next: ObsidianMode) => {
      if (director?.active()) director.stop();
      if (next === mode) return;
      if (next === 'overview') {
        savedWalk.position.copy(camera.position); savedWalk.quaternion.copy(camera.quaternion);
        walk.setEnabled(false);
        fitOverview();
      } else {
        camera.clearViewOffset();
        camera.position.copy(savedWalk.position); camera.quaternion.copy(savedWalk.quaternion);
        camera.fov = walk.preferredFov(); camera.updateProjectionMatrix(); walk.syncFromCamera();
      }
      mode = next; overview.value = next === 'overview';
      orbit.enabled = !paused && overview.value; walk.setEnabled(!paused && !overview.value);
      if (reflection) reflection.visible = !overview.value;
      onMode(next); schedule();
      canvas.focus({ preventScroll: true });
    };
    const resetWalk = (index: number) => {
      const room = config.rooms[index]; if (!room) return;
      switchMode('walk'); walk.setEnabled(false);
      camera.position.fromArray(room.start);
      if (config.eyeHeight === undefined) camera.position.y = 1.75;
      camera.fov = walk.preferredFov();
      camera.lookAt(room.look ? new THREE.Vector3().fromArray(room.look) : camera.position.clone().add(new THREE.Vector3(3.5, 0, -2.1)));
      walk.syncFromCamera(); walk.setEnabled(!paused);
      currentRoom = index; onRoom(index); schedule();
      canvas.focus({ preventScroll: true });
    };
    const pause = (value: boolean) => {
      paused = value;
      if (value) director?.pause(true);
      walk.setEnabled(!value && !director?.active() && mode === 'walk' && Boolean(model));
      orbit.enabled = !value && mode === 'overview';
      schedule();
    };
    const disposeModel = (root: THREE.Object3D) => {
      const mats = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
      root.traverse(o => { if (o instanceof THREE.Mesh) {
        if (o instanceof THREE.InstancedMesh) o.dispose();
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m);
      } });
      mats.forEach(m => { Object.values(m).forEach(v => { if (v instanceof THREE.Texture) textures.add(v); }); m.dispose(); });
      textures.forEach(t => {
        if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap) t.image.close();
        t.dispose();
      });
    };
    let mixer: THREE.AnimationMixer | undefined;
    const galleries: THREE.WebGLRenderTarget[] = [];
    const environments = new Map<boolean, THREE.WebGLRenderTarget>();
    const captureEnvironment = (size: number, position: number[]) => {
      // Capture authored surfaces and current lighting, never the previous IBL
      // or recursive planar passes. Only initial load / a new light state does this.
      scene.environment = null;
      const peers: THREE.Object3D[] = [walkMarker, ...(reflection ? [reflection] : []), ...(mirrors?.mirrors ?? [])];
      const visibility = peers.map(o => o.visible);
      peers.forEach(o => { o.visible = false; });
      const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
      const probe = new THREE.CubeCamera(.1,160,cube); probe.position.fromArray(position);
      const pmrem = new THREE.PMREMGenerator(renderer);
      try { probe.update(renderer,scene); return pmrem.fromCubemap(cube.texture); }
      finally { pmrem.dispose(); cube.dispose(); peers.forEach((o,i) => { o.visible = visibility[i]; }); }
    };
    let architecturalSky: THREE.HemisphereLight | undefined, architecturalSun: THREE.DirectionalLight | undefined;
    let lightingRequest = 0;
    const setArchitectureLighting = async (night: boolean) => {
      if (!config.architecture || !architecturalSky || !architecturalSun) return;
      const request = ++lightingRequest;
      await forestNight?.set(night);
      if (disposed || request !== lightingRequest) return;
      scene.background = forestSky ? night ? forestSky.night : forestSky.day : new THREE.Color(night ? '#08111a' : '#acb7bb');
      // Match the source master's AgX exposure: +0.5 EV day / +1.3 EV night.
      renderer.toneMappingExposure = night ? 2 ** 1.3 : Math.SQRT2;
      architecturalSky.color.set(night ? '#4c6688' : '#e4edf1');
      architecturalSky.groundColor.set(night ? '#101914' : '#333b28');
      architecturalSky.intensity = night ? .08 : .85;
      if (night) architecturalSun.color.set('#9ebfff'); else architecturalSun.color.setRGB(1,.86,.68);
      architecturalSun.intensity = night ? 0 : 3;
      if (!environments.has(night)) environments.set(night, captureEnvironment(compact ? 128 : 256, [0,3,4]));
      scene.environment = environments.get(night)!.texture;
      host.dataset.lighting = night ? 'night' : 'day';
      schedule();
    };
    controlsRef.current = {
      room: resetWalk,
      mode: switchMode,
      reset: () => { if (mode === 'overview') fitOverview(); else resetWalk(currentRoom); schedule(); },
      zoom: direction => { if (director.active()) director.stop(); if (mode === 'walk') { walk.zoom(direction); canvas.focus({ preventScroll: true }); schedule(); return; }
        const offset = camera.position.clone().sub(orbit.target);
        offset.setLength(THREE.MathUtils.clamp(offset.length() * (direction > 0 ? 1 / 1.3 : 1.3), orbit.minDistance, orbit.maxDistance));
        camera.position.copy(orbit.target).add(offset); orbit.update(); schedule();
      },
      pause,
      lighting: setArchitectureLighting,
      tour: command => {
        if (!model) return;
        if (typeof command === 'number') director?.stepTour(command);
        else if (command === 'start') director?.startTour();
        else if (command === 'pause') director?.pause();
        else director?.stop();
      },
      flight: command => {
        if (!model) return;
        if (typeof command === 'number') director?.seekFlight(command);
        else if (command === 'start') director?.startFlight();
        else if (command === 'pause') director?.pause();
        else { director?.stop(); canvas.focus({preventScroll:true}); }
      },
    };
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const director = createShowcaseDirector({
      camera, navigation, reduced: () => motion.matches, schedule, onTour, onFlight,
      flight: ENTRY_FLIGHTS[config.id],
      stops: config.architecture ? [0,1,6,2,3,4,7,5].map(i => ({
        label: forestRooms[i].name, position: forestRooms[i].start, target: forestRooms[i].look,
      })) : SHOWCASE_STOPS[config.id],
      acquire: () => {
        switchMode('walk'); walk.setEnabled(false); orbit.enabled=false;
        camera.clearViewOffset(); camera.updateProjectionMatrix();
      },
      release: () => {
        if (openingDesktop) {
          openingDesktop = false;
          if (!resolution.full() && renderer.getPixelRatio() !== balancedPixelRatio())
            renderer.setPixelRatio(balancedPixelRatio());
        }
        walk.syncFromCamera(); walk.setEnabled(!paused && mode==='walk');
        orbit.enabled=!paused && mode==='overview';
      },
    });
    let animationTime = performance.now();
    let renderCost = 0, readyNotified = false;
    let reusePond = false, settled = false;
    let lastDraw = 0, movingTime = 0, movingFrames = 0;
    const resolution = createShowcaseQuality(detailed);
    const openingPortrait = retinaForest && compact && startInFlight;
    let openingDesktop = retinaForest && !compact && startInFlight;
    const balancedPixelRatio = () => {
      const pixelBudget = openingDesktop ? 740_000 : openingPortrait ? 750_000 : retinaForest ? 1_100_000 : 600_000;
      return Math.min(devicePixelRatio, openingPortrait ? 1.5 : 1,
        Math.sqrt(pixelBudget / Math.max(1, host.clientWidth * host.clientHeight)));
    };
    // The house and pavilion also draw reflected views. Bound simultaneous
    // pixel work on high-density monitors and preserve mobile detail.
    const fullPixelRatio = () => detailed ? Math.min(devicePixelRatio, compact ? 2 : 1.25) : Math.min(Math.max(devicePixelRatio, compact ? 1 : 1.5), 2);
    const fullReflectionSize = detailed ? compact ? 512 : 1024 : compact ? 1024 : 2048;
    const quality = (full: boolean) => {
      renderer.setPixelRatio(full ? fullPixelRatio() : balancedPixelRatio());
      if (config.sculpture) renderer.transmissionResolutionScale = full ? .66 : .5;
      mirrors?.quality(full);
      const size = full ? fullReflectionSize : 512;
      if (reflection) {
        reflection.getRenderTarget().samples = full && !compact ? 2 : 0;
        reflection.getRenderTarget().setSize(size, size);
        (reflection.material as THREE.ShaderMaterial).uniforms.texel.value.set(1 / size, 1 / size);
      }
    };
    function render() {
      const now = performance.now();
      // Calibrate with two bounded frames before supersampling. A full-size
      // first reflection can block a software GPU before adaptation can run.
      // Include synchronous drawing as well as queued GPU latency. Measuring
      // only the next RAF wait misses software renderers that block render().
      // Idle time stays excluded; the same measurement applies to every device.
      if (readyNotified) {
        // Local diagnostic only. Passive sampling must never wake an idle scene.
        if (now-lastDraw < 250 && host.dataset.idle === 'false') {
          movingTime += now-lastDraw;
          if (++movingFrames === 20) {
            host.dataset.movingFps = (20000/movingTime).toFixed(1);
            movingTime = movingFrames = 0;
          }
        } else movingTime = movingFrames = 0;
        lastDraw = now;
      }
      if (model) {
        const workload = Math.max((fullPixelRatio() / balancedPixelRatio()) ** 2, reflection ? (fullReflectionSize / 512) ** 2 : 1);
        // Calibrate Obsidian at full quality when supported, then avoid
        // reallocating a 2048² mirror halfway through its short opening shot.
        const flying = readyNotified ? director.kind() === 'flight' : startInFlight;
        const steady = flying && (!!forestSky || (!detailed && readyNotified));
        const change = resolution.sample(now, now - scheduledAt + renderCost, renderCost, workload, !steady);
        if (change !== undefined) quality(change);
      }
      raf = 0;
      if (disposed || document.hidden) return;
      // Orbit owns the camera in Overview; Walk must not apply its FOV easing.
      if (!paused) director?.update(now);
      if (mode === 'walk' && !paused && !director?.active()) walk.update();
      const orbitMoving = orbit.enabled && orbit.update();
      const room = config.roomAt(camera.position);
      if (mode === 'walk' && room !== currentRoom) { currentRoom = room; onRoom(room); }
      host.dataset.position = camera.position.toArray().map(v => v.toFixed(3)).join(',');
      host.dataset.fov = camera.fov.toFixed(2);
      host.dataset.pitch = camera.rotation.x.toFixed(4);
      host.dataset.yaw = camera.rotation.y.toFixed(4);
      host.dataset.mode = mode;
      host.dataset.cameraOwner = director?.kind() ?? 'visitor';
      host.dataset.flightProgress = director.progress().toFixed(3);
      host.dataset.destination = String(walk.hasDestination());
      walkMarker.visible = mode === 'walk' && walk.hasDestination();
      host.dataset.frames = String(++frames);
      host.dataset.reflection = reflection?.visible ? 'planar' : 'off';
      const animate = Boolean(mixer && !motion.matches && !paused && room === 2 && mode === 'walk');
      if (animate) mixer!.update(Math.min((now-animationTime)/1000,.1));
      animationTime = now; host.dataset.animation = animate ? 'playing' : 'paused';
      if(mixer)host.dataset.animationTime=mixer.time.toFixed(3);
      mirrors?.update(overview.value);
      const moving = dragging || Boolean(resolution.warming() && model) || animate || (!paused && (director?.moving() || (!director?.active() && (mode === 'walk' ? walk.needsUpdate() : orbitMoving))));
      dragging = false;
      settled = readyNotified && !moving;
      reusePond = readyNotified && moving && host.dataset.idle === 'false';
      renderer.render(scene, camera);
      host.dataset.idle = String(!moving);
      host.dataset.resolution = resolution.warming() ? 'warming' : resolution.full() ? 'full' : 'balanced';
      // RAF and render() can return before queued GPU work completes. Measure
      // actual completion of the bounded warm-up draws before supersampling.
      // Poll without blocking input; full-quality assets and fast-GPU output
      // stay unchanged. Never queue another draw while this sample is pending.
      if (model && !readyNotified) {
        onProgress?.(resolution.warming() ? 96 : 99);
        gpuFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (gpuFence) gl.flush(); else gl.finish();
      }
      const complete = () => {
        if (disposed || gl.isContextLost()) return;
        const state = gpuFence && gl.clientWaitSync(gpuFence, 0, 0);
        if (state === gl.WAIT_FAILED) { onError(); return; }
        if (state === gl.TIMEOUT_EXPIRED) {
          gpuTimer = window.setTimeout(complete, 8);
          return;
        }
        if (gpuFence) gl.deleteSync(gpuFence);
        gpuFence = null;
        renderCost = performance.now() - now;
        // Resizing the drawing buffer clears even the last fenced frame.
        if (dirty) { dirty = false; schedule(); return; }
        if (model && !resolution.warming() && !readyNotified) {
          readyNotified = true; host.dataset.ready = 'true'; onReady();
          canvas.focus({ preventScroll: true });
        }
        if (moving) schedule();
      };
      complete();
    }
    const resize = new ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight) return;
      if (resolution.warming() || !resolution.full()) renderer.setPixelRatio(balancedPixelRatio());
      renderer.setSize(host.clientWidth, host.clientHeight); camera.aspect = host.clientWidth / host.clientHeight;
      if (mode === 'overview') fitOverview();
      camera.updateProjectionMatrix(); schedule();
    });
    resize.observe(host);
    let lastTouchActivationAt = -Infinity;
    const click = (event: MouseEvent | PointerEvent) => {
      // Match Space touch activation: use pointerup, then suppress the browser's
      // compatibility click. A pinch/drag is consumed once by the controller.
      if (event.type === 'pointerup') {
        if (!(event instanceof PointerEvent) || event.pointerType !== 'touch') return;
        lastTouchActivationAt = performance.now();
      } else if (performance.now() - lastTouchActivationAt < 700) return;
      if (director?.active() || event.button !== 0 || paused || !model || mode !== 'walk' || !walk.consumeClick()) return;
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera);
      const hit = ray.intersectObject(model, true)[0];
      if (hit?.object.userData.artwork_id) { pause(true); onArtwork(hit.object.userData.artwork_id); }
      else if (hit && (config.architecture ? hit.object.userData.walk_surface && Boolean(hit.face && hit.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)).y > .65) : hit.object.userData.reflective_floor && hit.point.y < .02)) {
        // Include the recessed grout at -5 cm; it belongs to the same walkable
        // floor and must not turn a visible joint into an unresponsive target.
        if (walk.moveTo(hit.point)) {
          // Display the reachable endpoint, including the visitor's wall clearance.
          const target = walk.destination()!;
          target.y = config.eyeHeight === undefined ? .018 : target.y - config.eyeHeight + .018;
          walkMarker.position.copy(target);
          host.dataset.target = target.toArray().map(v => v.toFixed(3)).join(',');
        }
        schedule();
      }
    };
    const lost = (event: Event) => { event.preventDefault(); pause(true); onError(); };
    const blur = () => { walk.setEnabled(false); if (!paused && !director?.active() && mode === 'walk' && model) walk.setEnabled(true); schedule(); };
    const visibility = () => { if (document.hidden) director?.pause(true); blur(); if (!document.hidden) schedule(); };
    const windowBlur = () => { director?.pause(true); blur(); };
    const interrupt = (event: Event) => {
      if (!director?.active()) return;
      if (event instanceof KeyboardEvent && !['Escape','w','a','s','d','q','e','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return;
      director.stop();
    };
    // Pointer look and pinch mutate camera state inside the shared controller.
    const drag = (e: PointerEvent) => {
      if (e.buttons || e.pointerType === 'touch' || canvas.classList.contains('is-looking')) {
        dragging = true;
        schedule();
      }
    };
    canvas.addEventListener('pointermove', drag); canvas.addEventListener('click', click);
    canvas.addEventListener('pointerup', click);
    canvas.addEventListener('pointercancel', blur); canvas.addEventListener('blur', blur);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('pointerdown', interrupt, true); canvas.addEventListener('keydown', interrupt, true); canvas.addEventListener('wheel', interrupt, {capture:true,passive:true});
    motion.addEventListener('change', schedule);
    window.addEventListener('blur', windowBlur); document.addEventListener('visibilitychange', visibility);
    loading
      .then(async gltf => {
        const maps = await probes;
        if (disposed || gltf.failed) {
          maps?.forEach(t => t.dispose());
          disposeModel(gltf.scene);
          if (!disposed) onError();
          return;
        }
        onProgress?.(87);
        // Keep the new root private until setup is complete. A resize or hover
        // during preparation must never reveal an empty, half-lit gallery.
        const root = gltf.scene;
        const textures = new Set<THREE.Texture>();
        const materials = new Set<THREE.Material>(), artworkMaterials = new Set<THREE.Material>();
        root.traverse(object => {
          // glTF multi-material nodes become Groups with untagged child meshes.
          object.userData.artwork_id ??= object.parent?.userData.artwork_id;
          object.userData.walk_surface ??= object.parent?.userData.walk_surface;
          object.userData.baked_diffuse ??= object.parent?.userData.baked_diffuse;
          if (!(object instanceof THREE.Mesh)) return;
          if (!config.architecture && object.userData.baked_diffuse && !Array.isArray(object.material))
            object.material = bakedSurface(object.material);
          if (forestSky) {
            object.updateMatrix(); object.matrixAutoUpdate = false;
            if (object instanceof THREE.InstancedMesh && !object.userData.walk_surface)
              object.raycast = () => {};
          }
          for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
            materials.add(material);
            if (object.userData.artwork_id) artworkMaterials.add(material);
          }
        });
        materials.forEach(material => {
          // Set samplers before the reflection probe uploads textures. Changing
          // anisotropy afterwards needs a texture re-upload; raster adaptation
          // should never repeatedly re-upload the house's large material set.
          Object.values(material).forEach(value => {
            if (!(value instanceof THREE.Texture)) return;
            // Each sampler variant on the same UV1 atlas would cause Three
            // to allocate another GPU texture, including for the night swap.
            // Thin, overlapping leaf cards already have mip-filtered alpha.
            // Reserve the high tap count for grazing views of tiled surfaces.
            value.anisotropy = Math.min(forestSky ? material.alphaTest > 0 ? 2 : mobile ? 4 :
              value.channel === 0 && material.userData.forest_surface_tile_m ? 12 : 6 : config.sculpture ? 8 : 16,
              renderer.capabilities.getMaxAnisotropy());
            textures.add(value);
          });
          if (config.architecture && material instanceof THREE.MeshStandardMaterial) {
            installForestIrradiance(material);
            if (forestSky) { installForestFoliage(material); prepareGlazing(material); }
          }
          // Cut roofs, glazing and coves together; retain full-height sculptures.
          if (!config.architecture && (!config.sculpture || !artworkMaterials.has(material))) installOverviewCutaway(material, overview, config.sculpture ? 1 : undefined);
        });
        // Both v9 manifests share the compact twenty-chart lighting layout.
        if (forestSky) forestNight = createForestNight([...materials].filter((m): m is THREE.MeshStandardMaterial => m instanceof THREE.MeshStandardMaterial), true);
        // Upload off-camera surfaces before the first turn. Yield between
        // batches so that even a large texture set can paint progress.
        let slice = performance.now(), uploaded = 0;
        for (const texture of textures) {
          renderer.initTexture(texture);
          uploaded++;
          if (performance.now() - slice > 20) {
            onProgress?.(87 + Math.floor(5 * uploaded / textures.size));
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            if (disposed) { maps?.forEach(t => t.dispose()); disposeModel(root); return; }
            slice = performance.now();
          }
        }
        model = root;
        scene.add(model);
        onProgress?.(93);
        if (maps) {
          const generator = new THREE.PMREMGenerator(renderer);
          try {
            maps.forEach((map, i) => {
              const target = generator.fromEquirectangular(map);
              if (forestSky) environments.set(i === 1, target);
              else galleries.push(target);
            });
          } finally { maps.forEach(t => t.dispose()); generator.dispose(); }
        }
        if (config.architecture) {
          renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
          model.traverse(o=>{if(o instanceof THREE.Mesh){
            const ms=Array.isArray(o.material)?o.material:[o.material];
            // Draw opaque architecture before cutout leaves for early depth rejection.
            if (ms.some(m=>m.alphaTest>0)) o.renderOrder=2;
            else if (ms.some(m=>m.name.startsWith('Beech leaf'))) o.renderOrder=1;
            o.castShadow=!ms.some(m=>m.transparent || m.name==='Woodland ridge');
            // Baked diffuse is independent of the sun. Shadow live specular
            // as well, so highlights cannot shine through a roof or wall.
            o.receiveShadow=true;
            if(config.id==='forest-fold-house')prepareForestWater(o);
          }});
          architecturalSky=new THREE.HemisphereLight('#e4edf1','#333b28',.85);scene.add(architecturalSky);
          // Same source direction as the Blender afternoon: Z-up to Y-up.
          architecturalSun = new THREE.DirectionalLight(new THREE.Color(1,.86,.68),3);architecturalSun.position.set(-14,15,16);
          architecturalSun.castShadow=true;architecturalSun.shadow.mapSize.set(compact?2048:4096,compact?2048:4096);architecturalSun.shadow.camera.left=-24;architecturalSun.shadow.camera.right=24;architecturalSun.shadow.camera.top=24;architecturalSun.shadow.camera.bottom=-24;architecturalSun.shadow.camera.far=100;architecturalSun.shadow.normalBias=.012;architecturalSun.shadow.radius=1.6;scene.add(architecturalSun);
          architecturalSun.shadow.camera.updateProjectionMatrix();
          // Static house/woodland: render this detailed map once, not on each
          // walking frame. Camera movement does not change sun-space shadows.
          renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
          // Use a single local capture if the offline Cycles probes are unavailable.
          if (!maps) environments.set(false,captureEnvironment(compact?128:256,[0,3,4]));
          scene.environment=environments.get(false)!.texture;
          const shape=new THREE.Shape([[-1.1,-6.8],[6.9,-6.8],[8.5,-5.4],[8.5,-1.6],[3,-1.6],[3,0],[.4,0],[.4,-3.8],[-1.1,-3.8]].map(([x,y])=>new THREE.Vector2(x,y)));
          reflection=createFloorReflection(compact,{geometry:new THREE.ShapeGeometry(shape),center:new THREE.Vector3(0,-.176,0),seamless:true,water:config.id==='forest-fold-house'});
        } else if (config.sculpture) {
          if (!galleries.length) {
            const hidden: THREE.Mesh[] = [];
            model.traverse(o => { if (o instanceof THREE.Mesh && o.userData.artwork_id) { o.visible = false; hidden.push(o); } });
            galleries.push(captureEnvironment(128,[0,2.6,0]));
            hidden.forEach(o => { o.visible = true; });
          }
          scene.environment = galleries[0].texture;
          model.traverse(o => {
            if (!(o instanceof THREE.Mesh) || !o.userData.artwork_id) return;
            const room = o.userData.artwork_id === 'S05' ? 2 : o.userData.artwork_id === 'S04' ? 1 : 0;
            if (galleries[room]) for (const m of Array.isArray(o.material) ? o.material : [o.material])
              if (m instanceof THREE.MeshStandardMaterial) m.envMap = galleries[room].texture;
          });
          // One broad skylight and a cooler edge instead of three nearly
          // coincident overhead lights flattening all five sculptures.
          scene.add(new THREE.HemisphereLight('#eef4ff','#ad927b',1.45));
          const key = new THREE.DirectionalLight('#ffecd0',2.45), rim = new THREE.DirectionalLight('#d5e7ff',1.15);
          key.position.set(-4,7,3); rim.position.set(4,4,-5);
          scene.add(key, rim);
          const positions:number[]=[];model.updateMatrixWorld(true);
          model.traverse(object=>{if(!(object instanceof THREE.Mesh) || !object.userData.reflective_floor)return;
            const p=object.geometry.attributes.position,idx=object.geometry.index;
            for(let i=0;i<(idx?.count??p.count);i+=3){const vs=[0,1,2].map(j=>new THREE.Vector3().fromBufferAttribute(p,idx?idx.getX(i+j):i+j).applyMatrix4(object.matrixWorld));
              if(vs.every(v=>Math.abs(v.y)<.001)) for(const v of vs)positions.push(v.x,-v.z,0);
            }
          });
          const floor=new THREE.BufferGeometry();floor.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));floor.computeVertexNormals();
          reflection=createFloorReflection(compact,{geometry:floor,center:new THREE.Vector3(0,.002,0),seamless:true});
          if(gltf.animations.length){mixer=new THREE.AnimationMixer(model);gltf.animations.forEach(clip=>mixer!.clipAction(clip).play());}
        } else reflection = createFloorReflection(compact);
        if (reflection) scene.add(reflection);
        if (forestSky && reflection) {
          reflection.renderOrder = -1;
          disposePondOcclusion = installForestPondOcclusion(reflection, gl, camera, () => reusePond, () => settled);
          mirrors = createForestMirrors(compact,camera,reflection);
          scene.add(...mirrors.mirrors);
        }
        quality(false);
        if (config.sculpture) {
          // Prime refraction and the animated object shaders before entry.
          for (const room of config.rooms.slice(1)) {
            const warm = camera.clone();
            warm.position.fromArray(room.start);
            warm.lookAt(new THREE.Vector3().fromArray(room.look!));
            renderer.render(scene, warm);
          }
        }
        if (forestSky) {
          // First pond view otherwise links/uploads on the visitor's first turn
          // toward the courtyard. Warm the real reflection while still loading.
          const warmCamera = camera.clone();
          if (startInFlight) applyFlight(warmCamera, ENTRY_FLIGHTS[config.id], 0);
          else {
            warmCamera.position.fromArray(config.rooms[4].start);
            warmCamera.lookAt(2, 0, 3);
          }
          warmCamera.updateMatrixWorld();
          renderer.render(scene, warmCamera);
        }
        walk.setEnabled(true); schedule();
      }).catch(() => { if (!disposed) onError(); });
    return () => {
      disposed = true; abort.abort(); cancelAnimationFrame(raf); clearTimeout(gpuTimer);
      if (gpuFence) gl.deleteSync(gpuFence);
      resize.disconnect(); controlsRef.current = null;
      canvas.removeEventListener('pointermove', drag); canvas.removeEventListener('click', click);
      canvas.removeEventListener('pointerup', click);
      canvas.removeEventListener('pointercancel', blur); canvas.removeEventListener('blur', blur);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('pointerdown', interrupt, true); canvas.removeEventListener('keydown', interrupt, true); canvas.removeEventListener('wheel', interrupt, true);
      window.removeEventListener('blur', windowBlur); document.removeEventListener('visibilitychange', visibility);
      motion.removeEventListener('change', schedule);
      mixer?.stopAllAction(); if(model)mixer?.uncacheRoot(model);galleries.forEach(target => target.dispose());
      architecturalSun?.shadow.dispose();
      environments.forEach(target => target.dispose()); forestSky?.dispose(); mirrors?.dispose(); forestNight?.dispose();
      disposePondOcclusion?.();
      walk.dispose(); orbit.dispose();
      if (model) disposeModel(model);
      walkMarker.geometry.dispose(); walkMarker.material.dispose();
      reflection?.geometry.dispose(); reflection?.dispose(); renderer.dispose(); canvas.remove();
    };
  }, [controlsRef, startInFlight, onProgress, onReady, onError, onRoom, onArtwork, onMode, onTour, onFlight, config]);
  return <div ref={mount} className="obsidian__scene" data-showcase={config.id} role="region" aria-label={`${config.title} gallery`} />;
}
