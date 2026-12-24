import test from 'node:test';
import assert from 'node:assert/strict';
import { problem, point } from '../room-lab/plan.mjs';
import { artPosition, fitDetail, modelProblem, suggestions } from '../room-lab/model.mjs';

const r={version:1,width:5,depth:4,height:3,walls:Array(4).fill('#cccccc'),floor:'#a07566',ceiling:'#f2f1e8',openings:[],art:[]};
const sofa={kind:'sofa',wall:0,x:1,width:1.9,height:.8,depth:.85,color:'#535464'};
const v2={...r,version:2,wallFinish:'limestone',floorFinish:'concrete',stucco:true,furnishings:[sofa]};
const door={kind:'door',wall:0,x:1,y:1,width:1,height:2};

test('a saved scan is geometry only, with bounded material options',()=>{
  assert.equal(problem(JSON.parse(JSON.stringify(v2))),'');
  for(const plan of [{...v2,version:1},{...v2,ceilingPhoto:'a'}, {...v2,stucco:1},
    {...v2,floorFinish:'javascript:abc'}, {...v2,wallFinish:null}, {...v2,furnishings:[null]},
    {...v2,furnishings:[{...sofa,image:'blob:test'}]}, {...v2,furnishings:[{...sofa,kind:'items'}]},
    {...v2,furnishings:[{...sofa,x:0}]}, {...v2,furnishings:[{...sofa,depth:12}]}])assert.ok(problem(plan));
});

test('world coordinates and collisions agree across opposite and adjoining walls',()=>{
  assert.deepEqual([0,1,2,3].map(i=>point(r,i,1,.5)),[[1,.5],[4.5,1],[4,3.5],[.5,3]]);
  assert.ok(modelProblem({...r,openings:[door]},[sofa]));
  assert.ok(modelProblem(r,[sofa,{...sofa,wall:3,x:3}]));
  assert.equal(modelProblem(r,[sofa,{...sofa,wall:2}]),'');
  assert.deepEqual(suggestions(r,{openings:[door,door],furniture:[sofa,{...sofa,wall:2}]}),
    {openings:[door],furniture:[{...sofa,wall:2}]});
});

test('resizing keeps a door grounded and a painting off obstructions',()=>{
  const scaled=fitDetail(door,r,{width:10,depth:4,height:2.5});
  assert.equal(scaled.y,scaled.height/2);
  assert.equal(scaled.x,2);
  const plan={...r,openings:[{...door,x:2.5,width:4.9}]};
  assert.equal(artPosition(plan,[],0,1,1,false),null);
  const spot=artPosition(plan,[],0,1,1,true);
  assert.equal(spot.wall,1);
  assert.equal(problem({...plan,art:[{...spot,width:1,height:1,color:'#aa3366'}]}),'');
});
