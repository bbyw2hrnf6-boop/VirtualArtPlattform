import { Vector3 } from 'three';
import colliders from './forest-colliders.json';

export const forestBounds = { minX: -8.4, maxX: 8, minZ: -8.5, maxZ: 5.4 };
export const forestEyeHeight = 1.7;
const radius = .25;
const within = (x:number,y:number,a:number,b:number,c:number,d:number) => x>=a&&x<=c&&y>=b&&y<=d;
const rim = Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4)*radius,Math.sin(i*Math.PI/4)*radius]);

// One-metre broad phase. Include every cell touched by the expanded bounds,
// then use the exact original bounds and level for the final clearance test.
const cell = (x:number,y:number) => (Math.floor(y)+10)*32+Math.floor(x)+10;
const obstacles: (typeof colliders.obstacles)[] = [];
for(const obstacle of colliders.obstacles) {
  const [a,b,c,d]=obstacle.bounds;
  for(let y=Math.floor(b-radius);y<=d+radius;y++)
    for(let x=Math.floor(a-radius);x<=c+radius;x++)
      (obstacles[cell(x,y)]??=[]).push(obstacle);
}

/** Plan XY is east/north; browser XYZ is east/up/south. Stairs use continuous
 * tread envelopes, so camera motion does not bob across the twenty risers. */
function heightAt(x:number,y:number,previous:number,clearance:number):number {
  // Only the stairs can connect the slabs; the other slab is always outside
  // the .23 m step tolerance. NaN makes missing surfaces fail that test.
  let z=previous<1.7?0:3.4;
  if(within(x,y,-7.7,-.8,-5.5,2.7)) {
    if(y<=.2) z=1.7;
    else if(x<=-6.7) z=(2.7-y)*.68;
    else if(x>=-6.5) z=1.7+(y-.2)*.68;
    else return NaN;
  } else if(!within(x,y,-7.7,-3.7,-1.3,3.7)&&!within(x,y,3.3,-1.2,7.7,3.7)) {
    const dryRoute=z===0
      ? within(x,y,-1.6,.1,3.6,1.5)||within(x,y,-8.1,-5.15,-1.2,-3.7)
      : within(x,y,-1.6,0,3.6,1.4)||within(x,y,-5.05,3.6,-4.5,8.25);
    if(!dryRoute)return NaN;
  }
  const nearby=clearance>radius?colliders.obstacles:obstacles[cell(x,y)];
  if(nearby)for(const o of nearby) {
    const b=o.bounds;
    if(Math.abs(o.level-z)<.3&&within(x,y,b[0]-clearance,b[1]-clearance,b[2]+clearance,b[3]+clearance))return NaN;
  }
  return z;
}

export function forestHeights(x:number,y:number, clearance=radius):number[] {
  const low=heightAt(x,y,0,clearance),high=heightAt(x,y,3.4,clearance);
  return low===high?[low]:[low,high].filter(Number.isFinite);
}

function clearRim(x:number,y:number,z:number) {
  for(const offset of rim)if(!(Math.abs(heightAt(x+offset[0],y+offset[1],z,0)-z)<.23))return false;
  return true;
}
export function forestCanStand(p:Vector3) {
  const x=p.x,y=-p.z,z=p.y-forestEyeHeight;
  return Math.abs(heightAt(x,y,z,radius)-z)<.025&&clearRim(x,y,z);
}

