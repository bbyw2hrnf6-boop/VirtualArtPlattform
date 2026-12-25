# LIEUVA template environments and runtime previews

White Cube, Warm Gallery (internal `nocturne`) and Grand Forum load the six `premium-v3` assets in Studio and the shared visitor renderer. Older runtime exports were removed from `public/`; their editable Blender sources and Git history remain. Sources and reproducible commands: [production README](../../../blender/production/README.md).

The three preview images below were captured by the real Studio capture function from each default sample collection in the shared visitor renderer, using Reset view at eye height in a local QA fixture. On 2026-12-17, Chrome encoded these captures directly to WebP at quality 0.91. No publication was submitted. They are actual browser renderings, not Cycles beauty images or generated UI concepts. Display URLs include `?v=studio-4` to refresh browser caches. Native 4K Cycles masters remain separate in `blender/production/v3/`; the v1 masters remain as provenance/history.

| Preview | Pixels | Bytes | SHA-256 |
| --- | --- | --- | --- |
| `white-cube-preview.webp` | 1440 × 1000 | 81,008 | `2accae6f4e3ca612a21e2793078827a529d6658d8de6c304c28cc0205404abac` |
| `nocturne-preview.webp` | 1440 × 1000 | 132,708 | `83ce8d9f4e55e2f038aa2cf797b3e0875c39cad1f0501ead0a394a92ff90cbe7` |
| `pavilion-preview.webp` | 1440 × 1000 | 104,556 | `0a1fc604693817d1fb829b5522fdb59289e62ce918230458fb00bedb0ab075a7` |

## Runtime assets

`scan-room.svg` is an original perspective diagram for the fourth creation option. The corner marks indicate how to frame the opposite wall. The diagram is independent of the three Studio previews and illustrates capture instructions.

Six self-contained GLBs ship under `premium-v3/`. Maximum texture dimensions are 1024 px desktop / 512 px mobile. Each retains exact template dimensions, 4/4/14 placement IDs, hidden colliders, navmesh, start/look and artwork/view anchors. Cosmetic meshes are batched separately from functional geometry. Geometry-only AO is in UV channel 1; editable albedo/detail uses metric UV channel 0. The current controller consumes colliders and canonical Studio surfaces, while exported navmesh/anchors remain contract evidence.

Run `npm run validate:premium` to validate the six current files. Use `npm run validate:premium:update` only when intentionally refreshing `audit/premium-glb-measurements.json`. File size is distinct from decoded texture memory. See [licenses](../../../ASSET_LICENSES.md) for project-generated geometry, existing albedo derivatives and fictional demo artwork.

## Editorial opening posters · 9 September 2026

`story/` contains two responsive captures of the actual White Cube opening camera. They are quiet homepage preparation images, not replacement templates or beauty masters. See `story/manifest.json` and `story/README.md`. No runtime GLB changed in this pass.
