# Studio and visitor scope

Read this for the shared Three.js scene, Studio editor, placement, Walk or template work.

- Room Lab opens through the saved Studio exit. Keep the optional `/room-lab/` entry independent from Studio drafts and publication. Room photos, artwork images and measurement text stay in the tab. Request video only on a user gesture and release tracks when the session ends or the page is hidden. Keep wall selection and marking optional. Guided scans map A→B, B→A, C→D and D→C to indices 0, 2, 1 and 3. Treat the fifth view as the ceiling. Check the editable estimate before loading 3D. Keep furniture removable independently of the shell, art and trim. Read older v1 plans and validate v2 furniture boxes, finish identifiers and trim in the browser, callable and Blender companion. Only an explicit download or private profile save may persist the versioned measurements, colours and placements. My Spaces and the Hub open these plans for the verified owner only. Keep Studio finish maps lazy and preserve the shell on artwork changes. Match `room-lab/plan.mjs` to `functions/src/roomPlans.ts` and `blender/room-lab/lab.py`. Test with synthetic data or public demo images.
- Do not recreate the renderer, PMREM environment, controls or complete scene for selection, transform or mode changes.
- `scene/roomFinishes.ts` owns the metric wall, floor and custom ceiling profiles for Studio and published visits. Mount, edit, undo and restore use the same selected maps. Preserve UV1 for Blender AO. Keep finish edits independent of geometry, controls and placement.
- Room lighting uses one shared pair of half-float area-light lookups. After a Three.js upgrade, regenerate with `node scripts/pack-room-lighting.mjs`, update the revisioned URL and rerun the light data and room probe tests. Projected floor reflections reuse the existing room capture on balanced and high tiers.
- One placement validator remains authoritative for click, drag, sliders, auto-arrange, restore and publication. Reject invalid geometry transactionally.
- For new or moved objects check both the stored footprint convention and the rendered Three.js Y rotation against walls and neighbours. Keep existing poses readable on restore, appearance edits and publication.
- Fit the directional shadow camera to the room in light space. Keep the shadow budget of the current quality tier when rebuilding fixtures. An open mobile tool sheet should leave the Arrange camera framed in the visible area.
- Preserve draft recovery, undo/redo, visible local-vs-live state, reduced motion, keyboard focus, touch access and non-WebGL artwork access.
- Threshold uses the [revisioned demo models](../../../public/assets/demo/README.md). Preserve their baked unlit maps and linear vertex colors. The vertical wARTrobe panel cannot be a floor target. Keep the planar reflection on the horizontal stone in Walk, disable it in Overview and refresh it after context restoration.
- Public Space entry offers **Enter 3D** and **View works** as equal paths; choosing works does not create a WebGL scene. Renderer failure opens the complete directory.
- On WebGL context loss, suspend scene motion and interaction while retaining the mounted visitor runtime. Keep the directory open until a post-restore frame is confirmed; a failed recovery stays on the artwork path without an automatic retry loop.
- Movement targets must be reachable using the existing collider/navigation data. Keep Arrange and Walk session state distinct from persisted artwork data.
- Run `npm run check`; add browser smoke and desktop/mobile visual review for scene or UI behavior.

## Studio and Creator Hub hand-off

- Studio creates and updates the Space. My Spaces manages access and placements. The Hub is the only composer. A publication never sends a Hub post automatically.
- A signed-in owner can open the selected Space in the Hub after publication. A discussion return accepts only a validated post ID and stays on the Hub route. Confirm the local save before leaving a modified draft.
- A confirmed revision and a device save have independent outcomes. Keep the online link and audience visible if the local save fails. Retry only the local copy. Before an update check that the room, owner, revision, audience and placement selections still match the review.
- Preserve visibility and placement locks on copies. Selecting a wall changes the view. Explicit moves use the placement validator. Cancel, pinch, capture loss and blur restore the draft pose without committing a move.