export function createForestNavigation() {
  const surface = (x:number,y:number,previousZ:number) => {
    const z=heightAt(x,y,previousZ,radius);
    return Math.abs(z-previousZ)<.23&&clearRim(x,y,z)?z:undefined;
  };
  const clear=(a:Vector3,b:Vector3)=>{
    const n=Math.max(1,Math.ceil(a.distanceTo(b)/.065));let h=a.y-forestEyeHeight;
    for(let i=1;i<=n;i++) {
      const t=i/n;const z=surface(a.x+(b.x-a.x)*t,-a.z-(b.z-a.z)*t,h);
      if(z===undefined||Math.abs(z-(a.y+(b.y-a.y)*t-forestEyeHeight))>.13)return false;
      h=z;
    }
    return Math.abs(h-(b.y-forestEyeHeight))<.06;
  };
  const vertices:Vector3[]=[],cells:number[][]=[];
  const step=.16;const key=(x:number,y:number)=>(y+1)*105+x+1;
  for(let iy=0;iy<=86;iy++)for(let ix=0;ix<=102;ix++) {
    const x=-8.32+ix*step,y=-5.28+iy*step;
    for(const h of forestHeights(x,y))if(clearRim(x,y,h)) {
      (cells[key(ix,iy)]??=[]).push(vertices.length);
      vertices.push(new Vector3(x,h+forestEyeHeight,-y));
    }
  }
  const edges:number[][]=[];
  vertices.forEach((p,i)=>{
    const ix=Math.round((p.x+8.32)/step),iy=Math.round((-p.z+5.28)/step),ids:number[]=[];
    for(const dx of [-1,0,1])for(const dy of [-1,0,1]) {
      if(!dx&&!dy)continue;
      // Both endpoints are valid; each walkable segment is bidirectional.
      // Reuse the reverse test while keeping the original A* tie order.
      for(const j of cells[key(ix+dx,iy+dy)]??[]) {
        if(j<i?edges[j].includes(i):Math.abs(vertices[j].y-p.y)<.23&&clear(p,vertices[j]))ids.push(j);
      }
    }
    edges.push(ids);
  });
  const nearest=(p:Vector3)=>vertices.map((v,id)=>({id,d:v.distanceToSquared(p)})).filter(v=>v.d<1).sort((a,b)=>a.d-b.d).find(v=>clear(p,vertices[v.id]))?.id;
  return {
    resolve(next:Vector3,previous:Vector3) {
      let x=previous.x,y=-previous.z,h=previous.y-forestEyeHeight;
      const dx=next.x-x,dy=-next.z-y,n=Math.max(1,Math.ceil(Math.hypot(dx,dy)/.045));
      for(let i=0;i<n;i++) {
        let z=surface(x+dx/n,y+dy/n,h);
        if(z!==undefined){x+=dx/n;y+=dy/n;h=z;continue;}
        z=surface(x+dx/n,y,h);if(z!==undefined){x+=dx/n;h=z;}
        z=surface(x,y+dy/n,h);if(z!==undefined){y+=dy/n;h=z;}
      }
      next.set(x,h+forestEyeHeight,-y);return next.distanceToSquared(previous)>1e-8;
    },
    findPath(from:Vector3,to:Vector3):Vector3[]|null {
      // Floor hit includes a few millimetres of authored finish.
      const heights=forestHeights(to.x,-to.z);const h=heights.sort((a,b)=>Math.abs(a+forestEyeHeight-to.y)-Math.abs(b+forestEyeHeight-to.y))[0];
      if(h===undefined||Math.abs(h+forestEyeHeight-to.y)>.25)return null;
      const target=new Vector3(to.x,h+forestEyeHeight,to.z);
      if(!forestCanStand(target)||!forestCanStand(from))return null;
      if(clear(from,target))return [target];
      const start=nearest(from),goal=nearest(target);if(start===undefined||goal===undefined)return null;
      const open=new Set([start]),closed=new Set<number>(),cost=new Map([[start,0]]),parents=new Map<number,number>();
      while(open.size) {
        let id=-1,score=Infinity;
        for(const i of open){const f=cost.get(i)!+vertices[i].distanceTo(target);if(f<score){score=f;id=i;}}
        if(id===goal){
          const route=[target];let at=id;while(at!==start){route.unshift(vertices[at].clone());at=parents.get(at)!;}route.unshift(from.clone());
          const result:Vector3[]=[];at=0;while(at<route.length-1){let next=route.length-1;while(next>at+1&&!clear(route[at],route[next]))next--;result.push(route[next]);at=next;}return result;
        }
        open.delete(id);closed.add(id);
        for(const j of edges[id]){if(closed.has(j))continue;const c=cost.get(id)!+vertices[id].distanceTo(vertices[j]);if(c<(cost.get(j)??Infinity)){cost.set(j,c);parents.set(j,id);open.add(j);}}
      }
      return null;
    },
  };
}
