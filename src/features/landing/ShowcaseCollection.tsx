import { lazy, Suspense } from "react";
import { useReducedMotion } from "../showcase/useReducedMotion";

const ThreeWorldStory = lazy(() =>
  import("./ImmediateLandingSections").then(({ ThreeWorldStory }) => ({ default: ThreeWorldStory })),
);

function visitWorlds() {
  const film = document.getElementById("three-worlds");
  const target = film?.dataset.motion === "full" ? film : document.querySelector<HTMLElement>(".showcase-card__media");
  target?.scrollIntoView({ behavior: "instant" });
  target?.focus({ preventScroll: true });
  film?.querySelector<HTMLButtonElement>("[data-film-play]")?.click();
}

export function ThreeWorldsButton({ header = false }: { header?: boolean }) {
  const reduced = useReducedMotion();
  const label = reduced ? "Explore showcases" : header ? "Watch the film" : "Watch three worlds · 20 sec";
  return (
    <button type="button" className={header ? "site-header__film" : undefined} onClick={visitWorlds} aria-label={label}>
      <span>{label} ↓</span>
      {header && <span className="site-header__film-compact" aria-hidden="true">{reduced ? "Tours" : "Film"}</span>}
    </button>
  );
}

type ShowcaseItem = {
  id: "art-exhibitions" | "sculpture-3d" | "architecture";
  meta: string;
  title: string;
  description: string;
  sceneHref: string;
  sceneName: string;
  cover: string;
  alt: string;
};

const SHOWCASES: readonly ShowcaseItem[] = [
  {
    id: "art-exhibitions",
    sceneHref: "#/showcase/obsidian",
    sceneName: "Obsidian", cover: "/assets/showcases/obsidian/cover.webp",
    alt: "Obsidian: three connected galleries in walnut, stone and warm light",
    meta: "01 / Art & culture",
    title: "Art exhibitions",
    description: "Walk through three galleries of walnut, stone and warm light.",
  },
  {
    id: "sculpture-3d",
    sceneHref: "#/showcase/sculpture-pavilion", sceneName: "Sculpture Pavilion",
    cover: "/assets/showcases/sculpture-pavilion/cover.webp?v=2",
    alt: "Sculpture Pavilion: original sculptural forms beneath an elliptical skylight",
    meta: "02 / Objects & form",
    title: "Sculpture & 3D",
    description: "See five sculptures from every angle beneath a curved skylight.",
  },
  {
    id: "architecture",
    sceneHref: "#/showcase/forest-fold-house", sceneName: "Forest Fold House",
    cover: "/assets/showcases/forest-fold-house/dusk-hd.webp",
    alt: "Forest Fold House: two planted stone wings and one glass bridge above a woodland watercourt",
    meta: "03 / Spaces & living",
    title: "Architecture",
    description: "Cross a glass bridge between two wings of a woodland home.",
  },
] as const;

export function ShowcaseCollection() {
  return (
    <section className="showcase-collection" aria-labelledby="showcase-collection-title">
      <header className="showcase-collection__intro">
        <p className="eyebrow">Beyond the Studio</p>
        <h2 id="showcase-collection-title">
          <span>See what’s possible.</span>
          <em>Art. Objects. Architecture.</em>
        </h2>
        <div className="showcase-collection__invitation">
          <p>Enter Obsidian, Sculpture Pavilion and Forest Fold House. Each was made to explore at your own pace.</p>
          <ThreeWorldsButton />
        </div>
      </header>

      <Suspense fallback={null}><ThreeWorldStory /></Suspense>

      <div className="showcase-collection__grid">
        {SHOWCASES.map((showcase) => {
          const actionLabel = `Explore ${showcase.sceneName}`;
          return <article className="showcase-card" key={showcase.id}>
            <a className="showcase-card__media" href={showcase.sceneHref} aria-label={`Enter ${showcase.sceneName}`}>
              <img src={showcase.cover} alt={showcase.alt} loading="lazy" decoding="async" />
              <span className="showcase-card__status" aria-hidden="true">↗</span>
            </a>
            <p className="showcase-card__meta">{showcase.meta}</p>
            <h3>{showcase.title}</h3>
            <p className="showcase-card__description">{showcase.description}</p>
            <a
              className="showcase-card__action"
              href={showcase.sceneHref}
              aria-label={`${actionLabel}: ${showcase.title}`}
            >
              {actionLabel}
            </a>
          </article>;
        })}
      </div>

      <aside className="bespoke-projects" id="bespoke-projects" aria-labelledby="bespoke-projects-title">
        <div className="bespoke-projects__copy">
          <p className="eyebrow">Custom 3D experiences</p>
          <h3 id="bespoke-projects-title">From real rooms to digital worlds.</h3>
          <p>From a room scan, photographs or plans, I recreate galleries, interiors, homes and buildings as custom, walkable 3D experiences. Each project is built individually and available on request.</p>
        </div>
        <div className="bespoke-projects__contact">
          <span className="bespoke-projects__contact-pending">Discuss a bespoke project</span>
          <small>Contact route coming soon</small>
        </div>
      </aside>
    </section>
  );
}
