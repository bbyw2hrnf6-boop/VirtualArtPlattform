import { problem, furnitureProblem, round, span } from './plan.mjs';

// Indices follow the viewer clockwise. A is the starting position, facing B.
export const letters = ['B','D','A','C'];
export const opening = kind => kind === 'window' || kind === 'door';
export function modelProblem(room,items) {
  return problem(room) || furnitureProblem(room,items);
}

// Apply each candidate independently. One bad guess must never invalidate a scan.
export function suggestions(room, detected) {
  const result = {...room, openings:[]}, furniture = [];
  for (const item of detected.openings) {
    const next = {...result, openings:[...result.openings,item]};
    if (!problem(next)) result.openings.push(item);
  }
  for (const item of detected.furniture)
    if (!modelProblem(result,[...furniture,item])) furniture.push(item);
  return {openings:result.openings,furniture};
}

export function fitDetail(item, before, after) {
  const ratio = span(after,item.wall) / span(before,item.wall);
  const vertical = after.height / before.height;
  const height = round(item.height*vertical);
  const width = round(item.width*ratio);
  const x = Math.max(width/2,Math.min(span(after,item.wall)-width/2,round(item.x*ratio)));
  return {...item,x,width,height,...(opening(item.kind) ? {
    y: item.kind==='door' ? height/2 : Math.max(height/2,Math.min(after.height-height/2,round(item.y*vertical)))
  } : {depth:Math.min(item.depth,span(after,item.wall+1))})};
}

// Try the centre first, then the closest gap at eye level. Use the same
// overlap checks here and at commit, including the actual furniture depth.
export function artPosition(room, furniture, wall, width, height, otherWalls) {
  const y=round(Math.min(room.height-height/2,1.45));
  for (let i=0;i<(otherWalls?4:1);i++) {
    const face=(wall+i)%4, middle=span(room,face)/2;
    const offsets=[0];
    for (let k=1;k<=Math.ceil((middle-width/2)*10);k++) offsets.push(k/10,-k/10);
    for (const offset of offsets) {
      const x=round(Math.max(width/2,Math.min(span(room,face)-width/2,middle+offset)));
      const piece={wall:face,x,y,width,height,color:'#808080'};
      if (!modelProblem({...room,art:[...room.art,piece]},furniture)) return {wall:face,x,y};
    }
  }
  return null;
}
