import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzePhoto } from '../room-lab/measure.mjs';
import { describe, matchSeries } from '../room-lab/recognise.mjs';
import { arrange, lap } from '../room-lab/layout.mjs';

const paint = [[201,160,119],[95,134,170],[181,101,108],[117,171,126]];
function photo(i, neutral=false) {
  const width=400, height=300, data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=(x+.5)/width, v=(y+.5)/height;
    const t=i<4 ? .2-.8*Math.max(0,.1-u,u-.9):.32-.3*Math.abs(u-.5);
    const side=i<4?i+(u<.1?-1:u>.9?1:0):i+(u>.5?1:0);
    const rgb=neutral?[172,172,172]:v<t?[236,234,228]:v>1-t?[95,80,74]:paint[(side+4)%4];
    data.set([...rgb,255],4*(y*width+x));
  }
  const image={width,height,data};
  return describe(image,analyzePhoto(image));
}

test('Room Lab sorts mixed photos from their pixels, anchored on the first wall',()=>{
  const views=Array.from({length:8},(_,i)=>photo(i));
  for (const ids of [[7,4,5,1,0,6,3,2],[5,4,3,7,6,1,0,2],[0,2,1,3,6,5,7,4],lap]){
    const {order,reliable}=matchSeries(ids.map(i=>views[i]));
    const start=ids.find(i=>i<4);
    assert.deepEqual(order.map(i=>ids[i]),views.map((_,i)=>(i+start)%4+(i>=4?4:0)));
    assert.equal(reliable,true);
    assert.ok(order.slice(0,4).every(i=>views[ids[i]].outline.quad?.length===4));
  }
  assert.equal(matchSeries([...views.slice(0,7),photo(0)]).reliable,false);
});

test('directed overlaps can connect similarly painted walls without using selection order',()=>{
  const ids=[0,5,7,3,1,2,4,6], colour=[0,0,180];
  const tones={wall:colour,left:colour,right:colour,start:colour,end:colour};
  const shots=ids.map(i=>({tones,outline:{front:Number(i<4),corner:Number(i>=4)}}));
  const links=ids.map(i=>ids.map(j=>lap[(lap.indexOf(i)+1)%8]===j ? .85 : 0));
  const result=arrange(shots,links);
  assert.deepEqual(result.order.map(i=>ids[i]),[0,1,2,3,4,5,6,7]);
  assert.equal(result.reliable,true);
  assert.equal(arrange(shots,links.map(row=>row.map(()=>0))).reliable,false);
});

test('blank images keep capture order, warn on duplicates and do not invent confidence',()=>{
  const views=Array.from({length:8},()=>photo(0,true));
  for (let n=1;n<=8;n++){
    const result=matchSeries(views.slice(0,n));
    assert.deepEqual(lap.map(i=>result.order[i]).filter(i=>i!==-1),views.slice(0,n).map((_,i)=>i));
    assert.equal(result.reliable,false);
    assert.equal(result.support,0);
  }
  assert.equal(views[1].duplicate,true);
  assert.deepEqual(matchSeries([]).order,Array(8).fill(-1));
});

test('camera access is restricted to Room Lab and audio remains disabled',()=>{
  const {hosting}=JSON.parse(readFileSync(new URL('../firebase.json',import.meta.url)));
  const rules=hosting.headers.flatMap(({source,headers})=>headers
    .filter(h=>h.key==='Permissions-Policy').map(h=>[source,h.value]));
  assert.ok(rules.some(([source,value])=>source==='**' && value.includes('camera=()')));
  assert.deepEqual(rules.filter(([,v])=>v.includes('camera=(self)')),
    [['/room-lab{,/,/index.html}','camera=(self), microphone=(), geolocation=()']]);
});
