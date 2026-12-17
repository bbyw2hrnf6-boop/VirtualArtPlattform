# Bespoke visitor direction

Obsidian, Sculpture Pavilion and Forest Fold House reuse `ObsidianScene` and
the normal Walk/Overview controls. They remain separate from Studio templates.
Blender masters, licensing and asset reproduction stay in the corresponding
[`blender/showcases`](../../../blender/showcases/) contracts.

## Camera and motion

- `showcaseFlights.ts`: authored Y-up camera/subject positions, timing, FOV and
  guided stops. Forest stops come from `forestRooms.ts`. Blender positions map
  `(x,y,z)` to `(x,z,-y)`; check artwork IDs before changing a gaze target.
- `cameraFlight.ts`: time-aware monotone cubic Hermite interpolation with continuous
  velocity and eased endpoints. Separate subject rails and a fixed Y-up horizon
  avoid camera roll and abrupt per-shot easing resets. Portrait widens FOV.
- `showcaseDirector.ts`: one camera owner. Guided visits use the existing
  collision/navigation graphs; film rails use the shipped doorways and stairs. Only two explicit world
  portals cross a surface. Pause freezes the clock. Film exit restores the prior walk camera; gallery flight completion
  lands at a reachable final view;
  tour exit retains a reachable position. Direct camera input cancels direction.
- All three rooms have guided visits, pause/resume, previous/next and exit.
  Reduced motion uses explicit still stops. Tab hiding/window blur pauses motion.

Each standalone showcase exposes the shared `SpaceShareMenu` with a canonical
hash-route link, native share where supported and an on-demand QR code. The
same stage toolbar targets that scene for Full screen, so share and exit-fullscreen
controls remain available while immersed. These showcase URLs are public demos,
not published Studio Spaces; do not route them through gallery IDs or ACLs.

Each poster has one entry button. **Enter the exhibition** opens Obsidian (26 s)
or Sculpture Pavilion (28 s). **Enter the house** opens Forest Fold House (38 s).
All three begin with a skippable flight after the completed progress bar and
the first flight frame. Pause, scrub, exit and replay stay available inside.
Direct camera input cancels the film. Reduced motion enters free Walk and
returns to Walk if enabled during an active or paused flight.
Forest's opening flight crosses the clearing and planted
roof, approaching the real upper entry, visiting the glass bridge/studio,
descending the U stair and crossing both ground-floor doorways before the garden
reveal. It avoids the former cuts through walls and slabs and widens interior FOV.

`landing/ThreeWorldStory.tsx` presents the **20-second Three worlds film**:
Art spaces 0–7 s (White Cube, Grand Forum and Obsidian), Sculpture Pavilion
7–13 s, Forest Fold House 13–20 s.
It is a pre-rendered montage in the visual style of the product-briefing intro,
with a warm original instrumental soundtrack and three brief English teaser lines.
It replaces the homepage's WebGL scroll journey. Its art chapter includes views of existing Studio templates and the bespoke
Obsidian gallery; its showcase card remains labelled Obsidian. It does
not change the standalone showcases or Studio story.

The header and Beyond Studio buttons start the film with sound on an explicit
click. The homepage player is an inset film card over a softened frame from the
film, with a central Play button and compact controls over the image. The former
chapter shortcut row is removed because the three showcase cards immediately
below already open the original routes, including when the film is unavailable.
A native HTML video receives its source only after Play. Desktop uses
1080p and narrow viewports use 720p; both share the exact chapter timing.
Pause/resume/replay, mute, full screen and a reversible scrubber remain available. Scrolling remains native
and does not scrub or move with the film. Playback pauses when the section leaves
the viewport, the tab becomes hidden or the window loses focus.

Reduced motion keeps a still preview and the showcase cards below, with no film
source or autoplay. Changing the preference while playing pauses and unloads
media. The film mounts no Three.js scene and downloads no showcase GLB.
Sources, shot timing, sound synthesis and encoding instructions live in
[`blender/showcases/three-world-film`](../../../blender/showcases/three-world-film/).

## Loading and quality

Only explicit entry loads the viewer and its model. `ShowcaseStage` keeps the
poster visible during transfer and image decode (0–86%), GPU texture upload,
environment filtering and warm-up views (87–99%). The last GPU fence must
complete and 100% must paint and remain readable for 100 ms before Walk or
the opening flight takes over.
A failed transfer, decode or context offers retry from the poster. Leaving
cancels the request and disposes textures, geometry and render targets.
Forest retries a stalled, interrupted or short transfer twice per file, with
25 seconds of inactivity allowed between chunks. Uncompressed buffers can
resume at the last byte received when the server supports ranges. A full
response replaces the partial copy without double-counting progress. An
exhausted texture download also blocks entry if the parser substitutes null.
The model's virtual meshopt buffers are excluded from download progress.
Compressed and chunked GLBs report their decoded byte count from the GLB header.

