# LIEUVA generated material sources

The `aura-*-v2.webp` textures were generated specifically for this project on 2 August 2026 with the built-in OpenAI image-generation tool, then resized to 1024 × 1024 and encoded as WebP at quality 84. They are base-color/albedo assets only. Do not reuse them as normal, bump, roughness, or AO maps.

The `aura-*-v3.webp` textures were generated specifically for this project on 4 August 2026 from the supplied GPT concept sheets. Each source was visually reviewed, resized to 1536 × 1536, and encoded as WebP at quality 86. They are also base-color/albedo assets only.

The three `aura-*-v4.webp` textures were generated specifically for the final material-distinction pass on 4 August 2026. They use the built-in image-generation mode, were visually reviewed, cropped where needed, resized to 1536 × 1536, and encoded as WebP. They remain base-color/albedo assets only.

The five `aura-*-v5.webp` textures were generated with the built-in image-generation mode for the realism pass on 4 August 2026, visually reviewed, upscaled to 2048 × 2048, and encoded as WebP at quality 88. They replace procedural or lower-detail plaster, limewash, microcement, and concrete surfaces.

Shared prompt frame:

> Photorealistic, seamless square PBR base-color texture for a real-time 3D gallery; perfectly orthographic top-down flat surface; neutral cross-polarized diffuse capture; no shadows, hotspot, perspective, objects, text, logo, watermark, vignette, or lighting gradient.

Material-specific requests:

- `aura-roman-travertine-v2.webp`: pale Roman travertine limestone, fine linear pores, warm ivory and light sand variation, restrained natural mineral detail.
- `aura-nero-marquina-v2.webp`: deep charcoal-black Nero Marquina with sparse crisp white calcite veins.
- `aura-american-walnut-v2.webp`: American black walnut, straight-to-gently-wavy grain, medium chocolate brown, quarter-sawn architectural veneer.
- `aura-smoked-oak-v2.webp`: smoked European oak, dark warm brown, long straight grain, occasional narrow rays, refined gallery finish.
- `aura-black-slate-v3.webp`: charcoal-black natural cleft stone, subtle mineral layering and sparse fine fissures.
- `aura-light-oak-slats-v3.webp`: narrow vertical pale-oak battens, dark acoustic gaps and restrained architectural grain.
- `aura-light-terrazzo-v3.webp`: warm-grey terrazzo with small muted mineral chips.
- `aura-black-oak-slats-v3.webp`: charcoal-black stained-oak battens with deep acoustic gaps.
- `aura-calacatta-marble-v4.webp`: white Calacatta marble with broad cool-grey and lightly taupe-edged veins that stay legible from the gallery camera, matching the visual confidence of the black marble without copying its pattern.
- `aura-golden-sandstone-v4.webp`: honey-gold sandstone with ochre and pale-sand sediment bands, pores, and clearly natural variation, designed to remain distinct from plaster and greige microcement.
- `aura-green-stone-v4.webp`: deep forest-green, olive, and charcoal natural stone with fine pale mineral seams, designed to remain distinct from concrete and black slats.
- `aura-chalk-plaster-v5.webp`: warm off-white museum plaster with fine trowel movement, tiny pores, and restrained mineral irregularity.
- `aura-clay-limewash-v5.webp`: muted terracotta limewash with layered translucent brush clouds and subtle mineral bloom.
- `aura-greige-microcement-v5.webp`: neutral greige microcement with fine aggregate, overlapping trowel arcs, and compressed mineral mottling.
- `aura-light-concrete-v5.webp`: pale cool-grey fair-face concrete with fine aggregate, sparse pinholes, and faint formwork clouds.
- `aura-graphite-concrete-v5.webp`: deep graphite concrete with dense polished mineral variation, fine aggregate, and sparse pores.

SHA-256 checksums:

