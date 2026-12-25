# LIEUVA homepage contract

Current product and presentation contract, checked against the repository on 2026-12-25. For launch risks and live qualification, use [`audit/CURRENT-STATE.md`](../../../audit/CURRENT-STATE.md). For the three-world film and standalone guided visits, use the [showcase direction](../showcase/README.md).

## Product promise

LIEUVA lets people create, publish and explore walkable 3D Spaces for art, design and ideas in a browser. Creators can start with one of three Studio templates or scan a rectangular room and review the estimate before decorating it in Studio. Visitors can enter public Spaces and meet Creators. The homepage should make those actions understandable without requiring 3D expertise.

Keep the language consistent with [`PRODUCT_BRAND`](../../config/brand.ts): **LIEUVA**, “Give your work a place”, “Create a Space” and “Explore the demo”. Preserve the difference between a local draft, a published Space and an Explore listing. The controlled pilot has guest and verified-account paths; professional plans, permanent hosting and billing are not active. The [publishing contract](../../../audit/PUBLISH-UPDATE-RELEASE-GATE.md) and [current state](../../../audit/CURRENT-STATE.md) govern details that the homepage summarizes.

## Page journey

| Section | What it must communicate | Primary next step |
| --- | --- | --- |
| Studio story and poster | A creator chooses a room, brings work, shapes the setting and shares a walkable Space. The 20-second scroll/play story presents the real shared Studio scene; the poster still explains the product when that scene is delayed or unavailable. | Open the template chooser at `#/create`; do not silently create a project from the story. |
| Create a Space | The fourth choice, **Scan your room**, follows the three templates. The framing diagram illustrates the guided scan. Five guided photos capture four walls and a ceiling. A floor photo is optional. | Open `/room-lab/?from=create` in the same tab. Camera access requires a separate user action. Keep room photos in the browser. |
| Beyond the Studio | Obsidian, Sculpture Pavilion and Forest Fold House demonstrate individually authored worlds. They are read-only showcases, separate from the three Studio templates. The optional 20-second video is a montage of these worlds, not the Studio story. | Open each original showcase from its card. |
| Follow the work | Visitors can explore eligible Spaces and Creator profiles and enter the Danny reference exhibition. | Explore Spaces, Creator Hub or the reference exhibition. |
| Pilot explanation and FAQ | Guest publication, account control, visibility, review and hosting limits are explained in plain language. Bespoke projects are available on request, with the current contact route still pending. | Choose the available creation or exploration path without implying that a future plan is live. |

## Acceptance criteria for homepage changes

- A first-time visitor can distinguish **create**, **explore published work** and **enter a bespoke example**, and can reach each action from the page.
- Threshold uses the frontal render in Follow the work and the angled render in Explore Spaces. Both open the same Danny Hirsch demo. Keep the render assets in sync with the [demo delivery](../../../public/assets/demo/README.md).
- The three Studio templates and three bespoke showcases stay distinct in copy, links and imagery. A showcase must not promise Studio editing or Firebase publication.
- On the picker, show all four choices in order without horizontal scrolling. List each local scan draft once under choice 04 and reopen it by its stored project and template IDs. Starting a new scan leaves existing drafts intact.
- Copy does not turn a local save into a live publication, an Explore request into guaranteed placement, or a future paid feature into a current offer.
- The Studio story keeps a readable poster and a working Create action while WebGL loads, fails or is deferred by Data Saver. The first view shows a furnished White Cube with three works and a short explanation of browser creation and link sharing. Keep this cover after preparation until native scrolling or the optional 20-second Studio demo reveals the actual cutaway. Four selectable chapters use 500 svh on desktop and 440 svh on narrow displays, with a direct skip to the showcase introduction. Reduced motion keeps a static scene and readable steps. Its scroll animation pauses when the camera settles and resumes for user input, viewport changes and playback.
- The header and showcase invitation open the same three-world film. English captions start enabled, with a separate CC button. Video and sound load only on request. With reduced motion, both actions take visitors straight to the showcase cards. The cards also work while the player loads.
- Public search accepts names and @handles. Distinguish loading, partial results and failures from a verified empty result. The footer keeps Creator Hub reachable when the compact header hides it.
- Keyboard access, visible focus, readable mobile layouts and 44 px touch targets remain available. Review desktop and 390 × 844 layouts after visual changes.

## Where to work and verify

- Product name and shared promise: [`src/config/brand.ts`](../../config/brand.ts). Story chapters and motion: [`scrollStoryModel.ts`](./scrollStoryModel.ts), [`ScrollGalleryStory.tsx`](./ScrollGalleryStory.tsx) and [`StoryPoster.tsx`](./StoryPoster.tsx).
- Homepage sections and current pilot copy: [`ShowcaseCollection.tsx`](./ShowcaseCollection.tsx), [`PitchSections.tsx`](./PitchSections.tsx) and the `Landing` composition in [`src/App.tsx`](../../App.tsx). The three-world film behavior is specified in the [showcase direction](../showcase/README.md).
- Nearby checks: [`ScrollGalleryStory.contract.test.ts`](./ScrollGalleryStory.contract.test.ts), [`ShowcaseCollection.test.tsx`](./ShowcaseCollection.test.tsx), [`tests/browser-smoke/public-shell.spec.ts`](../../../tests/browser-smoke/public-shell.spec.ts), [`space-story.spec.ts`](../../../tests/browser-smoke/space-story.spec.ts) and [`visual-regression.spec.ts`](../../../tests/browser-smoke/visual-regression.spec.ts).

When the page's promise, section purpose, offer or entry path changes, update this contract in the same change. Update the scoped showcase, publishing or access contract if its behavior changes. Change [`audit/CURRENT-STATE.md`](../../../audit/CURRENT-STATE.md) only when the product boundary, current risk or priority changes; dated test evidence does not become a current-status claim by itself.
