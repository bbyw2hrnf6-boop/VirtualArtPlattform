export const WORLD_STORY_DURATION = 20;
export const WORLD_CHAPTERS = [
  {id:'obsidian',name:'Obsidian',label:'Art spaces',start:0,end:7,cover:'/assets/showcases/obsidian/cover.webp'},
  {id:'sculpture-pavilion',name:'Sculpture Pavilion',label:'Sculpture Pavilion',start:7,end:13,cover:'/assets/showcases/sculpture-pavilion/cover.webp?v=2'},
  {id:'forest-fold-house',name:'Forest Fold House',label:'Forest Fold House',start:13,end:20,cover:'/assets/showcases/forest-fold-house/dusk-hd.webp'},
] as const;
export function worldFrame(progress: number) {
  const p=Math.max(0,Math.min(1,progress)), time=p*WORLD_STORY_DURATION;
  const index=time<7?0:time<13?1:2, chapter=WORLD_CHAPTERS[index];
  const local=(time-chapter.start)/(chapter.end-chapter.start);
  return {index,local,chapter};
}
