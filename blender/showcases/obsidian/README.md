# Obsidian — independent LIEUVA showcase

This is a bespoke, read-only three-room exhibition at `/#/showcase/obsidian`.
It is not a Studio template, publication, Firebase record or replacement for the
Danny reference. The homepage's Art exhibitions image and “Explore Obsidian”
action both open it. The neighboring cards open
[Sculpture Pavilion](../sculpture-pavilion/README.md) and
[Forest Fold House](../forest-fold-house/README.md).

## Source and geometry

The owner supplied `Obsidian-Three-Rooms`. `source/layout.json`, `plan.svg` and
`blender-brief.md` record the original reconstruction inputs. This README
governs the current build and delivery. The AI-generated room references are
atmosphere references, not photographs or a consistent pre-existing mesh.
Eleven original PNG artworks are retained byte-for-byte under `source/artworks`.
The source asset index records their supplied dimensions and SHA-256 values.

The closed 34 × 8 × 4.5 metre envelope contains rooms of 12, 10 and 12 metres.
Two rectangular 3 × 3.2 metre openings connect them. The entry is a closed walnut
double door. There are no windows, skylights or daylight. Each room has one
3.2 × .75 × .45 metre walnut and taupe-leather bench. Image centres, dimensions,
orientations and 20 mm bronze frames follow the supplied coordinates.

`build.py` creates the packed `obsidian.blend`, all 30 declared cameras and the
original procedural materials. Bevelled edges, independent metric micro-bump,
1 m honed limestone slabs with 2 mm joints, bronze skirting, suspended museum
tracks and separate cove/spot luminaires are real geometry. The generator never
opens or overwrites the three Studio sources.

## Render and browser boundary

Beauty masters use CPU Cycles, 12 total / 6 diffuse / 6 glossy bounces, Light Tree,
adaptive sampling, denoising and AgX. `render_views.py` renders inspection views
from the same geometry; temporary visibility changes are restored after each.

`export.py` bakes direct and indirect diffuse transport into nine atlases, keeping
all original physical shaders active until every bake completes.
`polish_lightmaps.py` applies Blender's OpenImageDenoise compositor to the raw
linear-light transport, then encodes the delivery textures without applying a
second AgX transform. It never filters the original artwork textures. The browser
uses these baked diffuse textures with a single clipped planar reflection pass
for the continuous floor. The reflected camera moves with the visitor.
A roughness kernel, grazing-angle weighting and metric joint mask soften the
stone's gloss while retaining baked contact shadows. The joint mask averages
the 2 mm seam independently over each pixel axis. Subtle polishing variation
stays anchored to world coordinates. A scissor bounds the planar pass at the
horizon plus eight pixels for filtering. It preserves the full projection,
rendering a full target when looking down. Full targets are 2048 px on desktop
with 2× MSAA and 1024 px on mobile without MSAA.

Two bounded draws calibrate the shared viewer. WebGL fences include actual GPU
completion before enabling supersampling at 36 ms or faster. Four consecutive
moving frames over 26 ms trigger the lighter pass. A stall over 150 ms counts
twice. The fallback uses at most 600,000 canvas pixels and a 512 px mirror
without MSAA. The viewer can recover full resolution after a cooldown and
sustained headroom during movement. During a film, upgrades wait for Walk
to avoid reallocating a large target mid-shot. Anisotropy stays fixed up to 16×.
Texture allocation, filtering and the underlying lighting stay intact.

The nine original 128-sample Metal Cycles atlases carry complete diffuse light
and contact shadows. A single unlit shader displays them with the same linear
emission and UVs. Reflective gloss remains a separate pass. Fixture or light
edits require a new Cycles bake. The full set uses native 4096 px floors,
2048 px architecture and 1024 px furniture. The lighter set retains 2048 px
floors and caps other maps at 1024 px. It serves mobile, Data Saver, reported
2G/3G and devices reporting at most 4 GiB. Full DPR caps at 2 with a desktop
minimum of 1.5 for thin-edge supersampling.

The poster and collection load without a GLB. The eleven collection cards use
720 px long-edge WebPs at low priority (1.39 MB total). Only the artwork dialog
requests an individual full-size derivative. Source PNGs remain intact.
Entering explicitly starts the 26-second flight after the 100% frame. Visitors
can pause, seek or exit. Reduced motion opens Walk directly. Idle and hidden
views stop rendering. Leaving disposes the viewer.

