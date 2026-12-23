import './style.css';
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
  if ((room || shots.data().some(Boolean)) && !confirm('Leave Room Lab? Save a plan first to keep measurements. Photos stay in this tab only.')) {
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
  estimate = estimateRoom(usePhotos ? shots.data() : [],specified);
  if (!fresh && prior) {
    for (const k of ['walls','floor','ceiling']) estimate[k] = prior[k];
  }
  if (fresh && !usePhotos && room) {
    estimate.walls = [...room.walls]; estimate.floor = room.floor; estimate.ceiling = room.ceiling;
  }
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
  if (!room && !shots.data().some(Boolean)) return notice('Choose a photo or try the sample first.');
  if (step===1) return;
  show(1);
  $('restore').hidden = !room;
  $('clear').textContent = usePhotos ? 'Use photo estimates' : 'Use defaults';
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
function load(plan,record) {
  const error = problem(plan);
  if (error) return notice(error);
  if ((room || shots.data().some(Boolean)) && !confirm('Switch plans? Current measurements and decorations will be replaced.')) return;
  room = plan;
  profile.link(record);
  artImages = plan.art.map(()=>null);
  wallImages = []; picked = null;
  $('hang').textContent = 'Choose art';
  specified = Object.fromEntries(dimensions.map(k=>[k,plan[k]]));
  usePhotos = false; estimate = null;
  $('prompt').value = '';
  $('texture').checked = false;
  toScale();
  if (record) {
    // Keep imported millimetre precision when the editor first opens the room.
    Object.assign(estimate,specified);
    for (const k of dimensions) controls[k].input.value = plan[k];
    enter();
  }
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
function update(next,images=artImages) {
  const error = problem(next);
  if (error) return error;
  viewer?.update(next,images,wallImages);
  room = next; artImages = images;
  profile.reflect();
  $('proofs').replaceChildren();
  $('summary').textContent = `${room.width} × ${room.depth} × ${room.height} m · ${round(room.width*room.depth)} m²`;
  $('items').replaceChildren();
  for (const key of ['art','openings']) room[key].forEach((o,i) => {
    const line = create('div',`${faces[o.wall]} · ${o.kind || 'Artwork'} · ${o.width} × ${o.height} m`);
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
async function enter() {
  if (working || step!==1) return;
  if ($('dims').querySelector('[aria-invalid]')) return notice('Correct the highlighted measurement first.');
  const sizes = {...estimate};
  delete sizes.sources;
  const next = room ? resize(room,sizes) : { version:1,...sizes,art:[],openings:[] };
  for (const input of $('suggestions').querySelectorAll(':checked')) {
    const i = Number(input.value);
    next.openings.push(projected(shots.hints()[i],next,i));
  }
  const error = problem(next);
  if (error) return notice(error+' Restore the previous size or remove the item in Explore.');
  working = true;
  $('build').disabled = true;
  notice('Preparing 3D preview…');
  try {
    wallImages = $('texture').checked ? shots.projections() : [];
    if (!viewer) {
      const { createViewer } = await import('./view.mjs');
      viewer = createViewer($('scene'), state=> notice(state==='lost' ? 'Graphics paused. Waiting for recovery…':''));
    }
    show(2);
    update(next);
    mode(false); viewer.reset(); presets();
  } catch {
    show(1);
    notice('3D preview unavailable. Check WebGL 2 support or try again with fewer photos.');
  } finally { working = false; $('build').disabled = false; }
}
$('build').onclick = enter;
for (const b of document.querySelectorAll('[data-step]')) b.onclick = () => {
  const n = Number(b.dataset.step);
  if (working || shots.busy() || n===step) return;
  if (n===0) show(0);
  else if (n===1 || step===0) toScale();
  else enter();
};

const fields = {};
for (const [id,label] of [['w','Width (m)'],['h','Height (m)'],['x','Centre from left (m)'],['y','Centre above floor (m)']])
  fields[id] = numeric('placement','item-'+id,label);
faces.forEach((name,i) => $('wall').add(new Option(name,String(i))));
function presets() {
  const art = $('kind').value==='art', door = $('kind').value==='door';
  const w = span(room,Number($('wall').value));
  $('artTools').hidden = !art;
  $('add').textContent = 'Place '+(art ? 'artwork' : $('kind').value);
  const height = Math.min(room.height,art ? 1.05 : door ? 2.1 : 1.25);
  fields.h.value = height; fields.w.value = art ? .85 : door ? .9 : 1.2;
  fields.x.value = round(w/2);
  fields.y.value = door ? height/2 : round(Math.min(room.height-height/2,1.45));
  fields.y.disabled = door;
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
$('render').onclick = async () => {
  working = true;
  $('render').disabled = true;
  $('proofs').replaceChildren();
  try {
    const start = room;
    await viewer.ready;
    for (const [i,name] of ['Front','Reverse','Overview'].entries()) {
      $('render').textContent = 'Rendering '+(i+1)+' / 3…';
      await pause();
      if (start!==room) return;
      const link = create('a',name+' ↓'), img = new Image();
      link.download = 'Room-'+name+'.jpg';
      img.src = link.href = viewer.snapshot(i);
      img.alt = name+' view';
      link.prepend(img);
      $('proofs').append(link);
    }
    $('proofs').scrollIntoView({block:'center'});
  } catch { notice('Could not render. Try again after the 3D preview recovers.'); }
  finally { working = false; $('render').disabled = false; $('render').textContent = 'Render 3 views'; }
};
async function save(share) {
  const err = problem(room);
  if (err) return notice(err);
  const file = new File([JSON.stringify(room,null,2)],'Room-'+Date.now()+'.json',{ type:'application/json' });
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
const profile = profileControls(() => room,record => load(record.plan,record));
