import { detectOutline } from './outline.mjs';
import { describeView, overlap } from './features.mjs';
import { arrange, paintSignature } from './layout.mjs';
import { isDuplicate } from './measure.mjs';

export function describe(image,analysis) {
  const outline=detectOutline(image);
  return {analysis,outline,tones:paintSignature(image,outline.seam),features:describeView(image)};
}

export function matchSeries(views) {
  for(const [i,v] of views.entries())
    v.duplicate=views.some((s,j)=>j<i && isDuplicate(v.analysis,s.analysis));
  const links=views.map((v,i)=>views.map((w,j)=>i===j || v.duplicate || w.duplicate ?
    0 : overlap(v.features,w.features)));
  return arrange(views,links);
}
