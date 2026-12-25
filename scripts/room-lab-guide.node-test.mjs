import test from 'node:test';
import assert from 'node:assert/strict';
import { guideSteps } from '../room-lab/guide.mjs';
import { cameraFeed } from '../room-lab/camera.mjs';
import { faces } from '../room-lab/plan.mjs';

test('guided opposite pairs use clockwise indices, followed by the ceiling and optional floor',()=>{
  const targets=guideSteps.map(([index,from,to])=>[from,to,index,faces[index]]);
  assert.deepEqual(targets,[
    ['A','B',0,'Front'],['B','A',2,'Back'],['C','D',1,'Right'],['D','C',3,'Left'],
    ['','',4,undefined],['','',5,undefined]
  ]);
});

test('guided video stops pending and active streams without restarting in the background',async t=>{
  const page=new EventTarget(), doc=new EventTarget(), requests=[];
  const mediaDevices={getUserMedia:options=>{
    const permission=Promise.withResolvers();
    requests.push({options,grant:permission.resolve});
    return permission.promise;
  }};
  globalThis.document=doc;
  globalThis.addEventListener=page.addEventListener.bind(page);
  navigator.mediaDevices=mediaDevices;
  t.after(()=>{
    delete globalThis.document;
    delete globalThis.addEventListener;
    delete navigator.mediaDevices;
  });
  const video={pause(){},play(){}}, messages=[];
  const camera=cameraFeed(video,msg=>messages.push(msg));
  function grant(i) {
    const track=Object.assign(new EventTarget(),{
      stop(){this.stopped=true;},
      getCapabilities:()=>({zoom:{min:.5}}),
      async applyConstraints({advanced}){this.zoom=advanced[0].zoom;}
    });
    const tracks=()=>[track];
    requests[i].grant({getTracks:tracks,getVideoTracks:tracks});
    return track;
  }

  const pending=camera.start(true);
  camera.stop();
  const live=camera.start(true), second=grant(1);
  assert.ok(await live);
  const first=grant(0);
  assert.equal(await pending,false);
  assert.ok(first.stopped);
  assert.equal(second.zoom,.5);
  assert.equal(video.srcObject.getTracks()[0],second);
  assert.equal(requests[1].options.audio,false);
  assert.equal(requests[1].options.video.facingMode.ideal,'environment');

  doc.hidden=true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.ok(second.stopped);
  assert.equal(video.srcObject,null);
  doc.hidden=false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(requests.length,2);

  const resumed=camera.start();
  page.dispatchEvent(new Event('pagehide'));
  const late=grant(2);
  assert.equal(await resumed,false);
  assert.ok(late.stopped);
  assert.deepEqual(messages,['','']);
});
