import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { problem, resize, projected } from '../room-lab/plan.mjs';

const sample = JSON.parse(readFileSync(new URL('../blender/room-lab/sample.json',import.meta.url)));
test('Room Lab exports allow only the same geometric primitives as Blender', () => {
  assert.equal(problem(sample),'');
  for (const bad of [null, {}, {...sample, prompt:'private'}, {...sample, walls:['#faaccc']},
    {...sample, art:[{...sample.art[0],image:'data:image/png;base64,xxx'}]},
    {...sample, openings:[{...sample.openings[0],kind:'mirror'}]},
    {...sample, height:NaN}, {...sample, depth:31}, {...sample, version:2},
    {...sample, floor:'url(https://example.com)'}, {...sample,art:[...sample.art,...sample.art]},
    {...sample, art:[{...sample.art[0],x:0}]}, {...sample,art:[{...sample.art[0],y:4}]}])
    assert.ok(problem(bad));
});
test('Measured openings use the inside of each wall and the floor as their reference', () => {
  const hint = {kind:'door',x:.1,y:.3,width:.2,height:.7};
  assert.deepEqual(projected(hint,sample,1),{wall:1,kind:'door',width:.82,height:1.96,x:.82,y:.98});
  assert.equal(projected({...hint, kind:'window',y:.1},sample,0).y,1.54);
});
test('A smaller room cannot silently clip an existing object', () => {
  const before = JSON.stringify(sample);
  const clipped = resize(sample,{width:1.5,depth:5,height:2});
  assert.ok(problem(clipped));
  assert.equal(JSON.stringify(sample),before);
  const bigger = resize(sample,{width:6,depth:5,height:3});
  assert.equal(problem(bigger),'');
  assert.equal(bigger.art[0].width,sample.art[0].width);
  assert.equal(bigger.openings[1].y,bigger.openings[1].height/2);
});
