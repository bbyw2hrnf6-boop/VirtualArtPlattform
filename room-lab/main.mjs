import './style.css';
import './guide.css';
import { mountGuide } from './guide.mjs';
import { letters, modelProblem, artPosition } from './model.mjs';
import sample from '../blender/room-lab/sample.json';
import { parseDimensions, estimateRoom } from './measure.mjs';
import { dimensions, faces, problem, projected, resize, round, span } from './plan.mjs';
import { captures, thumbnail } from './photos.mjs';
import { profileControls } from './profile.mjs';

const $ = id => document.getElementById(id);
const create = (tag, text) => Object.assign(document.createElement(tag), { textContent:text });
// Safari may suspend animation frames when the preview is behind another window.
const pause = () => new Promise(resolve => {
  const done = () => { clearTimeout(timer); cancelAnimationFrame(frame); resolve(); };
  const timer = setTimeout(done,250);
  let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(done); });
});
function notice(message) {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}
let room, viewer, estimate, specified = {}, artImages = [], wallImages = [];
let step = 0, working = false, picked = null, usePhotos = false;
let photosChanged = false;
const transferHint=$('transferHint').textContent;
let studioOverrides={},portableFinishes;
let scan, reviewModel, reviewTools, drawing = 0;
const wallLabel = i => scan ? 'Wall '+letters[i] : faces[i];
function resetDecor() {
  studioOverrides={};
  $('wallFinish').value='chalk';
  $('floorFinish').value='oak';
  $('studioStucco').checked=false;
  $('approximate').checked=false;
  $('texture').checked=false;
  $('hang').textContent='Choose art';
  artImages=[]; wallImages=[]; picked=null;
}
function clearScan() {
  reviewModel?.dispose();
  scan=reviewModel=null;
  $('sceneDescription').textContent='';
  $('draft').setAttribute('aria-label','Measured floor plan');
}
const fromCreate = new URLSearchParams(location.search).get('from')==='create';
if (fromCreate) {
  $('series').open=false;
  $('quickEdit').open=false;
}
function startGuide(initialFiles) {
  if (working || shots.busy()) return;
  if (!scan && room && !confirm('Start a new room? Save the current plan first to keep your changes.')) return;
  notice('');
  mountGuide($('guidedCapture'),{
    walls:scan?.walls, ceiling:scan?.ceiling, floor:scan?.floor, initialFiles,
    onCancel:()=>$(step===2?'scene':scan?'retakeGuide':'startGuide').focus(),
    async onComplete(walls,ceiling,floor) {
      if (scan && scan.ceiling===ceiling && scan.floor===floor && walls.every((image,i)=>image===scan.walls[i])) return;
      if (scan && !confirm('Use the new photos? This replaces the model and any decoration changes.')) return;
      working=true;
      notice('Finding walls, openings and furniture on this device…');
      try {
        await pause();
        reviewTools=await import('./review.mjs');
        const captured=reviewTools.scanPhotos(walls,ceiling,floor);
        const controller=new AbortController();
        const dialog=$('processing');
        dialog.oncancel=$('quickModel').onclick=()=>controller.abort();
        dialog.querySelector('progress').removeAttribute('value');
        $('processText').textContent='Checking the walls on this device…';
        dialog.showModal();
        try {
          const {understand}=await import('./semantic.mjs');
          captured.frames=await understand(captured.slots,i=>{
            $('processText').textContent='Finding openings and furniture · Wall '+letters[i]+' ('+(i+1)+' of 4)';
            dialog.querySelector('progress').value=i+1;
          },controller.signal);
        } catch {captured.basic=true;}
        finally {dialog.close();}

        if (!scan) { specified={}; $('prompt').value=''; }
        clearScan();
        scan=captured;
        room=estimate=null;
        profile.link(null);
        usePhotos=false;
        resetDecor();
        working=false;
        if (step!==1) toScale();
        else { $('restore').hidden=true; scaleView(true); notice(''); }
      } catch {
        notice('The photos could not be analysed. Try a brighter shot or use a photo series.');
      } finally {working=false;}
    },
  });
}
$('startGuide').onclick=$('retakeGuide').onclick=()=>startGuide();
$('importGuide').onclick=()=>$('guidedFiles').click();
$('guidedFiles').onchange=()=>{
  const files=Array.from($('guidedFiles').files);
  $('guidedFiles').value='';
  if (files.length)startGuide(files);
};
const shots = captures(notice, () => { usePhotos = true; photosChanged = true; });
const panels = ['photos','scaleStep','explore'];
function show(n) {
  notice('');
  step = n;
  panels.forEach((id,i) => {
    $(id).hidden = i!==n;
    const b = document.querySelector('nav [data-step="'+i+'"]');
    if (i===n) b.setAttribute('aria-current','step');
    else b.removeAttribute('aria-current');
  });
  $(panels[n]).querySelector('h1').focus({preventScroll:true});
  window.scrollTo(0,0);
}
$('back').onclick = e => {
  if ((room || scan || shots.data().some(Boolean)) && !confirm('Leave Room Lab? Save a plan first to keep measurements. Photos stay in this tab only.')) {
    e.preventDefault();
  } else if (document.referrer && new URL(document.referrer).origin===location.origin && history.length>1) {
    e.preventDefault();
    history.back();
  }
};
const controls = {};
function numeric(parent,name,label) {
  const box = create('label',label), input = document.createElement('input');
  input.id = name;
  input.inputMode = 'decimal';
  input.autocomplete = 'off';
  box.append(input);
  $(parent).append(box);
  return input;
}
function value(field) {
  const text = field.value.trim().replace(',','.');
  return /^(?:\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN;
}
for (const k of dimensions) {
  const input = numeric('dims',k,k[0].toUpperCase()+k.slice(1)+' (m)');
  const source = create('small','');
  controls[k] = {input,source};
  input.after(source);
  input.onchange = () => {
    const next = value(input);
    if (!input.value.trim()) delete specified[k];
    else if (next >= (k==='height'?2:1.5) && next <= (k==='height'?6:30)) specified[k] = next;
    else {
      notice('Use 1.5–30 m for width and depth, 2–6 m for height.');
      input.setAttribute('aria-invalid','true');
      return;
    }
    notice('');
    scaleView();
  };
}
function floorPlan(r) {
  if (reviewModel) {reviewModel.resize(r);return;}
  const size = Math.min(350/r.width,210/r.depth);
  const w = size*r.width, d = size*r.depth, x = (480-w)/2, y = (320-d)/2;
  const svg = $('draft');
  svg.replaceChildren();
  function shape(tag,attrs,text='') {
    const el = document.createElementNS(svg.namespaceURI,tag);
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
    el.textContent = text;
    svg.append(el);
  }
  const label = (x,y,text) => shape('text',{x,y,fill:'#fffefa','text-anchor':'middle','font-size':16},text);
  shape('rect',{x,y,width:w,height:d,fill:r.floor,'fill-opacity':.58});
  const corners = [[x,y],[x+w,y],[x+w,y+d],[x,y+d]];
  corners.forEach(([x1,y1],i) => {
    const [x2,y2] = corners[(i+1)%4];
    shape('line',{x1,y1,x2,y2,stroke:r.walls[i],'stroke-width':9,'stroke-linecap':'square'});
  });
  label(240,y-19,'Front · '+r.width+' m');
  label(x+w+34,164,r.depth+' m');
  label(240,y+d+34,round(r.width*r.depth)+' m²');
  shape('path',{d:'M240 145l10 24-10-4-10 4Z',fill:'#d9ff43'});
}
const paints = [...faces,'Floor','Ceiling'].map((name,i) => {
  const label = create('label',name), input = document.createElement('input');
  input.type = 'color';
  input.oninput = () => {
    if (i<4) estimate.walls[i] = input.value;
    else estimate[i===4?'floor':'ceiling'] = input.value;
    floorPlan(estimate);
  };
  label.append(input);
  $('colours').append(label);
  return input;
});
function scaleView(fresh = false) {
  const prior = estimate;
  estimate = estimateRoom(scan?.analyses ?? (usePhotos ? shots.data() : []),specified);
  if (!fresh && prior) {
    for (const k of ['walls','floor','ceiling']) estimate[k] = prior[k];
  }
  if (fresh && !usePhotos && room) {
    estimate.walls = [...room.walls]; estimate.floor = room.floor; estimate.ceiling = room.ceiling;
  }
  if (scan && !reviewModel) reviewModel=reviewTools.review(scan,estimate);
  $('modelActions').hidden=$('checkModel').hidden=!scan;
  $('retakeGuide').hidden=!!scan?.saved;
  $('returnPhotos').textContent=scan?'Start another room':'← Edit photos';
  $('reviewHelp').textContent=scan?.saved ? 'Edit any item before rendering.' :
    (scan?.basic?'Basic detection only. ':'')+'Check openings and large furniture. Add anything missing. Depth and fine ceiling details are approximate.';
  $('texture').parentElement.hidden=$('textureHelp').hidden=!!scan;
  $('acceptDefault').hidden=!scan || Object.keys(specified).length>0;
  $('build').textContent=scan?'Looks right · Render room →':'Enter room　→';
  $('sizes').open=!scan;
  if(scan && !scan.saved && Object.values(estimate.sources).every(source=>source==='default'))
    $('reviewHelp').textContent+=' No clear scale. Enter a measurement or accept the sample dimensions.';
  $('clear').textContent=scan || usePhotos?'Use photo estimates':'Use defaults';
  $('colours').querySelectorAll('label').forEach((label,i)=>{
    if(i<4)label.firstChild.textContent=scan?letters[i]:faces[i];
  });
  for (const k of dimensions) {
    const {input,source} = controls[k];
    input.removeAttribute('aria-invalid');
    input.value = estimate[k];
    source.textContent = {photo:'Estimated',entered:'Entered',default:'Default'}[estimate.sources[k]];
  }
  paints.forEach((input,i) => input.value = [...estimate.walls,estimate.floor,estimate.ceiling][i]);
  floorPlan(estimate);
  $('basis').textContent = Object.values(estimate.sources).includes('default') ?
    'Some values are defaults. Enter a known measurement. Fill in any remaining defaults.' :
    Object.keys(specified).length < 3 ? 'Photo proportions are approximate. Check each length before placing art.' :
    'The outline uses your measurements. Select any swatch to change its colour.';
  const marked = usePhotos && shots.data().some(s => s?.aspect);
  $('texture').disabled = !marked;
  if (!marked) $('texture').checked = false;
  $('textureHelp').textContent = !usePhotos ? 'The plan uses Studio finishes. You can add wall photos in Photos.' :
    marked ? 'Use the straightened photos as flat surfaces in this tab. The saved plan uses colours.' :
    'No clear wall edges found. Try a wider view or tap four corners on a wall photo.';
  const hints = $('suggestions');
  const checked = fresh ? [] : [...hints.querySelectorAll(':checked')].map(i=>i.value);
  hints.replaceChildren();
  if (usePhotos) shots.hints().forEach((hint,i) => {
    if (!hint || room?.openings.some(o=>o.wall===i && o.kind===hint.kind)) return;
    const line = create('label',''), check = document.createElement('input');
    line.className = 'texture';
    check.type = 'checkbox'; check.value = i; check.checked = checked.includes(String(i));
    line.append(check,`Add possible ${hint.kind} on ${faces[i]} wall?`);
    hints.append(line);
  });
}
function toScale() {
  if (working || shots.busy()) return;
  if (!scan && !room && !shots.data().some(Boolean)) return notice('Start the guided camera, choose photos or try the sample first.');
  if (step===1) return;
  show(1);
  $('restore').hidden = !room;

  scaleView(!estimate || photosChanged);
  photosChanged = false;
}
$('scale').onclick = toScale;
$('read').onclick = () => {
  const values = parseDimensions($('prompt').value);
  if (!Object.keys(values).length) return notice('No valid size found. Try “4,5 × 5 × 2,7 m” or “Deckenhöhe 260 cm”.');
  Object.assign(specified,values);
  scaleView();
  notice('Applied '+Object.keys(values).join(', ')+'. Check the values below.');
};
$('clear').onclick = () => { specified = {}; notice(''); scaleView(); };
$('restore').onclick = () => {
  specified = Object.fromEntries(dimensions.map(k=>[k,room[k]]));
  notice(''); scaleView();
};
function portablePlan() {
  const stucco=$('studioStucco').checked;
  const match=scan&&room&&portableFinishes?.(room);
  const wallFinish=studioOverrides.wall||match?.wall||'chalk', floorFinish=studioOverrides.floor||match?.floor||'oak';
  if (!room || (!scan && !stucco && wallFinish==='chalk' && floorFinish==='oak')) return room;
  return {...room,version:2,furnishings:reviewModel?.items??scan?.saved?.furnishings??[],
    stucco,wallFinish,floorFinish};
}
async function load(plan,record) {
  const error = problem(plan);
  if (error) return notice(error);
  if ((room || scan || shots.data().some(Boolean)) && !confirm('Switch plans? Current measurements and decorations will be replaced.')) return;
  if (plan.version===2) {
    try {reviewTools=await import('./review.mjs');}
    catch {notice('Could not load the room editor. Please try again.');return;}
  }
  clearScan(); resetDecor();
  if (plan.version===2) {
    const {width,depth,height,walls,floor,ceiling,openings,art}=plan;
    room={version:1,width,depth,height,walls,floor,ceiling,openings,art};
    scan={saved:plan,slots:[],analyses:[]};
    studioOverrides={wall:plan.wallFinish,floor:plan.floorFinish};
    $('wallFinish').value=plan.wallFinish;
    $('floorFinish').value=plan.floorFinish;
    $('studioStucco').checked=plan.stucco;
  } else room=plan;
  profile.link(record);
  artImages = plan.art.map(()=>null);
  wallImages = []; picked = null;
  $('hang').textContent = 'Choose art';
  specified = Object.fromEntries(dimensions.map(k=>[k,plan[k]]));
  usePhotos = false; estimate = null;
  $('prompt').value = '';
  $('texture').checked = false;
  toScale();
  if (record) await enter();
}
$('sample').onclick = () => load(sample);
$('open').onclick = () => $('plan').click();
$('plan').onchange = async () => {
  const file = $('plan').files[0];
  $('plan').value = '';
  if (!file) return;
  if (file.size>65536) return notice('Choose a Room Lab JSON file under 64 KB.');
  try { load(JSON.parse(await file.text())); }
  catch { notice('This file is not a valid Room Lab plan.'); }
};
// The renderer also receives local image canvases. They never enter portablePlan().
function update(next,images=artImages) {
  const furnishings=reviewModel?.items||[];
  const error = modelProblem(next,furnishings);
  if (error) return error;
  viewer?.update({...next,matchStudio:!!scan,studioOverrides:{...studioOverrides},furnishings,stucco:$('studioStucco').checked,
    wallFinish:$('wallFinish').value,floorFinish:$('floorFinish').value},images,wallImages);
  const id=++drawing;
  $('renderState').hidden=false;
  $('renderState').textContent='Rendering light and surfaces…';
  viewer?.ready.then(()=>{
    if (drawing===id) $('renderState').hidden=true;
  },()=>{
    if (drawing===id) $('renderState').textContent='Some finishes are unavailable. Try again when connected.';
  });
  $('emptyRoom').hidden=!reviewModel?.items.length && !reviewModel?.hasStored;
  $('emptyRoom').textContent=reviewModel?.hasStored?'Restore furniture':'Hide furniture';
  for(const key of ['wall','floor']){
    const field=$(key+'Finish');
    field.options[0].hidden=!scan;
    if(scan)field.value=studioOverrides[key]||'';
  }
  $('wall').querySelectorAll('option').forEach((o,i)=>o.textContent=wallLabel(i));
  for (const [i,input] of studioColours.entries()) {
    input.value=[...next.walls,next.floor,next.ceiling][i];
    if (i<4) input.parentElement.firstChild.textContent=scan?letters[i]:faces[i];
  }
  room = next; artImages = images;
  $('transferHint').textContent=artImages.some(Boolean) || wallImages.some(Boolean)
    ? 'Only colours and placements transfer. Add original art files in Studio.'
    : transferHint;
  profile.reflect();
  $('proofs').replaceChildren();
  $('summary').textContent = `${room.width} × ${room.depth} × ${room.height} m · ${round(room.width*room.depth)} m²`;
  $('items').replaceChildren();
  for (const key of ['art','openings']) room[key].forEach((o,i) => {
    const line = create('div',`${wallLabel(o.wall)} · ${o.kind || 'Artwork'} · ${o.width} × ${o.height} m`);
    line.className = 'item';
    const b = create('button','Remove');
    b.className = 'link';
    b.onclick = () => {
      const keep = (_,j) => j!==i;
      update({...room,[key]:room[key].filter(keep)},key==='art' ? artImages.filter(keep) : artImages);
      $('problem').textContent = '';
    };
    line.append(b);
    $('items').append(line);
  });
  return '';
}
const studioColours=[...faces,'Floor','Ceiling'].map((name,i)=>{
  const label=create('label',name), input=document.createElement('input');
  input.type='color';
  input.onchange=()=>{
    const next={...room,walls:[...room.walls]};
    if (i<4) {next.walls[i]=input.value;wallImages=[];$('texture').checked=false;}
    else next[i===4?'floor':'ceiling']=input.value;
    update(next);
  };
  label.append(input);
  $('studioPaint').append(label);
  return input;
});
for (const id of ['studioStucco','wallFinish','floorFinish']) $(id).onchange=()=>{
  if(id!=='studioStucco')studioOverrides[id.slice(0,-6)]=$(id).value||undefined;
  if (id==='wallFinish'){wallImages=[];$('texture').checked=false;}
  update({...room});
};
$('emptyRoom').onclick=()=>{
  const error=reviewModel.toggle(room);
  if (error) return notice(error);
  update({...room});
  notice('');
};
async function enter() {
  if (working || step!==1) return;
  if ($('dims').querySelector('[aria-invalid]')) return notice('Correct the highlighted measurement first.');
  if (!$('acceptDefault').hidden && !$('approximate').checked) {
    notice('Enter a known measurement or choose approximate dimensions.');
    $('approximate').focus();return;
  }
  const sizes = {...estimate};
  delete sizes.sources;
  const next = reviewModel ? reviewModel.plan : room ? resize(room,sizes) : { version:1,...sizes,art:[],openings:[] };
  for (const input of $('suggestions').querySelectorAll(':checked')) {
    const i = Number(input.value);
    next.openings.push(projected(shots.hints()[i],next,i));
  }
  const error = reviewModel ? reviewModel.problem() : problem(next);
  if (error) return notice(error+' Check the dimensions or move an item.');
  if (scan) $('studioStucco').checked=$('stucco').checked;
  working = true;
  $('build').disabled = true;
  notice('Preparing 3D preview…');
  try {
    wallImages = $('texture').checked ? shots.projections() : [];
    if(scan && !portableFinishes)({portableFinishes}=await import('./palette.mjs'));
    if (!viewer) {
      const { createViewer } = await import('./view.mjs');
      viewer = createViewer($('scene'), state=> notice(state==='lost' ? 'Graphics paused. Waiting for recovery…':''));
    }
    show(2);
    update(next);
    mode(false); viewer.reset(); presets();
    if (scan && !scan.saved) void renderViews(true);
  } catch {
    show(1);
    notice('3D preview unavailable. Check WebGL 2 support or try again with fewer photos.');
  } finally { working = false; $('build').disabled = false; }
}
$('build').onclick = enter;
for (const b of document.querySelectorAll('[data-step]')) b.onclick = () => {
  const n = Number(b.dataset.step);
  if (working || shots.busy() || n===step) return;
  if (n===0) {
    if(scan) {
      if (!scan.saved && b.id!=='returnPhotos') {startGuide();return;}
      if(!confirm('Leave this room? Save your plan first to keep your changes.'))return;
      clearScan(); resetDecor(); room=estimate=null; specified={}; $('prompt').value='';
      usePhotos=shots.data().some(Boolean);profile.link(null);
    }
    show(0);
  }
  else if (n===1 || step===0) {
    if (room && step===2) {
      reviewModel?.restore(room);
      $('stucco').checked=$('studioStucco').checked;
      estimate.walls=[...room.walls];
      estimate.floor=room.floor;
      estimate.ceiling=room.ceiling;
    }
    toScale();
  }
  else enter();
};

const fields = {};
for (const [id,label] of [['w','Width (m)'],['h','Height (m)'],['x','Centre from left (m)'],['y','Centre above floor (m)']])
  fields[id] = numeric('placement','item-'+id,label);
faces.forEach((name,i) => $('wall').add(new Option(name,String(i))));
function suggestPosition(otherWalls) {
  const position=artPosition(room,reviewModel?.items||[],Number($('wall').value),
    value(fields.w),value(fields.h),otherWalls);
  if (!position) return;
  $('wall').value=String(position.wall);
  fields.x.value=position.x;
  fields.y.value=position.y;
}
function presets(event) {
  const art = $('kind').value==='art', door = $('kind').value==='door';
  const w = span(room,Number($('wall').value));
  $('artTools').hidden = !art;
  $('add').textContent = 'Place '+(art ? 'artwork' : $('kind').value);
  const height = Math.min(room.height,art ? 1.05 : door ? 2.1 : 1.25);
  fields.h.value = height; fields.w.value = art ? .85 : door ? .9 : 1.2;
  fields.x.value = round(w/2);
  fields.y.value = door ? height/2 : round(Math.min(room.height-height/2,1.45));
  fields.y.disabled = door;
  if (art) suggestPosition(event?.target!==$('wall'));
  $('problem').textContent = '';
}
$('kind').onchange = $('wall').onchange = presets;
fields.h.oninput = () => { if (fields.y.disabled) fields.y.value = value(fields.h)/2; };
$('hang').onclick = () => $('art').click();
$('art').onchange = async () => {
  const file = $('art').files[0]; $('art').value = '';
  if (!file) return;
  $('add').disabled = true;
  try {
    picked = await thumbnail(file,768);
    $('paint').value = analyzeArt(picked);
    $('hang').textContent = 'Art ready · Replace';
    const ratio = picked.width/picked.height;
    const h = Math.min(1.1,1.25/ratio);
    fields.h.value = round(h); fields.w.value = round(h*ratio);
    suggestPosition(true);
    $('problem').textContent = '';
  } catch(e) { $('problem').textContent = e.message; }
  finally { $('add').disabled = false; }
};
function analyzeArt(image) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const c = canvas.getContext('2d');
  c.drawImage(image,0,0,1,1);
  return '#'+[...c.getImageData(0,0,1,1).data.slice(0,3)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
$('add').onclick = () => {
  const kind = $('kind').value, key = kind==='art' ? 'art' : 'openings';
  const obj = {wall:Number($('wall').value), x:value(fields.x), y:value(fields.y), width:value(fields.w), height:value(fields.h),
    ...(kind==='art' ? {color:$('paint').value} : {kind})};
  const err = update({...room,[key]:[...room[key],obj]},kind==='art' ? [...artImages,picked] : artImages);
  if (!err && kind==='art') { picked = null; $('hang').textContent = 'Choose art'; }
  if (!err && kind==='art') suggestPosition(true);
  $('problem').textContent = err;
};
function mode(overview) {
  viewer.mode(overview ? 'overview' : 'walk');
  $('walk').setAttribute('aria-pressed',String(!overview));
  $('overview').setAttribute('aria-pressed',String(overview));
  $('gesture').textContent = overview ? 'Drag to orbit your room.' : 'Drag to look. Tap the floor to walk or use the arrow keys.';
  $('pad').hidden = overview;
}
$('walk').onclick = () => mode(false);
$('overview').onclick = () => mode(true);
$('reset').onclick = () => viewer.reset();
for (const b of $('pad').children) {
  let timer;
  const args = b.dataset.move.split(',').map(Number);
  const move = () => viewer.move(args[0]*.15,args[1]*.15);
  const stop = () => clearInterval(timer);
  b.onpointerdown = e => {
    b.setPointerCapture(e.pointerId);
    stop(); move(); timer = setInterval(move,80);
  };
  b.onclick = e => { if (!e.detail) move(); };
  b.onlostpointercapture = b.onpointerup = b.onpointercancel = stop;
  window.addEventListener('blur',stop);
}
let rendering=0;
$('render').onclick = () => renderViews(false);
async function renderViews(automatic) {
  const request=++rendering;
  if (!automatic) working = true;
  $('render').disabled = true;
  $('proofs').replaceChildren();
  try {
    const start = room;
    await viewer.ready;
    for (const [i,name] of ['Front','Reverse','Overview'].entries()) {
      $('render').textContent = 'Rendering '+(i+1)+' / 3…';
      await pause();
      if (start!==room || step!==2 || request!==rendering) return;
      const link = create('a',name+' ↓'), img = new Image();
      link.download = 'Room-'+name+'.jpg';
      img.src = link.href = viewer.snapshot(i);
      img.alt = name+' view';
      link.prepend(img);
      $('proofs').append(link);
    }
    if(!automatic) $('proofs').scrollIntoView({block:'center'});
  } catch { notice('Could not render. Try again after the 3D preview recovers.'); }
  finally {
    if (!automatic) working = false;
    if (request===rendering) {$('render').disabled = false; $('render').textContent = 'Render 3 views';}
  }
}
$('toStudio').onclick=async()=>{
  if(working || !room)return;
  const plan=portablePlan();
  const hideFurniture=!!reviewModel?.hasStored;
  if(hideFurniture)plan.furnishings=reviewModel.allItems;
  const issue=problem(plan);
  if(issue)return notice(issue);
  const button=$('toStudio'), error=$('transferError');
  working=button.disabled=true;
  button.textContent='Saving your draft…';
  error.hidden=true;
  $('explore').inert=true;
  try {
    const {createScannedStudioProject}=await import('../src/services/scannedStudioProject.ts');
    const path=await createScannedStudioProject(plan,profile.title,{...studioOverrides,hideFurniture});
    location.assign(path);
  } catch {
    error.textContent='Could not open Studio. Keep this page open, check device storage or download the plan before leaving.';
    error.hidden=false;
  } finally {
    $('explore').inert=working=button.disabled=false;
    button.textContent='Open in Studio　→';
  }
};
async function save(share) {
  const plan=portablePlan();
  const err = problem(plan);
  if (err) return notice(err);
  const file = new File([JSON.stringify(plan,null,2)],'Room-'+Date.now()+'.json',{ type:'application/json' });
  if (share && navigator.canShare?.({files:[file]})) {
    try { await navigator.share({files:[file]}); return; }
    catch(e) { if (e.name==='AbortError') return; }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
$('save').onclick = () => save(false);
$('share').onclick = () => save(true);
const profile = profileControls(portablePlan,record => load(record.plan,record));
