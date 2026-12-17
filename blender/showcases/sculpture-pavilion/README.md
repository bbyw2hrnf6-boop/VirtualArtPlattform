# Sculpture Pavilion — independent LIEUVA showcase

`/#/showcase/sculpture-pavilion` is the homepage Sculpture & 3D showcase. Both
its preview and “Explore Sculpture Pavilion” action open the same exhibition.
It is separate from Studio templates, publications, Firebase identities and the
Danny reference. The Architecture card opens the separate
[Forest Fold House](../forest-fold-house/README.md).

## Authoring source

The owner supplied the complete Sculpture-Pavilion reference package. All 65
concept images, sculpture specifications, source prompts/index and metric plans
are retained under `source/` as original inputs. This README governs the current
build and delivery. The references are declared AI-generated; they are visual
directions, not scans or a pre-existing coherent model. The five
works here are original procedural reconstructions with real geometry.

`prepare_plan.py` reads the metric layout with Shapely. `build.py` creates the
packed Blender 5.2 source and 36 cameras: 30 specified room views, a cover and
five sculpture portraits. Blender uses X east / Y north / Z up in metres;
the glTF viewer uses `(x, z, -y)`.

The elliptical 20 × 16 × 8 m Sculpture Atrium, rounded 14 × 12 × 5 m Glass
Gallery and 24 × 10 m vaulted Kinetic Hall form an A → B → C → A circuit.
Three four-metre passages join the rooms; the entrance ends at a closed flush
door. Daylight enters through the oval rooflight, one gallery strip and five
vault slits. Six vault ribs, continuous plaster, terrazzo, one curved bench,
low plinths, object labels, warm spots and recessed perimeter lighting complete
the envelope. Floor vertices are welded before slab thickness is applied;
there must be no internal triangular slab walls or disconnected lightmap islands.
Passage ceilings and sides form welded shells, starting at the outer 300 mm
wall boundary. The touching Atrium/Gallery wall volumes are unioned before
edge finishing. Portal cuts are rectangular with small finished edge radii;
large rounded cutters, coplanar return faces and separately bevelled passage
boards must not return. `validate_shell.py` checks fourteen real surface rays
for duplicates, missing corners, height and inward-facing normals.

- **Rooted Silence:** carved ivory face, closed eyes, smooth cheek, hollow rear
  and seven branching root forms.
- **Tidal Bronze:** three twisting bronze ribbons, negative openings and patina.
- **Growth Fold:** continuous five-lobed ash shell, spiral seam and crown tips.
- **Aerial Bloom:** twelve solid glass leaves, amber core, bronze hub and three
  suspension cables. Clearance prevents visitors walking beneath the object.
- **Gentle Engine:** ash spindle, eight ribs, eight articulated legs and two
  framed leaf wings. A twelve-second loop keeps the sculpture anchored.

## Beauty and interactive rendering

The three retained room masters are native 3840 × 2160 Cycles renders at 256
samples. Four sculpture portraits are rendered with a native 4096 px long edge
at 256 samples. The approved Aerial Bloom glass portrait remains unchanged at
1200 px / 128 samples. Metal,
Light Tree, adaptive sampling, AgX, 16 total / 8 diffuse / 8 glossy / 12
transmission bounces and denoising are explicit in the source. Materials have
metric procedural grain, fine mineral relief, real edge radii and glass thickness.
The cover and directory WebPs are encodings of actual Blender renders, never
substituted concept images. Temporary inspection rounds belong in ignored artifacts.

Browser delivery is a separate approximation, not real-time Cycles. Nine diffuse
transport atlases provide the room lighting. The three architecture atlases are
now native 4096² Cycles bakes at 256 samples; approved floor and furniture
transport is retained at 96 samples. Architecture uses 32 px Extend padding and
more space between UV islands before linear-light denoising, so bright exterior
islands cannot contaminate small interior reveals. `atlas_edges.py` then filters
only the 32 px architecture-island boundary in linear light and rebuilds padding
from those filtered texels. This removes residual denoiser boundary grain without
blurring whole walls or processing artwork. A/C floor masters retain 4K maps.
Desktop revision 3 delivers architecture and floors at 2K and furniture at 1K.
Mobile caps floors at 2K and other maps at 1K. Architecture and furniture
retain authored tessellation. Sculptures
retain independent baked albedo/normal maps and PBR metallic or transmission
shaders. S01/S02/S03/S05 are rebaked at 4096² with more source geometry retained.
Desktop keeps 4K normals and delivers low-frequency colour at 2K; mobile uses
1K sculpture maps. Aerial Bloom retains its approved geometry and maps. Mesh simplification happens **before** UV packing and
baking, preserving atlas continuity. Meshopt uses 16-bit positions and UVs to retain small edge radii and 4K
texture alignment. Compression reduces transfer without
replacing the high-resolution Blender source. Never simplify a baked atlas mesh
without rebaking its changed UVs.

