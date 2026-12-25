import { cameraFeed } from './camera.mjs';
import { thumbnail } from './photos.mjs';
import { analyzePhoto, isDuplicate } from './measure.mjs';

// Targets in capture order. The plan and 3D view always use clockwise indices.
export const guideSteps = [
  [0, 'A', 'B', 'Stand halfway along any wall, with your back to it.'],
  [2, 'B', 'A', 'Walk to the wall you just photographed and turn around.'],
  [1, 'C', 'D', 'As you face A, move to the wall on your right. Turn to face D.'],
  [3, 'D', 'C', 'Cross to the middle of wall D and turn around.'],
  [4, '', '', 'Stand in the centre and point straight up.'],
  [5, '', '', 'Point straight down at a clear patch of flooring to match its colour.']
];
const floorStep=5; // Optional. The first five shots are sufficient for review.

const warnings={dark:'This photo is very dark.',bright:'This photo may be overexposed.',blurry:'This photo may be blurred.'};
function inspect(image) {
  if(!image)return;
  return analyzePhoto(image.getContext('2d').getImageData(0,0,image.width,image.height));
}

export function mountGuide(element, {onComplete,onCancel,walls=[],ceiling,floor,initialFiles}) {
  // Retakes are provisional until the whole set is accepted.
  const photos=[...walls];
  photos[4]=ceiling;
  photos[5]=floor;
  const checks=photos.map(inspect);
  function warning(wall) {
    const shot=checks[wall];
    if(!shot)return '';
    const issue=shot.flags.find(flag=>warnings[flag]);
    if(issue)return warnings[issue];
    return checks.some((other,i)=>i!==wall && isDuplicate(shot,other))?'This looks like another shot.':'';
  }
  const dialog=document.createElement('dialog');
  dialog.className='scan';
  dialog.setAttribute('aria-label','Guided room scan');
  dialog.innerHTML=`
    <div class="scan-bar"><b></b><button>Cancel</button></div>
    <div class="scan-copy"><h2 tabindex="-1" aria-describedby="scan-help"></h2><p id="scan-help"></p></div>
    <svg class="scan-map" viewBox="0 0 100 100" role="img">
      <path d="M17 17H83V83H17Z" fill="#33382d" stroke="#9ea290" stroke-width="2"/>
      <g fill="currentColor">
        <path d="M50 72 17 17H83Z" opacity=".22"/>
        <path d="M17 17H83" stroke="currentColor" stroke-width="4"/>
        <path d="M50 65V30m-7 7 7-7 7 7" fill="none" stroke="currentColor" stroke-width="2.5"/>
        <circle cx="50" cy="72" r="6" stroke="#171b13" stroke-width="2"/>
      </g>
      <circle cx="50" cy="50" r="6" fill="currentColor"/>
      <g fill="#fff" text-anchor="middle" font-size="13" font-weight="800">
        <text x="50" y="12">B</text><text x="50" y="97">A</text>
        <text x="7" y="55">C</text><text x="93" y="55">D</text>
      </g>
    </svg>
    <div class="scan-view">
      <div class="scan-lens"><video muted playsinline aria-label="Live camera"></video>
        <div class="scan-marks" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      </div>
      <canvas role="img"></canvas>
      <button class="scan-swap" hidden>Swap</button>
    </div>
    <p class="scan-tip" role="status"></p>
    <div class="scan-shots" role="group" aria-label="Review a photo"></div>
    <div class="scan-tools">
      <button>Gallery</button>
      <button class="scan-snap" aria-label="Take photo"></button>
      <button>Phone camera</button>
    </div>
    <div class="scan-review"><button>Retake</button><button></button><button class="primary"></button></div>
    <input type="file" accept="image/*" hidden>
    <input type="file" accept="image/*" capture="environment" hidden>`;
  const find=selector=>dialog.querySelector(selector);
  const title=find('h2'), map=find('svg'), video=find('video'), preview=find('canvas');
  const [cancel,swap,gallery,shutter,native,retake,optional,accept]=dialog.querySelectorAll('button');
  const [files,phone]=dialog.querySelectorAll('input');
  const tip=find('.scan-tip'), lens=find('.scan-lens');
  const feed=cameraFeed(video,reason=>pick(reason || 'Camera paused. Tap Start camera to resume.'));
  const canStart=!!navigator.mediaDevices?.getUserMedia;
  const missing=()=>guideSteps.findIndex(([wall])=>wall!==floorStep && !photos[wall]);
  let current=Math.max(0,missing()), mode, closed=false, reading=false, swapping=false, useLive=canStart;

  function copy(image,canvas,limit) {
    const scale=Math.min(1,limit/Math.max(image.width,image.height));
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  }
  const shots=guideSteps.map(([wall,from,to],i)=>{
    const button=document.createElement('button');
    const label=document.createElement('span');
    label.textContent=to ? from+' → '+to : wall===floorStep?'Floor':'Ceiling';
    button.setAttribute('aria-label','Review '+(to?'wall '+to:label.textContent.toLowerCase()));
    button.append(document.createElement('canvas'),label);
    if(photos[wall])copy(photos[wall],button.firstChild,136);
    button.onclick=()=>{
      if(!swapping){review(i);return;}
      const [a]=guideSteps[current];
      for (const list of [photos,checks]) [list[a],list[wall]]=[list[wall],list[a]];
      copy(photos[a],shots[current].firstChild,136);
      copy(photos[wall],button.firstChild,136);
      swapping=false;
      review(current);
    };
    find('.scan-shots').append(button);
    return button;
  });

  function render(next,message='') {
    mode=dialog.dataset.mode=next;
    const [wall,from,to,help]=guideSteps[current];
    const review=mode==='review', down=wall===floorStep, complete=missing()<0;
    const total=photos[5]?6:5;
    const name=to?'Wall '+to:down?'Floor':'Ceiling';
    find('b').textContent=(down?'Optional':current+1+' / '+total)+'　·　'+name;
    title.textContent=review?'Check '+(to?'wall '+to:down?'the floor':'the ceiling'):
      to?'At '+from+', face '+to:down?'Look down':'Look up';
    cancel.textContent=down && !review?'Back':'Cancel';
    files.multiple=!photos[0] && current===0;
    gallery.textContent=files.multiple?'Gallery · 1–6':'Gallery';
    find('#scan-help').textContent=review && complete?
      'Check the order. Tap Swap to exchange two photos.':mode==='pick' && files.multiple?
      'Choose B, A, D and C in order. Finish with the ceiling and optional floor.':help;
    map.setAttribute('aria-label',to?'Stand at '+from+' and photograph '+to:help);
    map.querySelector('g').style.display=to?'':'none';
    map.querySelector('g').setAttribute('transform','rotate('+(wall*90)+' 50 50)');
    map.querySelector('svg > circle').style.display=to?'none':'';
    lens.hidden=mode!=='live' && mode!=='starting';
    preview.hidden=!review;
    swap.hidden=!review || !complete;
    swap.textContent=swapping?'Cancel swap':'Swap';
    retake.disabled=optional.disabled=accept.disabled=swapping;
    find('.scan-review').hidden=!review;
    find('.scan-tools').hidden=review;
    if(review) {
      preview.setAttribute('aria-label',name+' photo');
      copy(photos[wall],preview,1200);
      optional.hidden=!complete || (!!photos[5] && !down);
      optional.textContent=down?'Remove floor':'Add floor';
      accept.textContent=complete?'Use '+total+' photos':'Continue';
    }
    const picker=mode==='pick';
    shutter.hidden=picker && !canStart;
    shutter.textContent=picker?'Start camera':'';
    shutter.setAttribute('aria-label',picker?'Start camera':'Take photo');
    shutter.disabled=reading || mode==='starting';
    gallery.disabled=native.disabled=reading;
    shots.forEach((button,i)=>{
      const [index]=guideSteps[i], filled=!!photos[index];
      button.hidden=index===floorStep && !filled;
      button.title=warning(index);
      button.toggleAttribute('data-warning',!!button.title);
      button.firstChild.hidden=!filled;
      button.disabled=!filled || reading;
      button.setAttribute('aria-pressed',String(i===current));
    });
    const issue=shots[current].title;
    const hint=issue?issue+' Retake it if needed.':
      shots.some(b=>b.title)?'Tap the photos marked ! to check them.':'Tap any photo to check it or take it again.';
    tip.textContent=message || (swapping?'Pick the photo to swap with this one.':review?hint:
      down?'Avoid rugs, feet and strong shadows.':!to?'Include the ceiling edges and mouldings.':
      'Keep both corners, floor and ceiling in view. Try 0.5× if available.');
  }
  function pick(message) {
    feed.stop();
    render('pick',message);
  }
  async function shoot() {
    title.focus();
    if(!useLive){pick();return;}
    render('starting','Starting camera…');
    if(await feed.start(true))render('live');
  }
  function review(i) {
    feed.stop();
    current=i;
    render('review');
    title.focus();
  }
  function record(images) {
    // Validate the entire selection first. A bad file must not shift the
    // following pictures into the wrong wall or replace a previous retake.
    let analyses;
    try { analyses=images.map(inspect); }
    catch { render(mode,'Choose a larger, clear photo or take another shot.');return; }
    images.forEach((image,i)=>{
      const [wall]=guideSteps[current+i];
      checks[wall]=analyses[i];
      photos[wall]=image;
      copy(image,shots[current+i].firstChild,136);
    });
    const next=missing();
    if(next<0){review(current);return;}
    current=next;
    render(mode);
    title.focus();
  }

  video.onloadedmetadata=video.onresize=()=>{
    if(video.videoHeight)lens.style.setProperty('--ratio',video.videoWidth/video.videoHeight);
  };
  shutter.onclick=()=>{
    if(mode==='pick'){useLive=true;void shoot();return;}
    const frame=feed.capture();
    if(frame)record([frame]);
  };
  async function read(selection) {
    if(!selection.length || reading || closed)return;
    if(selection.length>(!photos[0] && current===0 ? 6 : 1)) {
      pick('Choose up to six photos for a new scan or one for a retake.');
      return;
    }
    reading=true;
    render('pick','Reading photos…');
    const images=[];
    try {
      for(const file of selection) {
        images.push(await thumbnail(file,1200));
        if(closed)return;
      }
      useLive=reading=false;
      record(images);
    } catch(error) {
      reading=false;
      if(!closed)pick(error.message);
    }
  }
  for(const [button,input] of [[gallery,files],[native,phone]]) {
    button.onclick=()=>{pick();input.click();};
    input.onchange=()=>{
      const selection=[...input.files];
      input.value='';
      void read(selection);
    };
  }
  swap.onclick=()=>{
    swapping=!swapping;
    render('review');
  };
  retake.onclick=shoot;
  optional.onclick=()=>{
    if(photos[5]) {
      photos[5]=checks[5]=undefined;
      shots[5].firstChild.width=0;
      review(4);
    } else {
      current=floorStep;
      void shoot();
    }
  };
  accept.onclick=()=>{
    const next=missing();
    if(next>=0){current=next;void shoot();return;}
    cleanup();
    onComplete(photos.slice(0,4),photos[4],photos[5]);
  };
  function cleanup() {
    if(closed)return;
    closed=true;
    feed.stop();
    dialog.close?.();
    dialog.remove();
    element.hidden=true;
  }
  cancel.onclick=()=>{
    if(swapping){swap.click();return;}
    if(current===floorStep && mode!=='review') {
      if(!reading)review(photos[5]?5:4);
      return;
    }
    cleanup();onCancel();
  };
  dialog.oncancel=e=>{e.preventDefault();cancel.click();};
  dialog.onclose=()=>{if(!closed)cancel.click();};
  element.append(dialog);
  element.hidden=false;
  if(dialog.showModal)dialog.showModal();
  else dialog.setAttribute('open','');
  if(initialFiles?.length)void read(initialFiles);
  else if(missing()<0)review(0);
  else void shoot();
  return cleanup;
}