The Pavilion uses one offline Cycles HDR panorama per gallery. Bronze, ash,
glass and the kinetic sculpture receive their own room's reflections. A warm
key and cool rim shape live materials. Nine surfaces with complete baked
transport use an unlit pass. Refraction and the animated room are warmed before
entry. The house uses one courtyard panorama for each lighting state. The
small reflection atlases load alongside each model. Missing panoramas fall
back to local capture. M08 uses one front-facing Fresnel pass per pane.

The raster adapts to sustained slow frames and can recover after a cooldown and
sustained fast visitor-driven frames. It never renders idle frames to probe for
recovery. Texture filtering is set before the first upload and stays fixed while
raster/reflection sizes adapt. Cutout foliage uses 2× anisotropy for overlapping
leaves. Tiled scans retain up to 12×. Forest materials marked `forest_irradiance` combine
their separate baked irradiance and tiled albedo in linear space, keeping live
specular highlights without adding a second diffuse-light contribution. Original
combined bakes and other showcases retain their existing material behavior.
Forest's Day/Night control atomically swaps twenty source-matched 1K irradiance
RGBM lightmaps in lossless WebP loaded only on the first Night request; existing GPU texture allocations
are reused, while loading failure leaves the current view intact. Sky, exposure
and one cached environment per state follow the same switch. Bathroom mirrors
are bounded, viewpoint-correct passes with recursion protection and full disposal.
Their adaptive fallback retains 512 px desktop / 256 px mobile so nearby
reflections remain readable after a slow loading frame.
See the Forest source contract for bake reproduction and delivery approximations.
Forest's M09 water does not cast an opaque shadow. Its joined waterfall receives
area-weighted normals at coincident quantized positions; the flat pond normals,
positions, indices and source assets remain unchanged.
Its opaque StandardMaterial uses zero metalness and the original linear tint
multiplied by .45 once per shared material, preserving the former diffuse share.
Roughness stays at .13; this is a bounded non-transmissive browser approximation,
not physical refraction or a change to the Blender water.
Only the Forest pond uses a water Fresnel curve and mip-filtered planar target
to reduce distant foliage aliasing in its reflection. Other showcase floors
retain their original stone response and render-target filtering.
Revision 9 shares a spatially instanced woodland and building stream across
both Forest tiers. Near and distant blade contours are fixed at export. The pond can reuse one projected
capture between moving frames. Stationary views refresh visible reflections.
Night textures load four at a time and retry individual failed transfers once. The mobile
material set also serves Data Saver, reported 2G/3G connections and desktops
reporting at most 4 GiB. Downlink estimates up to 5 Mbps select it too,
unless the house poster was cached or its measured transfer was faster.
Both tiers carry a single contact atlas on UV1. Its twenty transforms follow
the Cycles lighting groups and apply in both daylight and night mode. The
first three gallery views are offline Cycles renders. For measurements see
[`blender/showcases/forest-fold-house`](../../../blender/showcases/forest-fold-house/README.md).
Both detailed scenes adapt after four consecutive frames above 26 ms.
The house's opening flight stays at the balanced resolution and holds off on
upscaling during the flight. Its compact high-density raster is capped at
DPR 1.5 and 750k pixels. High-density desktops use up to 740k pixels for the
opening flight and resume the normal 1.1M balanced budget on exit or skip.
This keeps canvas and pond target reallocation out of the approach. The
local movingFps attribute reports 20-frame windows. No measurements leave
the device. Desktop DPR is capped at 1.25, mobile at 2. Full planar targets
are 1024 px desktop and 512 px mobile. On high-density screens the house
spends the multisampling budget on raster detail instead. The Pavilion scales its refraction
buffer separately. Hovering over a still view does not schedule frames.
Input after a pause starts a fresh movement interval in first-person Walk.

Standalone flights retain their authored cameras. Only offline authoring
needs world portal keyframes. Production size ceilings are maintained in
`scripts/lib/performance-budgets.mjs`.

Direction references: [DJI Cine mode](https://repair.dji.com/help/content?customId=01700006544&lang=en&paperDocType=ARTICLE&re=US&spaceId=17)
informs gentler acceleration, braking and rotation; [Three.js curve sampling](https://threejs.org/docs/pages/Curve.html)
informs separating camera trajectory from gaze. Temporal Hermite rails preserve
the authored shot durations; guided paths instead interpolate by travelled distance.

## Verification

`showcaseDirector.test.ts` checks rail continuity, all guided stop reachability,
pause/resume, reduced motion and safe handback. `cinematic-fallback.spec.ts` keeps
the still preview, showcase links and no-eager-media/GLB behavior in the blocking
smoke suite. Homepage cases in `showcase-cinematics.spec.ts` cover sound controls,
chapter timing, reversible seeking, full screen, replay and off-screen pause without WebGL.

After building, run `npm run test:browser-cinematic` on a GPU-capable machine for
desktop/mobile visits, framing and film controls. These
new visual qualifications have a separate Playwright project; they do not extend
the four existing owner-approved advisory CI journeys. Review generated images
in ignored `artifacts/playwright-results/`. Physical mobile qualification remains
necessary before claiming device performance.