```text
c24ed25deaa38f109a92a0689108e10f48a2e00e9f76e920f5a665c08dbb09e9  aura-american-walnut-v2.webp
0c6618be5e7b961e01933b38a05204ff78bf3c5d145f2ac11abd4bf8f50adad8  aura-nero-marquina-v2.webp
239a43c914af868b0eb2cfebbae6d04c769aa11acb65fa4346b2235b5380533c  aura-roman-travertine-v2.webp
1e9fb7d26038b5d0bbc91d511ee283fc08ffefc8a3b06e8cda3b26b2e5c89ff2  aura-smoked-oak-v2.webp
a3ea1507cc19f476ec4650a01a4ab4624e45a125d9ccfebfd61944e56fe0ea7f  aura-black-slate-v3.webp
56bab7787a26f3301f98d1fd133c463dc346f4653e8bc04573adf8eb2eb48314  aura-light-oak-slats-v3.webp
f1b95526700675a1baab5f250215da97c43c8e7ced3a9de0d459da248f0e544b  aura-light-terrazzo-v3.webp
16fb5295d4fa36931ab37c0df2eb0b3bbf93c03a06b7e1b2d52ea19a07611585  aura-black-oak-slats-v3.webp
2cef1f9a634df683a43293f436e9ee9dfeeaf8d23a32dbb1f4b6062f317102c2  aura-calacatta-marble-v4.webp
56626bacf476f751a836297d47576166326709699f29819696fb347b18a71a30  aura-golden-sandstone-v4.webp
51c16ab7c1735b124a1280d30d357be1141d5c9c657cdc62845261afe8535d7c  aura-green-stone-v4.webp
d3b2cdce43ad61c2bf2a961ac959c19a443a8b24be11d11ef4695e874139fb3f  aura-chalk-plaster-v5.webp
dee976fb8c30c31a04e295a66792403c8acb79c92ca803b6aa905b89b350f172  aura-clay-limewash-v5.webp
9eb63a129bf43c89e651749f0d244a001792171e031c3976597e46cbd274586f  aura-graphite-concrete-v5.webp
d6984d80c3f8410d6b57ba95e5b795d94eb7cd5d280d624ab9ab4263286ced85  aura-greige-microcement-v5.webp
6cbd53963e1ddb60d235f41b396154873eae557b56146616e189c421a202904a  aura-light-concrete-v5.webp
```


## Runtime procedural additions · 2026-09-08

`src/features/gallery/designCatalog.ts` is the Studio's visible catalogue: 16 wall and 15 floor choices. Newly authored IDs are `sage`, `ink-blue`, `dusty-rose`, `sand` (walls), and `cork`, `terracotta`, `basalt-terrazzo`, `parquet` (floors). The parquet pattern is alternating-grain basketweave, not herringbone. Existing `linen`, `travertine` and `dark-oak` choices are now visible as well.

The surfaces are produced on demand by code in `src/features/gallery/scene/roomFinishes.ts`, using a deterministic seed per material. Albedo canvases use 512 × 512 sRGB. Independent height and roughness samples share a linear 256 × 256 RG8 texture. Fine cork aggregate, tile grout, light chips in dark terrazzo and alternating wood grain distinguish the floors. One active procedural finish uses about 1.5 MiB including mipmaps. Samples are generated on demand. Replacing a surface disposes replaced texture objects while preserving the imported AO map. No raster files, external textures or extra image-generation assets were added for this pass. Native Blender beauty renders and source files are separate deliverables.

Provenance and rights: see `ASSET_LICENSES.md`. All four new wall colours and floor patterns were inspected in the actual Studio. Terracotta/parquet variation, parquet joints and dark terrazzo aggregate were softened after browser review. These checks do not establish photorealism or physical-phone performance.

## Premium-v3 material studies · 8–9 September 2026

Three original base-color studies were produced with the built-in OpenAI image-generation tool for this production round. The tool did not report a specific image-model version. Raw PNGs are **1254 × 1254**, despite the requested 2048-pixel brief. Shipping WebPs are downsampled to **1024 × 1024** with `cwebp -q 88 -resize 1024 1024`. Neither is described as a native 2K/4K capture.

Art-direction briefs below summarize the requests; they are not a verbatim prompt transcript:

- **honed-concrete:** Neutral warm-grey honed concrete, fine restrained aggregate and pores, 3 m repeat; flat orthographic diffuse illumination with no shadows, gloss, grid or perspective.
- **honed-limestone:** Ivory/greige limestone, fine fossil and sediment detail, 3 m repeat; avoid yellow marble veins, grout, lighting gradients and highlights.
- **natural-oak:** Natural European oak; eight parallel vertical staggered floorboards, restrained grain/knots, narrow joints, 2.4 m repeat; no heavy gloss or baked shadows.