The same `firstPersonWalk.ts` controller drives Studio, public Spaces and this
showcase: 1.75 m eye height, accelerated 2.3 m/s walking with smooth braking,
Movement catches up at most 250 ms per frame using collision-checked substeps of at most 50 ms; braking and FOV easing use actual elapsed time so stalled renders do not prolong them.
WASD translation, E/↑ look up and Q/↓ look down, left/right arrow turning,
touch drag, floor-tap paths, 40–90° wheel/pinch/tap FOV and 0.5–2× session pace.
Keyboard and pointer looking preserve a floor route; manual WASD movement
replaces it. The floor marker shows accepted targets, including recessed joints.
Touch activates on pointerup, tolerates 8 px tap jitter and suppresses duplicate
compatibility clicks; drag and pinch releases cannot initiate walking. Movement
stays scoped to the canvas, focused on entry and after camera actions.
The shared `VisitorControls` supplies Walk/Overview, Reset and Artworks. The
showcase omits the help overlay at the owner’s request and presents direct
floor/drag touch navigation without an additional held-arrow pad. A
native room selector and at-least-44-pixel zoom buttons keep those actions
available on touch screens. Instrument and Manrope use the same bundled font
aliases as the rest of LIEUVA. The shared visibility-graph planner routes through the fixed
portals and around benches; collision substeps prevent tunnelling. Overview uses
OrbitControls and the existing aspect-aware camera fitting, with roof/facing-wall
cutaway, orbit/pan and zoom. Returning to Walk restores the previous pose and
preferred FOV in the same renderer. The room selector and Reset change viewpoint without
an automatic flight. Artwork dialogs, window blur and hidden pages stop movement.
Every artwork remains available without WebGL.

The Obsidian budget remains separate from Studio's editable rooms.
[`asset-manifest.json`](./asset-manifest.json) records the source checksums,
card derivatives and exact export sizes. The desktop GLB is 10.17 MB and the
mobile GLB 7.02 MB. Both have 90,660 triangles. Estimated decoded RGBA texture
storage with mipmaps is 445 MB / 147 MB respectively, before reflection
targets, framebuffers and transient decoding memory. Physical iOS/Android
performance still needs review. No reflection pass runs in Overview.

## Reproduce

From the repository root, using the installed Blender 5.2 LTS:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --python blender/showcases/obsidian/build.py -- --width 1200 --samples 80 --round r4
/Applications/Blender.app/Contents/MacOS/Blender -b blender/showcases/obsidian/obsidian.blend --python blender/showcases/obsidian/export.py -- --samples 128 --device METAL
/Applications/Blender.app/Contents/MacOS/Blender -b blender/showcases/obsidian/obsidian-runtime.blend --python blender/showcases/obsidian/polish_lightmaps.py
/Applications/Blender.app/Contents/MacOS/Blender -b blender/showcases/obsidian/obsidian.blend --python blender/showcases/obsidian/render_views.py -- --camera R1-SW --width 3840 --samples 256
/Applications/Blender.app/Contents/MacOS/Blender -b blender/showcases/obsidian/obsidian.blend --python blender/showcases/obsidian/render_views.py -- --proofs
node blender/showcases/obsidian/pack.mjs
python3 blender/showcases/obsidian/manifest.py
```

The bake defaults to 128 samples on CPU; `--device METAL` requires a supported
Apple GPU and fails explicitly if unavailable. `bake-report.json` records the
actual sampling device and count for each freshly baked atlas.

For a floor-only quality iteration, `export.py -- --reuse-architecture` reuses
the unchanged raw architecture/furniture atlases after identical UV packing.
Run `polish_lightmaps.py` afterwards to restore the denoised delivery atlases.

After polishing, run `pack.mjs` with the locked npm dependencies and cwebp
installed. It deduplicates identical Blender streams and compresses long index
streams with lossless meshopt INDICES. Before writing a smaller file it checks
that both raw and gzip sizes fall and every accessor and image decodes to the
same bytes with Three's own decoder. A rerun skips already packed GLBs. It
also produces low-priority card derivatives from the hash-checked original PNGs.
Use `--dry-run` on a fresh Blender export to check without writing.

After the beauty master finishes, run `prepare_images.py` with a Python runtime
containing Pillow, then rerun `manifest.py`. It encodes a 1920 × 1280 WebP cover
from the 3840 × 2560, 256-sample, 16-bit Cycles master and independent WebP artwork
delivery copies. The PNG originals and master are retained unchanged.

Exploratory rounds and logs belong in ignored `artifacts/obsidian`. Retain the
packed source, original artwork, final masters and lightmaps. Nothing here
deploys or mutates production data.

## Research applied

- [Blender's sampling documentation](https://docs.blender.org/manual/fi/4.5/render/cycles/render_settings/sampling.html): Light Tree, adaptive sampling, and the cost/quality distinction; sample count alone does not repair blocked luminaires or geometry.
- [Blender's Cycles baking documentation](https://docs.blender.org/manual/de/4.5/render/cycles/baking.html): UV targets and direct/indirect diffuse transport for interactive lightmaps.
- [Blender's render passes](https://docs.blender.org/manual/en/4.5/render/layers/passes.html): keep diffuse and glossy contributions conceptually separate.
- [Reddit archviz critique](https://www.reddit.com/r/blender/comments/1d4yaml/what_could_i_improve_to_make_it_look_more/): practitioner suggestions on bevels, plausible roughness, scale and exposure. These are visual heuristics, not a measured guarantee or a replacement for render verification.

The four initial render rounds corrected a blocked cove emitter, coincident
floor surfaces, over-bright walnut and overly dense mineral veining before the
high-resolution render and lightmap bake. No online artwork, model or material
download was incorporated.