The bronze, glass and kinetic pieces reflect the lighting of their own rooms.
The viewer loads three local HDR panoramas in one 140,206 B `probes-v1.webp`
after explicit entry. Cycles rendered each 1024 × 512 panorama with a
192-sample ceiling and denoising in a temporary scene copy. The camera sits
inside Tidal Bronze, Aerial Bloom or Gentle Engine. All artworks are absent from
that copy to prevent baked self-reflections. Other atrium works share its probe.
If the optional panoramas cannot load, the viewer can capture the atrium locally.

`pack-probes.mjs` filters 2 × 2 pixels in linear light and stacks the 512 × 256
results in A/B/C order. Each strip runs from floor to ceiling with +X at the
horizontal centre. Opaque logarithmic RGB preserves skylights through the
browser canvas. WebP stores those codes losslessly. The packer checks decoded
bytes and radiance, and the viewer reconstructs linear half-float textures
before roughness filtering. Peak channel values of 16.23, 9.43 and 28.74 fit
the encoding without clipping. Mean radiance changed by less than 0.01% in
each room. Bump the filename before shipping a changed immutable panorama.

The floor has a separate planar reflection aligned with the exact floor mesh.
Glass and roughness remain real-time approximations. The wings and legs
retain rest-pose diffuse shadows from the Cycles bake. The
[shared viewer](../../../src/features/showcase/README.md) calibrates drawing
resolution before entry, then adapts it to sustained movement. Static views
do not initiate a quality-probing loop.

## Desktop and mobile delivery, revision 3

`sculpture-pavilion-desktop-v3.glb` uses five smaller room lighting maps
(A/B/C architecture and A/C floors). The packer filters the original Cycles
PNGs in linear light with Lanczos3 and encodes the result at JPEG quality 94
with 4:4:4 colour. Close-up floor or wall details may be softer. The other
14 embedded images, including every sculpture map, and the complete meshopt
geometry and animation stream remain byte-identical. Both devices retain
748,883 triangles, all five works and ten animation clips.

Rooted Silence gains soft occlusion on the ivory surface. The offline baker
casts 192 cosine-weighted rays per vertex against the delivered sculpture
and atrium furniture, including the plinth. Visibility fades over 57 cm and
preserves at least 35% of the diffuse base colour in deep creases. The
47,299 vertex samples use normalized RGB `COLOR_0` on the limestone alone.
The sparse flat disk beneath the roots limits fine contact detail on the
receiving surface. The packer verifies identical geometry and transforms
across devices before sharing the same 78,917-byte meshopt colour stream.

The desktop GLB shrinks from 11,061,776 to 10,484,224 bytes. Estimated
RGBA texture storage including mipmaps falls from 901.3 to 581.3 MiB.
`sculpture-pavilion-mobile-v3.glb` grows from 6,493,524 to 6,572,772 bytes
and keeps all mobile textures (149.3 MiB). These estimates exclude decode
buffers, environment probes and framebuffers. The
[original asset report](./asset-manifest.json) records the source GLBs.
Versioned filenames allow fresh delivery while retaining the originals
locally for reproducible packaging.

## Visitor behavior

Both bespoke exhibitions use the same renderer component and public Space
walking/menu primitives. Tap/click floor paths, look while walking, scoped WASD,
E/Q or vertical arrows, touch drag, pinch/wheel/tap zoom, pace, Reset and
Walk/Overview work through the existing controller. The pavilion navigation
follows the supplied metric room union with visitor clearance and object/bench
obstacles. Grid A* smooths only collision-free segments; collision substeps
prevent tunnelling. Room selection changes viewpoint without an automatic flight.
Overview cuts architecture, glazing and coves above one metre while retaining
complete sculptures, then restores the saved walk pose. Multi-material glTF
children inherit their artwork identity for both direct selection and cutaway.