Inputs were reviewed as neutral, tileable color studies. Blender and the runtime apply separate procedural height/roughness, color management and metric repeats. These images are not normal, roughness, AO or illumination maps. Concrete and limestone are packed into the v3 room sources/exports; natural oak is an editable Studio finish. Black marble and the existing ceiling materials retain their previous sources.

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `blender/production/v3/material-studies/honed-concrete.png` | 3,246,532 | `ddd27204c140813e01fc05619bafcd88f3ba28fc309662384f4245ca1b05335b` |
| `public/assets/materials/premium-v3/honed-concrete.webp` | 286,984 | `54bba3fca50e2465727b97d83074c356e6028e1334441b824533e624e9ede519` |
| `blender/production/v3/material-studies/honed-limestone.png` | 2,907,571 | `49bd103aa9a0234e5481f18009690f3ec6c6717c6ce6408c9e96e356b7252e18` |
| `public/assets/materials/premium-v3/honed-limestone.webp` | 205,972 | `32deb7eba2c5aabc0371b24ece79d2695004d56ab7af07ad93d7d2d51159d000` |
| `blender/production/v3/material-studies/natural-oak.png` | 2,119,328 | `ff224030455ce0cfd0670a3ae9d575c5c0abc355884cff33a5879a2077daa6a1` |
| `public/assets/materials/premium-v3/natural-oak.webp` | 135,560 | `3f9550bd2bd6e57e9caeab71cbdb989a56214eee849da33a23efc3af8839a4d0` |

The separate `blender/production/v3/material-library.blend` packs all three new material studies, including natural oak, with editable Principled shaders, independent procedural microstructure and metric sample planes. Rebuild with `blender/production/build_material_library.py`; it does not replace any room source or claim a measured PBR scan.

## Runtime finish refinement · 9 September 2026

The existing concrete, limestone and natural-oak albedos are retained. Floor
relief now repeats four times per albedo tile with 1.5 mm nominal bump scale
(1.2 mm oak; 3 mm slate). Roughness remains independent of albedo and AO. Natural
oak relief follows its vertical grain; all other wood formulas, including the
approved overhead finishes, retain their previous behavior. Microcement, dark
concrete, slate and terrazzo also use explicit metric floor repeats. Black marble
keeps its existing shader profile. These are artistic shader parameters, not scans.

Raster inputs load on demand and procedural previews do not add duplicate material
IDs. `blender/production/v3/story/` contains packed,
editable material closeups with byte-validated independent detail maps. Refer to
its manifests for dimensions, hashes and the differences between Blender and
Three.js. The original albedos and prior license records remain unchanged.

## Studio finish previews

`studio-finishes-v1.webp` holds 49 selection previews of 224 × 128 pixels each.
Run `node scripts/studio-swatches.mjs` from the repository root with Node 22.23+
and the libwebp command line tools. The generator samples the center of each
mapped room albedo and draws representative studies of procedural finishes,
ceiling fixtures, lighting, frames and mats. The geometric print is generated
locally. Each catalog entry has a stable tile number. The 3D surfaces continue
using their full-size textures independently of this sheet.

## Studio runtime finishes and light response · 17 December 2026

The editable room uses the same catalogue albedo on first entry, after an edit and when reopening a saved draft. This includes graphite concrete in Warm Gallery and white marble in Grand Forum. Their existing authored architecture, overhead details, UV1 occlusion atlases and Blender masters remain separate from the editable finish. UV0 on mounted editable surfaces is normalized to metres, including the 40 × 60 m Forum. The 1.6 m terracotta and 4 m parquet repeats keep the joints aligned with their relief.

The lookup data in `premium-v3/ltc-r185.bin` contains the two half-float LTC tables for Three.js area lights. The active Studio renderer shares the 64 KiB lookup across mounts. Balanced and high tiers project the existing filtered reflection probe onto the room envelope. This approximation follows camera position but cannot resolve every partition or moving artwork. The low tier uses light cards. See `ASSET_LICENSES.md` for the lookup source and rebuild instructions.
