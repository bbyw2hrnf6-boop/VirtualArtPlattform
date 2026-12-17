import { useEffect, useRef, useState, type RefObject } from 'react';
import type { ObsidianControls } from './ObsidianScene';
import { forestRooms } from './forestRooms';
import { ShowcaseStage } from './ShowcaseStage';

const asset='/assets/showcases/forest-fold-house/';
const photographs = [
  {name:'Watercourt', file:'watercourt-hd.webp'},
  {name:'Architect’s studio', file:'studio-hd.webp'},
  {name:'House at dusk', file:'dusk-hd.webp'},
  ...forestRooms.filter(room=>room.id!=='studio').map(room=>({name:room.name,file:room.image+'.webp?v=5'})),
];

function HouseLighting({ controls }: { controls: RefObject<ObsidianControls | null> }) {
  const [night, setNight] = useState(false);
  const [lightingStatus, setLightingStatus] = useState<'idle'|'loading'|'error'>('idle');
  const changeLighting=async(value:boolean)=>{
    if(lightingStatus==='loading'||night===value)return;
    const target=controls.current;
    setLightingStatus('loading');
    try{await target?.lighting?.(value);if(controls.current===target){setNight(value);setLightingStatus('idle');}}
    catch{if(controls.current===target)setLightingStatus('error');}
  };
  return <div className="forest-house__lighting" role="group" aria-label="House lighting" aria-busy={lightingStatus==='loading'}>
    <button type="button" disabled={lightingStatus==='loading'} className={!night?'is-active':''} aria-pressed={!night} onClick={()=>void changeLighting(false)}>Day</button>
    <button type="button" disabled={lightingStatus==='loading'} className={night?'is-active':''} aria-pressed={night} onClick={()=>void changeLighting(true)}>Night</button>
    {lightingStatus!=='idle'&&<span role="status">{lightingStatus==='loading'?'Preparing lighting…':'Lighting could not load. Try again.'}</span>}
  </div>;
}

export default function ForestPage() {
  const controls = useRef<ObsidianControls | null>(null);
  useEffect(()=>{window.scrollTo({top:0,behavior:'instant'});},[]);
  useEffect(()=>{const title=document.title;document.title='Forest Fold House — LIEUVA';return()=>{document.title=title;};},[]);
  return <main className="obsidian forest-house">
    <header className="obsidian__header"><a href="#/" aria-label="LIEUVA home">LIEUVA <span>/ ARCHITECTURE</span></a><a href="#/">← Back to LIEUVA</a></header>
    <ShowcaseStage id="forest-fold-house" title="Forest Fold House" controls={controls} rooms={forestRooms}
      poster={asset + 'dusk-hd.webp'} alt="Two stone and oak wings joined by a glass bridge, overlooking a shallow woodland watercourt."
      lighting={<HouseLighting controls={controls} />}>
      <p className="obsidian__eyebrow">A LIEUVA architecture showcase</p><h1>Forest Fold<br/>House.</h1>
      <p>Two wings. One glass bridge.<br/>A small home, folded into the woodland.</p>
    </ShowcaseStage>
    <section id="forest-rooms" className="obsidian__collection" aria-labelledby="forest-heading">
      <div className="obsidian__collection-intro"><p className="obsidian__eyebrow">173.4 m² / Two levels / One bridge</p><h2 id="forest-heading">At home in<br/>the forest.</h2><p>Oak, linen and quiet stone. A planted roof above, a sheltered watercourt below. Follow the stairs from the upper entrance to the living rooms, then cross the courtyard to the water lounge.</p></div>
      <div className="forest-house__photos">{photographs.map(r=><figure key={r.file}><a href={`${asset}${r.file}`} target="_blank" rel="noreferrer"><img src={`${asset}${r.file}`} alt={`${r.name} — rendered from the Forest Fold House model`} loading="lazy" width="1920" height="1080"/></a><figcaption>{r.name}</figcaption></figure>)}</div>
      <footer><p>An individually authored architectural concept, modelled in Blender.<br/>Separate from the room templates available in Studio. Concept dimensions, not construction documents.</p><a href="#/">Back to LIEUVA ↗</a></footer>
    </section>
  </main>;
}
