import { PRODUCT_BRAND } from '../../config/brand';

export function StoryPosterImage() {
  return <img className="story-cover sgs__poster" src="./assets/templates/story/field-studies.webp" alt="" fetchPriority="high" />;
}

export function StoryOpening() {
  return <>
    <p className="sgs__eyebrow">Online exhibitions</p>
    <h1>Give your work <em>a place.</em></h1>
    <p>{PRODUCT_BRAND.heroCopy}</p>
  </>;
}

/** The same exhibition and next step while the renderer loads, or with Data Saver. */
export function StoryPoster({ onOpenStudio, pending = false }: { onOpenStudio?: () => void; pending?: boolean }) {
  return <section className="story-placeholder" aria-label="Create an immersive Space">
    <StoryPosterImage />
    <div className="story-copy">
      <StoryOpening />
      <div className="story-actions">
        <a href="#/create" onClick={onOpenStudio ? (event) => { event.preventDefault(); onOpenStudio(); } : undefined}>{PRODUCT_BRAND.primaryCta} ↗</a>
        {pending ? <button className="sgs__play" disabled><span aria-hidden="true">▶</span>Studio demo · 20s</button>
          : <a href="#/demo">{PRODUCT_BRAND.secondaryCta} ↗</a>}
      </div>
    </div>
  </section>;
}
