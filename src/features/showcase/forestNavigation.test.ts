import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createForestNavigation, forestCanStand, forestHeights } from './forestNavigation';
import { forestRooms } from './forestRooms';

describe('Forest Fold House continuous two-level circulation',()=>{
  const nav=createForestNavigation();
  it('starts every room outside furniture and walls',()=>{
    for(const room of forestRooms) expect(forestCanStand(new Vector3(...room.start)),room.id).toBe(true);
  });
  it('keeps inclusive furniture clearance across metre cells and isolates the affected floor',()=>{
    expect(forestHeights(4.3-1e-8,0)).toEqual([0,3.4]);
    expect(forestHeights(4.3,0)).toEqual([0]);
    expect(forestHeights(4.3,0,0)).toEqual([0,3.4]);
    expect(forestHeights(3.99,.1,.56)).toEqual([0]);
  });
  it('distinguishes overlapping routes, the stair landing and the open stairwell',()=>{
    expect(forestHeights(0,0)).toEqual([3.4]);
    expect(forestHeights(0,.1)).toEqual([0,3.4]);
    expect(forestHeights(0,1.5)).toEqual([0]);
    expect(forestHeights(-6.6,.2)).toEqual([1.7]);
    expect(forestHeights(-6.6,.201)).toEqual([]);
    expect(forestHeights(-6.7,1)[0]).toBeCloseTo(1.156);
    expect(forestHeights(-6.5,1)[0]).toBeCloseTo(2.244);
  });
  it('connects each room pair in both directions',()=>{
    for(const a of forestRooms)for(const b of forestRooms) {
      const target=new Vector3(...b.start);
      const path=nav.findPath(new Vector3(...a.start),target);
      expect(path?.at(-1)?.distanceTo(target),a.id+' → '+b.id).toBeLessThan(1e-6);
    }
  });
  it('connects the upper hall to both wings and both floors without teleportation',()=>{
    const entry=new Vector3(...forestRooms[0].start);
    for(const room of forestRooms.slice(1)){
      const target=new Vector3(...room.start),path=nav.findPath(entry,target);
      expect(path,room.id).not.toBeNull();
      let current=entry.clone();
      for(const waypoint of path!){
        let iterations=0;
        while(Math.hypot(waypoint.x-current.x,waypoint.z-current.z)>.03&&iterations++<2000){
          const next=current.clone().lerp(waypoint,Math.min(1,.03/current.distanceTo(waypoint)));
          const previous=current.clone();nav.resolve(next,current);
          expect(Math.abs(next.y-previous.y),room.id).toBeLessThan(.06);
          expect(forestCanStand(next),room.id).toBe(true);current=next;
        }
        expect(iterations,room.id).toBeLessThan(2000);
      }
      expect(current.distanceTo(target),room.id).toBeLessThan(.08);
    }
  },30000);
  it('rejects water, roofs, furniture and shortcuts between floors',()=>{
    const entry=new Vector3(...forestRooms[0].start);
    for(const p of [new Vector3(4,1.52,4),new Vector3(-3,8.73,1),new Vector3(-6.4,5.1,2.15)]){
      expect(forestCanStand(p)).toBe(false);expect(nav.findPath(entry,p)).toBeNull();
    }
    const previous=new Vector3(.4,5.1,-.7),next=new Vector3(.4,1.7,-.7);
    nav.resolve(next,previous);expect(next.y).toBeCloseTo(5.1);
  });
});
