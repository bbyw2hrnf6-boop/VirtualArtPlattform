import {round, span} from './plan.mjs';

// ADE20K labels. Only architecture and supported large solids may enter a
// plan. Mirrors, people, electronics, pictures and shelf contents are ignored.
const kinds = {7:'bed',8:'window',10:'cabinet',14:'door',15:'table',23:'sofa',33:'table',35:'cabinet',44:'cabinet',64:'table'};
const clamp = (x,lo,hi) => Math.min(hi, Math.max(lo,x));
const median = a => a.sort((a,b)=>a-b)[Math.floor(a.length/2)];
const side = 64;
function colour(indices, rgba) {
  return '#'+[0,1,2].map(channel=>median(indices.map(i=>rgba[4*i+channel])).toString(16).padStart(2,'0')).join('');
}

// Semantic regions, not individual tiles. Keep the two largest dimensions
// robust to curtains and partial occlusion, and reject peripheral slivers.
export function regions(labels) {
  const seen = new Uint8Array(labels.length), result = [];
  for(let i=0;i<labels.length;i++) {
    const kind = kinds[labels[i]];
    if(seen[i] || !kind) continue;
    const points=[i];
    seen[i]=1;
    let left=side, right=0, top=side, bottom=0;
    for(const j of points) {
      const x=j%side, y=Math.floor(j/side);
      left=Math.min(x,left);right=Math.max(x+1,right);
      top=Math.min(y,top);bottom=Math.max(y+1,bottom);
      for(const k of [j-side,j+side,x?j-1:-1,x<63?j+1:-1]) {
        if(!seen[k] && kinds[labels[k]]===kind) {points.push(k);seen[k]=1;}
      }
    }
    const w=right-left, h=bottom-top;
    if(points.length<70 || w<6 || h<6 || points.length<.28*w*h)continue;
    const edge=left===0||right===side;
    if(edge && (w<16 || kind==='door' || kind==='window' || (kind==='cabinet' && labels[i]!==35)))continue;
    if(kind==='door' && (h<23 || bottom<41 || w/h>.8))continue;
    if(kind==='window' && (h<11 || bottom<20 || top>37))continue;
    if(kind==='bed' && (h<18 || w<19 || top>42))continue;
    if(kind==='sofa' && (h<12 || w<16))continue;
    if(kind==='cabinet' && h<15)continue;
    if(kind!=='door' && kind!=='window' && bottom<38)continue;
    result.push({kind,points,left,right,top,bottom});
  }
  return result.sort((a,b)=>b.points.length-a.points.length);
}

// Only split a wide bed if a continuous dark aisle separates two light
// surfaces. Follow the seam from back to front to allow for perspective.
function bedsInRegion(item,box,rgba) {
  if(item.width<1.7)return [item];
  const w=box.right-box.left, radius=Math.max(3,Math.round(w*.12));
  const luma=i=>(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])/4;
  const start=Math.round(box.top+(box.bottom-box.top)*.34);
  let prev, count=0;
  for(let y=start;y<box.bottom;y++){
    let best=55, centre;
    for(let x=Math.ceil(box.left+w*.3);x<=box.left+w*.7;x++){
      const i=y*side+x, flank=Math.min(luma(i-radius),luma(i+radius));
      const contrast=flank-luma(i);
      if(flank>110 && contrast>best && luma(i)<85) {centre=x;best=contrast;}
    }
    if(centre!=null && (prev==null || Math.abs(centre-prev)<=3))count++;
    prev=centre;
  }
  if(count<(box.bottom-start)*.75)return [item];
  const width=round((item.width-.16)/2);
  return [-1,1].map(sign=>({...item,width,x:round(item.x+sign*(width+.16)/2)}));
}

