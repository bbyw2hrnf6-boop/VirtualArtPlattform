import { letters } from './model.mjs';
import { point } from './plan.mjs';

// Lightweight orthographic cutaway. No GPU or texture downloads before approval.
export function preview(svg,r,items,stucco,turn) {
  svg.replaceChildren();
  const {width:w,depth:d,height:h} = r;
  const scale = Math.min(390/(w+d),240/((w+d)*.46+h));
  const project = ([x,z],y) => {
    x -= w/2; z -= d/2;
    for (let i=0;i<turn;i++) [x,z]=[z,-x];
    return [240+(x-z)*scale,160+((x+z)*.46+h/2-y)*scale];
  };
  function add(tag,attrs,label='') {
    const shape=document.createElementNS(svg.namespaceURI,tag);
    for(const [key,value] of Object.entries(attrs)) shape.setAttribute(key,value);
    shape.textContent=label;
    svg.append(shape);
  }
  function poly(points,fill,opacity=1,stroke='#171b18') {
    add('polygon',{points:points.join(' '),fill,'fill-opacity':opacity,stroke,'stroke-width':1.2,'stroke-linejoin':'round'});
  }
  function panel(wall,start,end,low,high,inset,colour,opacity) {
    const a=point(r,wall,start,inset), b=point(r,wall,end,inset);
    poly([project(a,low),project(b,low),project(b,high),project(a,high)],colour,opacity);
  }
  const walls=[0,1,2,3].map(i=>(i+turn)%4);
  const front=wall=>walls.indexOf(wall)===1 || walls.indexOf(wall)===2;
  poly(walls.map(i=>project(point(r,i,0),0)),r.floor);
  function wallFace(i) {
    const width=i%2?d:w, near=front(i);
    panel(i,0,width,0,h,0,r.walls[i],near?.075:1);
    if(stucco) panel(i,0,width,h-.13,h,.03,r.ceiling,near?.28:1);
    for(const o of [...r.openings,...r.art].filter(o=>o.wall===i)) {
      panel(i,o.x-o.width/2,o.x+o.width/2,o.y-o.height/2,o.y+o.height/2,.01,
        o.color || (o.kind==='door'?'#926848':'#ace0f9'),near?.52:1);
    }
    const [x,y]=project(point(r,i,width/2,-13/scale),near?0:h);
    add('circle',{cx:x,cy:y,r:12,fill:'#d9ff43'});
    add('text',{x,y:y+5,'text-anchor':'middle','font-size':14,'font-weight':800,fill:'#20241c'},letters[i]);
  }
  wallFace(walls[3]); wallFace(walls[0]);
  const blocks=items.map(o=>{
    const a=o.x-o.width/2,b=o.x+o.width/2;
    const corners=[[a,0],[b,0],[b,o.depth],[a,o.depth]].map(([x,z])=>point(r,o.wall,x,z));
    return {o,corners,order:corners.reduce((sum,c)=>sum+project(c,0)[1],0)};
  }).sort((a,b)=>a.order-b.order);
  for (const {o,corners} of blocks) {
    const top=corners.map(c=>project(c,o.height));
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      if(top[i][0]>top[j][0]) poly([project(corners[i],0),project(corners[j],0),top[j],top[i]],o.color);
    }
    poly(top,o.color);
    poly(top,'#fff',.22);
  }
  wallFace(walls[1]); wallFace(walls[2]);
  if(stucco) {
    const [cx,cy]=project([w/2,d/2],h);
    add('ellipse',{cx,cy,rx:scale*.4,ry:scale*.18,fill:r.ceiling,stroke:'#6f705e'});
  }
}
