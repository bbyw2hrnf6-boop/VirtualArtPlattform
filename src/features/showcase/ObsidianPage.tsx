import { useEffect, useRef, useState } from 'react';
import type { ObsidianControls } from './ObsidianScene';
import { ShowcaseStage } from './ShowcaseStage';
import obsidian from './obsidian.json';
import pavilion from './sculpture-pavilion.json';

export default function ObsidianPage({ sculpture = false }: { sculpture?: boolean }) {
  const data = sculpture ? pavilion : obsidian;
  const title = sculpture ? 'Sculpture Pavilion' : 'Obsidian';
  const id = sculpture ? 'sculpture-pavilion' : 'obsidian';
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const controls = useRef<ObsidianControls | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const current = data.artworks.find(a => a.id === selected);
  useEffect(() => {
    controls.current?.pause(Boolean(selected));
    if (selected) dialog.current?.showModal(); else dialog.current?.close();
  }, [selected]);
  return <main className="obsidian">
    <header className="obsidian__header">
      <a href="#/" aria-label="LIEUVA home">LIEUVA <span>/ SHOWCASE</span></a>
      <a href="#/">← Back to LIEUVA</a>
    </header>
    <ShowcaseStage key={id} id={id} title={title} controls={controls} rooms={data.rooms}
      poster={`/assets/showcases/${id}/cover.webp${sculpture ? "?v=2" : ""}`}
      alt={sculpture ? "Sculpture Pavilion: ivory atrium, bronze ribbons, carved stone and pale ash beneath an oval skylight." : "Obsidian: warm pools of light, botanical art, walnut portals and honed black limestone."}
      onArtwork={setSelected} artworkCount={data.artworks.length}>
      <p className="obsidian__eyebrow">A LIEUVA bespoke exhibition</p>
      <h1>{title}.</h1>
      <p>{sculpture ? "Three rooms. Five sculptural encounters." : "Three rooms. Eleven visions of nature."}<br />{sculpture ? "Stone, bronze, ash and glass. Nature in another form." : "An exhibition in light, stone and living matter."}</p>
    </ShowcaseStage>
    <section className="obsidian__collection" id="obsidian-collection" aria-labelledby="obsidian-collection-heading">
      <div className="obsidian__collection-intro"><p className="obsidian__eyebrow">The collection / {data.artworks.length} works</p><h2 id="obsidian-collection-heading">Nature, imagined.</h2><p>{sculpture ? "Five sculptures modelled in Blender from the supplied AI-generated concepts. An exploration of organic form, daylight and gentle movement." : "A journey through botanical origins, living matter and future nature. The supplied collection consists of AI-generated artworks."}</p></div>
      {data.rooms.map(r => <section key={r.id} aria-labelledby={`collection-${r.id}`}><h3 id={`collection-${r.id}`}>{r.name}</h3><div className="obsidian__art-grid">{data.artworks.filter(a => a.room === r.id).map(a => <button key={a.id} onClick={() => setSelected(a.id)}><img src={sculpture ? a.image : `/assets/showcases/obsidian/cards-v1/${a.id}.webp`} alt={a.title} width={Math.round(a.width*400)} height={Math.round(a.height*400)} loading="lazy" decoding="async" fetchPriority="low" /><span>{a.title}</span><small>{a.width.toFixed(1)} × {a.height.toFixed(1)} m · View artwork ↗</small></button>)}</div></section>)}
      <footer><p>{title} is an individually authored LIEUVA showcase.<br />This exhibition is separate from the room templates available in Studio.</p><a href="#/">Back to LIEUVA ↗</a></footer>
    </section>
    <dialog className="obsidian__art-dialog" ref={dialog} onCancel={() => setSelected(null)} onClose={() => setSelected(null)} aria-label={current?.title ?? 'Artwork'}>
      {current && <><button className="obsidian__close" onClick={() => setSelected(null)} autoFocus aria-label="Close artwork">×</button><img src={current.image} alt={current.title} /><div><p>{current.id} / {sculpture ? "3D reconstruction from an AI-generated concept" : "AI-generated artwork"}</p><h2>{current.title}</h2><p>{current.width.toFixed(1)} × {current.height.toFixed(1)} m</p></div></>}
    </dialog>
  </main>;
}
