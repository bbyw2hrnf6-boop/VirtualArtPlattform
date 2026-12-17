export function StoryPosterImage({ className }: { className?: string }) {
  return <picture className={className} aria-hidden="true">
    <source media="(max-width:700px)" srcSet="./assets/templates/story/opening-mobile.webp?v=3" />
    <img src="./assets/templates/story/opening-desktop.webp?v=3" alt="" fetchPriority="high" />
  </picture>;
}

/** Actionable room imagery while the optional cinematic renderer warms up or stays disabled. */
export function StoryPoster({ onOpenStudio }: { onOpenStudio?: () => void }) {
  return <section className="story-placeholder" aria-label="Create an immersive Space">
    <StoryPosterImage />
    <div><p>Immersive 3D presentation platform</p><h1>Give your work a place.</h1>
      <p>Choose a room. Bring your work. Share a space people can enter.</p>
      <a href="#/create" onClick={onOpenStudio ? (event) => { event.preventDefault(); onOpenStudio(); } : undefined}>Open in Studio ↗</a></div>
  </section>;
}