Motion is confined to Gentle Engine while visiting the Kinetic Hall. Reduced
motion, Overview, artwork dialogs and hidden documents stop that animation.
The page requests a desktop/mobile model only after explicit entry. Data Saver
can keep the poster and five-object directory; failed WebGL/model loading leaves
that directory usable. These desktop/touch browser checks do not qualify real
iOS/Android GPU memory, thermal behavior or sustained frame rate.

## Reproduce

To refresh only the reflection probes, open `sculpture-pavilion.blend` in
Blender 5.2 LTS. In the Scripting workspace, open `probes.py` and run it once.
This writes three scene-linear OpenEXR files to `artifacts/forest-v9/` without
saving the Blender file. From the repository root, use Node 22 with the
build-time package `sharp@0.34.5` available to Node.

```sh
node blender/showcases/sculpture-pavilion/pack-probes.mjs
```

To rebuild the browser derivatives from the retained GLBs and Cycles
masters, use Clang, the same Node and sharp versions, and the locked
`meshoptimizer` dependency. The packer checks compressed geometry,
animation and unchanged image payloads before writing either file.

```sh
mkdir -p artifacts/pavilion-probes
clang++ -O3 -std=c++17 blender/showcases/sculpture-pavilion/ivory.cpp -o artifacts/pavilion-probes/ivory
node blender/showcases/sculpture-pavilion/pack-desktop.mjs
```

On the authoring Mac the default SDK 27 stubs were newer than Clang 21's
linker. Adding `-isysroot /Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk -mmacosx-version-min=26.0`
to the compile command selects the matching installed SDK.

For the complete rebuild, compile the tracer above and use Blender 5.2 LTS
with a Python environment containing Pillow, Shapely, NumPy and SciPy. Run from
the repository root, with one GPU job at a time on a 16 GB Mac:

```sh
python3 blender/showcases/sculpture-pavilion/prepare_plan.py
/Applications/Blender.app/Contents/MacOS/Blender -b --python-exit-code 1 --python blender/showcases/sculpture-pavilion/build.py
/Applications/Blender.app/Contents/MacOS/Blender -b blender/showcases/sculpture-pavilion/sculpture-pavilion.blend --python-exit-code 1 --python blender/showcases/sculpture-pavilion/render.py -- --cameras Cover,B-SW,C-SE --width 3840 --samples 256 --out blender/showcases/sculpture-pavilion/masters
/Applications/Blender.app/Contents/MacOS/Blender -b blender/showcases/sculpture-pavilion/sculpture-pavilion.blend --python-exit-code 1 --python blender/showcases/sculpture-pavilion/render.py -- --cameras S01-Portrait,S02-Portrait,S03-Portrait,S05-Portrait --long-edge 4096 --samples 256 --out blender/showcases/sculpture-pavilion/masters/objects
/Applications/Blender.app/Contents/MacOS/Blender -b blender/showcases/sculpture-pavilion/sculpture-pavilion.blend --python-exit-code 1 --python blender/showcases/sculpture-pavilion/export.py
/Applications/Blender.app/Contents/MacOS/Blender -b blender/showcases/sculpture-pavilion/sculpture-runtime.blend --python-exit-code 1 --python blender/showcases/sculpture-pavilion/polish.py -- --image-python /absolute/path/to/python
sh blender/showcases/sculpture-pavilion/compress.sh
node blender/showcases/sculpture-pavilion/pack-desktop.mjs
python3 blender/showcases/sculpture-pavilion/prepare_images.py
python3 blender/showcases/sculpture-pavilion/manifest.py
```

`render.py --cameras all` supports all authored inspection cameras.
Run `validate_shell.py` through Blender against the beauty source before baking.
For an architecture/sculpture refinement, `export.py -- --preserve-approved`
loads the previous runtime floor/furniture/S04 meshes with their original UVs
and textures; it records the previous runtime SHA. Follow with
`polish.py -- --architecture-only --image-python /absolute/path/to/python`.
Use `prepare_images.py --preserve-glass` to retain the approved glass portrait. A full export instead rebakes all transport.
The full export is the clean-source reconstruction path; preservation explicitly
depends on the preceding reviewed runtime file. Render/bake
reports record actual settings and times. `compress.sh` uses the pinned build-only
`@gltf-transform/cli@4.5.0` from npm; it is not a runtime dependency. Keep primary
sources, masters and bake inputs; no caches, logs, duplicate exploratory exports
or `.blend1` files belong in version control. No script deploys or changes live data.
