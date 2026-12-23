// A room is a directed ring. Even positions are walls, odd positions link two
// neighbouring walls. No filename, timestamp or location data is used.
export const lap = [0,4,1,5,2,6,3,7];
const abs = Math.abs;

function tone(image, start, end) {
  // Cluster colours in chromaticity and lightness. Prefer the larger painted
  // regions over individual bright windows, dark objects and strong shadows.
  const bins = new Map();
  let best;
  const {width:w, height:h, data} = image;
  for (let j=0;j<20;j++) for (let i=0;i<32;i++) {
    const x = Math.floor(w*(start+(end-start)*(i+.5)/32));
    const y = Math.floor(h*(.29+.40*j/20));
    const p = 4*(y*w+x);
    const r=data[p],g=data[p+1],b=data[p+2], light=(r+g+b)/3;
    const u = (r-g)*180/(light+35), v = (b-g)*180/(light+35);
    const key = (Math.round(u/15)*100+Math.round(v/15))*20+Math.floor(light/64);
    const bin = bins.get(key) || {u:0,v:0,light:0,n:0,score:0};
    bin.u+=u; bin.v+=v; bin.light+=light; bin.n++;
    bin.score+=light>239 || light<37 ? .34 : 1;
    bins.set(key,bin);
    if (!best || bin.score>best.score) best=bin;
  }
  return [best.u/best.n,best.v/best.n,best.light/best.n];
}

export function paintSignature(image, seam=.5) {
  const x = Math.max(.18,Math.min(.82,seam));
  return { wall:tone(image,.17,.83), left:tone(image,.06,x-.035), right:tone(image,x+.035,.94),
    start:tone(image,.005,.065), end:tone(image,.935,.995) };
}
function distance(a,b) {
  return Math.hypot(a[0]-b[0],a[1]-b[1],.22*(a[2]-b[2]));
}

// The same neutral wall colour on every side says nothing about adjacency.
// Only contribute the advantage over the next plausible wall.
function paintedLink(views,i,j,part) {
  const t = views[i].tones[part];
  const d = distance(t,views[j].tones.wall);
  let rival=Infinity;
  for(let k=0;k<views.length;k++) {
    if(k===i || k===j || views[k].outline.corner>.6) continue;
    rival=Math.min(rival,distance(t,views[k].tones.wall));
  }
  if(!Number.isFinite(rival))return 0;
  return Math.exp(-d/20) * Math.max(0, Math.min(1,(rival-d)/14));
}

export function arrange(views, matches) {
  const count=views.length;
  if (!count) return { order:Array(8).fill(-1), reliable:false };
  if(count>8) throw new RangeError('Room Lab supports eight views.');
  const likelyCorners=views.filter(v=>v.outline.corner>.6 && v.outline.corner>v.outline.front).length;
  const walls=Math.max(Math.ceil(count/2), Math.min(4,count-likelyCorners));
  const types=views.map(v=>v.outline.front-v.outline.corner);
  const links=views.map((v,i)=>views.map((other,j)=>{
    if(i===j || v.duplicate || other.duplicate) return [0,0,0];
    const visual=matches[i][j]*2.5;
    return [
      visual+paintedLink(views,j,i,'left'),
      visual+paintedLink(views,i,j,'right'),
      visual+.42*(paintedLink(views,j,i,'start')+paintedLink(views,i,j,'end')),
    ];
  }));
  const ring=Array(8).fill(-1);
  let first=-Infinity, second=-Infinity, best, support=0, bestVisual=-Infinity;
  function assess(score){
    let evidence=0, prior=0;
    for(let k=0;k<8;k++){
      const a=ring[k];
      if(a<0)continue;
      let b=ring[(k+1)%8], type=k%2;
      if(b<0 && type===0){b=ring[(k+2)%8];type=2;}
      if(b<0) continue;
      const link=links[a][b][type];
      score+=link;
      if(link>.26)evidence++;
      if(b===a+1) prior+=.07;
    }
    // A weak clockwise prior breaks ties for a continuous sweep, but cannot
    // manufacture confidence. With no visual clues, preserve capture order.
    const visual=score;
    score+=prior;
    if(score>first) {
      second=Math.max(second,bestVisual); bestVisual=visual; first=score; support=evidence;
      best=ring.slice();
    } else if(visual>second) second=visual;
  }
  function search(k,used,need,diagonals,score){
    if(k===8){assess(score);return;}
    const corner=k%2;
    const remaining=corner ? diagonals : need;
    const positions=4-Math.floor(k/2);
    // Anchor the earliest detected wall as front. The true compass direction
    // is unknowable and rotating the whole room must not count as a rival.
    if(k && positions>remaining){
      ring[k]=-1;search(k+1,used,need,diagonals,score);
    }
    if(!remaining)return;
    for(let i=0;i<count;i++){
      if((used&(1<<i)) || (!corner && k && i<ring[0]))continue;
      ring[k]=i;
      search(k+1,used|(1<<i),need-1+corner,diagonals-corner,score+(corner?-1:1)*1.55*types[i]);
    }
    ring[k]=-1;
  }
  search(0,0,walls,count-walls,0);
  const order=Array(8).fill(-1);
  best.forEach((v,k)=>{order[lap[k]]=v;});
  const distinct = !views.some(v=>v.duplicate);
  const margin=bestVisual-second;
  const reliable = distinct && walls===4 && support>=Math.ceil(count*.6) &&
    margin>.5 && (best.every((a,k)=>a<0 || abs(types[a])>.15 || k%2===1) || support>=count-1);
  return {order, reliable, support, margin};
}
