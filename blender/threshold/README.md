# Threshold

This pipeline builds the licensed Danny Hirsch reference Space from the original full and compact GLBs in [public/assets/demo](../../public/assets/demo/README.md). Work in the repository root. Coordinates are glTF world metres, right-handed with Y up. Images use top-left UVs. Keep every output within the LIEUVA project under [the existing rights](../../ASSET_LICENSES.md).

## Rebuild the interactive room

Use the repository's Node 22 environment, Clang with C++20 and the offline image encoder Sharp 0.35.6. Supply Sharp from a local tools installation via `NODE_PATH` if needed. The project already provides Three.js and meshoptimizer. Clang requires a compatible SDK. With mixed macOS developer tools an explicit `-isysroot /Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk -mmacosx-version-min=15.0` also works.

```sh
node blender/threshold/decode.mjs
node blender/threshold/prepare.mjs
clang++ -O3 -mcpu=native -ffast-math -std=c++20 blender/threshold/render.cpp -o artifacts/threshold26/render
(cd artifacts/threshold26 && ./render bake 16)
node blender/threshold/finish.mjs
node blender/threshold/pack.mjs
node --test scripts/threshold.node-test.mjs
```

The decoder reads the fixed source layout. The bake consumes only these locally generated intermediate files. Material indices in the original GLB are part of this offline recipe. The updated fit-out and leaves use additional finish indices. Decode again whenever the source changes, then check those indices, Y-up transforms and light coordinates before baking.

The CPU tracer samples the mesh BVH for visibility, contact falloff, area shadows and glossy reflections. It combines authored spot directions with fitted washes for the cove, vertical diffusers and a narrow daylight accent. The floor uses the project's Nero Marquina finish and the plaster uses a tinted graphite texture. No concept image is embedded in the model. The seven artwork planes, their encoded images and the main annex geometry come from the published sources. The packer tags artworks as unlit, assigns the annex surface finishes and embeds its repeating Nero Marquina texture. Overhead fixtures are separated from the frame backings in both rooms so they lift with the ceiling. Static replacement leaves take the place of the old broad leaves. The original animation channels remain addressable, with the retired leaf nodes empty.

Stone, ceiling and wall colors are projected into three WebP maps. The compact model uses smaller charts. For narrow details the packer stores linear, normalized vertex colors. The web version widens the luminous bands to represent the visible diffuser on small screens. Three.js renders the camera-dependent floor reflection separately. The source models remain untouched.

## Render photographs for the page

The four camera indices correspond to the frontal, angled, detail and visitor viewpoints. For a test frame use `./render study.rgb 960 4 0` in the working directory below. Raw files contain RGB8 pixels at 16∶9. The encoder expects native 3840 × 2160 masters. The detail view is optional. Both the front and angle plates are required for the homepage.

```sh
(
  cd artifacts/threshold26
  ./render front.rgb 3840 48 0
  ./render angle.rgb 3840 48 1
  ./render detail.rgb 3840 32 2
)
node blender/threshold/plates.mjs front angle detail
npm run check
git diff --check
```

The encoder writes JPEG review masters under `artifacts/threshold26/output` and two WebP covers under `public/assets/demo`. Revise delivery URLs for subsequent production changes. Check the homepage card, Explore, entry choice, Walk and Overview on desktop and at 390 × 844. Verify all seven directory entries with WebGL unavailable and check recovery, the guided route, focus and reset. The artwork list deliberately loads its original compact source independently of the 3D runtime.
