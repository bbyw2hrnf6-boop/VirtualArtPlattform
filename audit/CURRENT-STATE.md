# LIEUVA current boundary

Use `git status`, `git log`, the GitHub workflow and `/release.json` for the actual checked-out or live revision. This file records active product boundaries and open work; it is not a release diary.

## Product now

LIEUVA provides the landing story, Explore, Creator Hub/profiles, account/access management, three-template Studio, local drafts and recovery, artwork/room editing, Arrange, Walk Preview, publication review, canonical Space sharing and the Danny reference exhibition.

Room Lab is an optional Studio experiment for rectangular rooms. Five guided photos cover opposite walls and the ceiling. An alternative series uses up to eight overlapping views. Local edge and colour analysis suggests a shell, openings, simplified wall-side furniture and decorative ceiling trim. Users can review the model, set scale and adjust or remove items before rendering with Studio materials. A single view cannot measure depth reliably. Furniture depth and plaster profiles are approximations. The browser does not perform LiDAR capture or reconstruct arbitrary objects. Only explicit saves persist dimensions, colours, finish identifiers, openings, visible furniture, ceiling trim and art placements. My Spaces and the Hub support up to 30 private plans per verified owner. Downloads work with the bundled Blender companion. Version 1 plans remain readable. Photos, art files and measurement text stay in the tab. Room Lab cannot publish a Space. The photo entry has a 21 KB gzip JS limit within 41 KB of exclusive JS overall and 6 KB CSS. Firebase, model review and Three remain deferred. Shared assets count toward the main application.

Studio hands published Spaces to My Spaces in the Creator Hub. Owners can send visitor links to public or unlisted Spaces. Sharing a Space in a post requires a public profile and a current, public, active owned revision. If the Space is withdrawn or replaced, readers lose the attached thread. Listing on the profile and in Explore remain distinct, subject to approval. Changing access never writes a feed post.

The Hub and separate on-demand account panels add 13 KiB to the aggregate JavaScript allowance and 2 KiB to aggregate CSS. Entry, individual lazy chunk, Studio asset limits and product targets remain unchanged.

Studio remains the product authoring boundary. Its templates are White Cube, Warm Gallery (`nocturne`) and Grand Forum (`pavilion`). Obsidian, Sculpture Pavilion and Forest Fold House are separate, read-only bespoke showcases: they share visitor controls and non-WebGL image fallbacks, but do not create Studio templates, Firebase publications or schema migrations.

All three bespoke showcases offer guided visits. Obsidian and Sculpture open with skippable 26/28-second flights; Forest offers a 38-second flight through real entries and stairs. The homepage offers an opt-in 20-second video montage with original sound across all three worlds and persistent Explore links. Media loads only after Play, with 1080p/720p delivery and no homepage showcase WebGL contexts. Reduced motion uses free Walk and static chapters; changing the preference unloads the film. See [showcase direction](../src/features/showcase/README.md) for camera ownership, loading and qualification boundaries.

Legacy AURA/gallery identifiers and existing publication identities remain compatible. `/spaces/{galleryId}` delivers the same existing identity; it never permits cosmetic renaming of collections, paths, keys, callable parameters, routes or GLB metadata.

## Non-negotiable quality and release boundary

- Preserve drafts, recovery, undo/redo, placement validation, reduced motion, accessibility and desktop/mobile Walk behavior.
- The shared renderer, controls and PMREM environment survive editor-only interactions. Animation and automatic motion stop for reduced-motion users.
- Public assets are production input. Source Blender files, licensed originals and final masters remain retained; diagnostics and exploratory output remain ignored.
- Main CI validates a digest-checked immutable production artifact before deployment. The four expensive bespoke GPU walkthroughs are an owner-approved advisory software-renderer job only; all other functional, security, route and dependency checks remain release-blocking.
- The detailed showcase release allowance is 448 MiB and 5,000 files, covering Forest Fold House's dual-state lighting bundle at 389 MiB with about 59 MiB headroom. This is a reviewed delivery ceiling, not permission to reduce visual quality or silently raise other budgets.

## External evidence still needed

The controlled pilot needs physical iOS Safari and Android Chrome qualification for upload, recovery, Walk, reduced motion, memory and touch comfort; deployed rule/index parity; live authenticated visibility/access checks with cleanup; operational App Check, mail, moderation and abuse handling; legal/operator approval; and production monitoring, search-console and rollback exercises.

Two known production cleanup items remain operator-owned: explicitly demote or remove the indexed QA Space `lieuva-sample-collection-pavilion-test-dad82647f0d041b8` and Creator handle `skippertestadmin`; reduce the existing Gen2 principal's project-level `roles/editor` under the procedure in `FIREBASE_SETUP.md`. Local changes do not alter live data or IAM.

## Priorities

1. Run the physical-device gate before claiming mobile performance.
2. Keep mobile orientation and artwork access ahead of additional cinematic or generative work; see [mobile direction](./MOBILE-EXPERIENCE-AND-AI-DIRECTION.md).
3. Do not add remote AI without consent, data preview, retention/cost controls, proposal review and deterministic validation.
4. Decompose dense app, renderer and Functions modules behind characterization tests.
5. Keep public assets referenced and generated outputs out of Git.
