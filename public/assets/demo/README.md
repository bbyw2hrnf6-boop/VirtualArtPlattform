# Threshold · Danny Hirsch Arts

The interactive exhibition loads `danny-gallery-v3.glb` or `danny-gallery-mobile-v3.glb` on the low tier. The non-WebGL directory reads the seven original images from `danny-gallery-mobile.glb`. The two entry paths remain distinct.

On narrow screens the two entry buttons fill the available row or stack. Check the entry at 390 × 844 and 589 × 617. The duplicate caption stays below the choice or fades out on short screens until the visitor enters. The Share menu keeps its own layout.

The new hall retains the original scene layout, view anchors, artwork surfaces and navigation. Warm wall washes, shadowing and the new walnut fit-out are baked into material maps and vertex colors. The replacement leaves are static. The water in the annex keeps its authored animation. Walk adds a graded planar reflection that follows the camera. Overview removes the reflection and lifts the ceiling. The vertical panel behind wARTrobe is plaster and never counts as walkable ground.

`threshold-front-v3.webp` is the frontal homepage cover, entry backdrop and page metadata image. `threshold-angle-v3.webp` is the Explore Spaces cover. Both come from native 3840 × 2160 renders of the same model with the seven original artwork sources. The web scene uses adaptive resolution and a separate reflection pass. See the [rebuild instructions](../../../blender/threshold/README.md) and [rights](../../../ASSET_LICENSES.md).

## Retained source assets

`danny-gallery.glb` is the original full exhibition. `danny-gallery-mobile.glb` is the original compact derivative. `danny-emil-finale-v2.webp` and `danny-cover.webp` are the previous covers.

The mobile derivative keeps all 191 nodes, 179 node metadata records, 84 meshes, 31 materials, 12 animations, 27 colliders, 16 view anchors, seven artwork hotspots, and eight route waypoints. Geometry was simplified to roughly half the triangles. Material textures are at most 512 px, artwork textures are at most 768 px, and embedded WebP images use quality 72. Meshopt compression remains enabled and decoding uses up to two Web Workers.

Recreate it with glTF-Transform 4.4.2 by simplifying the full GLB to ratio `0.45` with error `0.003` and locked borders, resizing all textures to 768 px, resizing `black-marble-gallery`, `saddle-leather`, `dark-limestone`, and `smoked-walnut` to 512 px, recompressing WebP at quality 72 / effort 100, then applying medium-level Meshopt compression. Verify the metadata and node inventory before replacing the runtime file.

SHA-256:

- Full GLB: `2901b6c7de51612ee21e3c85e6d42bc81697c1978df707b1e9110b3b65fc7a1b`
- Mobile GLB: `8421fb83e0e74737d5be24d6d096623126cfc9e7f4faf891aa9722b3e465a4cf`
- Cover: `ed9d32cb2fcef6f3d5b39119ab3955f0222b3b3b37a02b68b2b16db8356b5c1d`
- Emil finale, desktop: `8f7f9464464856bbf344443f74e03388f68511b0c2e5a27c9ff60b4c9274e8e3`

The project-specific rights restrictions in [`ASSET_LICENSES.md`](../../../ASSET_LICENSES.md) apply to both GLBs and the derived stills.
