import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { photographic, regions, semanticDetails } from '../room-lab/semantic.mjs';
import { suggestions } from '../room-lab/model.mjs';

const plan={version:1,width:5,height:2.7,depth:4,walls:Array(4).fill('#cccccc'),floor:'#888888',ceiling:'#eeeeee',art:[],openings:[]};
function frame(){
  const labels=new Uint8Array(4096);
  const rgba=new Uint8Array(4096*4).fill(200);
  function rect(id,x,y,w,h){
    for(let k=y;k<y+h;k++)labels.fill(id,k*64+x,k*64+x+w);
  }
  return {labels,rgba,rect};
}

test('scene labels retain openings and large solids but ignore people, paintings, clutter and edge fragments',()=>{
  const a=frame();
  a.rect(8,21,10,19,21);
  a.rect(14,48,14,10,41);
  a.rect(10,8,19,10,36);
  a.rect(8,0,10,7,21);
  a.rect(23,28,44,2,3);
  assert.deepEqual(regions(a.labels).map(o=>o.kind),['door','window','cabinet']);
  const b=frame();
  b.rect(12,1,1,21,55);
  b.rect(22,25,11,30,40);
  assert.equal(regions(b.labels).length,0);
  const detected=semanticDetails(plan,[a,null,b,null]);
  assert.equal(detected.walls[0],'#c8c8c8');
  assert.equal(detected.walls[1],plan.walls[1]);
  assert.equal(suggestions(plan,detected).openings.length,2);
  assert.equal(suggestions(plan,detected).furniture.length,1);
});

test('one continuous bed is counted once across views, split only when a clear aisle is visible',()=>{
  const a=frame();
  a.rect(7,10,26,40,38);
  const b=frame();
  b.rect(7,15,32,28,29);
  const beds=()=>suggestions(plan,semanticDetails(plan,[a,b])).furniture;
  assert.equal(beds().length,1);
  for(let y=36;y<64;y++){
    const i=4*(64*y+32-Math.floor((y-36)/6));
    a.rgba.fill(25,i,i+4);
  }
  const both=beds();
  assert.equal(both.length,2);
  assert.ok(both.every(o=>o.wall===0 && o.kind==='bed'));
  assert.ok(both[1].x-both[0].x>both[0].width);
});

test('uniform walls use basic analysis without loading inference assets',()=>{
  const {rgba}=frame();
  assert.equal(photographic(rgba),false);
  for(let i=0;i<256;i++)rgba[i*4]=i;
  assert.equal(photographic(rgba),true);
});

test('the lazy local recognition package is pinned and stays under 18 MB',()=>{
  const files={
    'ort-wasm-simd-threaded.mjs':'30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8',
    'ort-wasm-simd-threaded.wasm':'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4',
    'ort.wasm.min.mjs':'6ef726f355b791129f7ddf3f62e7877a16b9b777abe87004b8ab306e6b9cf265',
    'pp-mobile-v1.onnx':'ae7530959560a33e3d7fde8b5a4a5ef8a0398b9dbed3c5dbded896965ad25b23',
  };
  let bytes=0;
  for(const [name,sha] of Object.entries(files)){
    const data=readFileSync(new URL('../public/assets/scan-v1/'+name,import.meta.url));
    assert.equal(createHash('sha256').update(data).digest('hex'),sha);
    bytes+=data.length;
  }
  assert.ok(bytes<18_000_000);
});