export function semanticDetails(room,frames) {
  const furniture=[], openings=[], walls=[...room.walls];
  const beds=[], floor=[];
  for(const [wall,frame] of frames.entries()) {
    if(!frame)continue;
    const {labels,rgba}=frame;
    const spanX=span(room,wall);
    const paint=[], ceilingEdge=[], floorEdge=[];
    for(let x=0;x<side;x++){
      let t=0,b=side;
      for(let y=0;y<side;y++) {
        const i=y*side+x;
        if(labels[i]===0)paint.push(i);
        if(labels[i]===5 && y<28)t=y+1;
        if(labels[i]===3 && y>32){b=Math.min(y,b);floor.push([rgba[4*i],rgba[4*i+1],rgba[4*i+2]]);}
      }
      if(t)ceilingEdge.push(t);
      if(b<side)floorEdge.push(b);
    }
    if(paint.length>225)walls[wall]=colour(paint,rgba);
    const top=median(ceilingEdge)||5, base=median(floorEdge)||57;
    const scale=room.height/Math.max(32,base-top);
    for(const o of regions(labels)) {
      const {kind,points}=o;
      const x=round(spanX*(o.left+o.right)/(side*2));
      const size=spanX*(o.right-o.left)/side, rise=(o.bottom-o.top)*scale;
      const fit=w=>Math.min(w,x*2,(spanX-x)*2);
      if(kind==='door'||kind==='window') {
        const door=kind==='door';
        const height=round(door?clamp(rise,1.8,Math.min(room.height,2.4)):clamp(rise,.5,room.height-.15));
        const width=round(fit(door?clamp(size,.65,1.45):size));
        const y=door?height/2:round(clamp(scale*(base-(o.top+o.bottom)/2),height/2,room.height-height/2));
        openings.push({kind,wall,x,y,width,height});
      } else {
        const [width,height,depth] = {
          cabinet:[size,clamp(rise,.65,room.height-.05),.48],
          sofa:[clamp(size*.88,1.25,3.3),clamp(rise*.78,.65,1.05),.9],
          bed:[clamp(size*.78,.9,2.1),.59,2],
          table:[clamp(size,.65,2.4),.75,.8],
        }[kind];
        const item={kind,wall,x,width:round(fit(width)),height:round(height),depth:Math.min(depth,span(room,wall+1)),color:colour(points,rgba)};
        if(kind==='bed')beds.push({items:bedsInRegion(item,o,rgba),area:points.length});
        else furniture.push(item);
      }
    }
  }
  // Large beds usually appear on several walls. Retain the best-supported view.
  if(beds.length)furniture.unshift(...beds.sort((a,b)=>b.area-a.area)[0].items);
  return {walls,openings,furniture,floor:floor.length>150?'#'+[0,1,2].map(c=>median(floor.map(p=>p[c])).toString(16).padStart(2,'0')).join(''):null};
}

// Flat colour charts and drawings give meaningless classification results.
// Keep the geometric path for low-information inputs without fetching ML.
export function photographic(data) {
  const tones=new Set();
  for(let i=0;i<data.length;i+=4) {
    tones.add((data[i]<<16)+(data[i+1]<<8)+data[i+2]);
    if(tones.size>128)return true;
  }
  return false;
}

export async function understand(slots,progress,signal) {
  const worker=new Worker(new URL('./recognition.worker.mjs',import.meta.url),{type:'module'});
  const canvas=document.createElement('canvas'), frames=[];
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  try {
    for(const [i,shot] of slots.entries()) {
      if(signal.aborted)throw new Error('cancelled');
      if(shot.duplicate || shot.analysis.flags.includes('dark')){frames.push(null);continue;}
      progress(i);
      const sample=size=>{
        canvas.width=canvas.height=size;
        ctx.drawImage(shot.image,0,0,size,size);
        return ctx.getImageData(0,0,size,size).data;
      };
      canvas.width=canvas.height=64;
      ctx.imageSmoothingEnabled=false;
      ctx.drawImage(shot.image,0,0,64,64);
      if(!photographic(ctx.getImageData(0,0,64,64).data)){frames.push(null);continue;}
      const pixels=sample(512);
      const labels=await new Promise((resolve,reject)=>{
        const fail=()=>reject(new Error('Scene recognition unavailable'));
        const timer=setTimeout(cancelOnTimeout,frames.some(Boolean)?15000:30000);
        function cancelOnTimeout(){cancel();}
        const release=()=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);};
        const cancel=()=>{release();fail();};
        signal.addEventListener('abort',cancel,{once:true});
        worker.onerror=cancel;
        worker.onmessage=({data})=>{
          release();
          if(data?.length===4096)resolve(data);
          else fail();
        };
        worker.postMessage(pixels,[pixels.buffer]);
      });
      frames.push({labels,rgba:sample(64)});
    }
    if(!frames.some(Boolean))throw new Error('Insufficient photo detail');
    return frames;
  } finally {worker.terminate();canvas.width=canvas.height=1;}
}
