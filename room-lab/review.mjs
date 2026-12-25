import { analyzePhoto, isDuplicate } from './measure.mjs';
import { detectOutline } from './outline.mjs';
import { detectScene } from './detect.mjs';
import { span, round, resize as resizePlan } from './plan.mjs';
import { letters, opening, suggestions, fitDetail, modelProblem } from './model.mjs';
import { semanticDetails } from './semantic.mjs';
import { preview } from './preview.mjs';

const $ = id => document.getElementById(id);
const dialog = () => $('itemDialog');
const presets = {
  door:[.9,2.1], window:[1.2,1.25], sofa:[2,.85,.88],
  cabinet:[.95,1.6,.45], table:[1.4,.75,.8], bed:[1.6,.55,2],
};

// Keep original photos separate from both the clockwise series and saved plans.
export function scanPhotos(walls,ceiling,floor) {
  const slots = [];
  for (const image of walls) {
    const data=image.getContext('2d').getImageData(0,0,image.width,image.height);
    const quad=detectOutline(data).quad;
    const analysis=analyzePhoto(data,quad || undefined);
    const duplicate=slots.some(s=>isDuplicate(s.analysis,analysis));
    slots.push({image,analysis,duplicate,guided:true,quad:analysis.aspect ? quad : []});
  }
  return {walls,ceiling,floor,slots,analyses:slots.map(s=>s.duplicate?null:s.analysis)};
}

export function review(scan, initial) {
  const details=scan.saved ?? detectScene(initial,scan.slots,scan.ceiling,scan.floor);
  if (scan.frames) {
    const model=semanticDetails(initial,scan.frames);
    // Keep distinct conventional detections when the classifier abstains.
    const merge=(objects,basic)=>[...objects,...basic.filter(b=>!objects.some(o=>o.wall===b.wall && o.kind===b.kind))];
    details.openings=merge(model.openings,details.openings);
    details.furniture=merge(model.furniture,details.furniture);
    initial.walls=model.walls;
    if (!scan.floor && model.floor) details.floor=model.floor;
  }
  initial.floor=details.floor??initial.floor;
  initial.ceiling=details.ceiling;
  const sizes={...initial}; delete sizes.sources;
  let plan={version:1,...sizes,art:scan.saved?.art||[],openings:[]}, turn=0, editing;
  // A validated file is already a confirmed model. Filter only new guesses.
  let {openings,furniture}=scan.saved ?
    {openings:[...details.openings],furniture:[...details.furnishings]} : suggestions(plan,details);
  let stored=[];
  plan.openings=openings;
  $('stucco').checked=details.stucco;
  const fields={};
  $('detailFields').replaceChildren();
  $('detailWall').replaceChildren(...letters.map((letter,i)=>new Option('Wall '+letter,String(i))));
  for (const [k,name] of Object.entries({width:'Width (m)',height:'Height (m)',x:'Centre from left (m)',y:'Above floor (m)',depth:'Depth (m)',color:'Colour'})) {
    const label=document.createElement('label');
    label.textContent=name;
    const input=fields[k]=document.createElement('input');
    input.type=k==='color'?'color':'text';
    input.inputMode='decimal';
    input.id='detail-'+k;
    label.append(input);
    $('detailFields').append(label);
  }

  function draw() {
    preview($('draft'),plan,furniture,$('stucco').checked,turn);
    const items=[...plan.openings,...furniture];
    const count=(n,label)=>n+' '+label+(n===1?'':'s');
    const summary=[count(plan.openings.length,'opening'),count(furniture.length,'furniture item')];
    if ($('stucco').checked) summary.push('ceiling trim');
    const repeats=scan.slots.filter(s=>s.duplicate).length;
    $('sceneDescription').textContent=summary.join(' · ')+(repeats?' · Similar shots found. Check the photos.':'');
    $('draft').setAttribute('aria-label','Room model, '+summary.join(', '));
    $('placements').replaceChildren(...items.map(item=>{
      const b=document.createElement('button');
      b.textContent=letters[item.wall]+' · '+item.kind+'　'+Number(item.width.toFixed(2))+' × '+Number(item.height.toFixed(2))+' m';
      b.onclick=()=>edit(item);
      return b;
    }));
  }
  function fill(item) {
    const kind=$('detailKind').value;
    const wall=Number($('detailWall').value);
    const [width,height,depth]=presets[kind];
    const defaults={width:Math.min(width,span(plan,wall)),height:Math.min(height,plan.height),
      x:round(span(plan,wall)/2),y:Math.min(1.45,plan.height-height/2),depth:Math.min(depth||1,span(plan,wall+1)),color:'#927458'};
    for (const [k,input] of Object.entries(fields)) {
      input.parentElement.hidden=k==='y'?kind!=='window':(k==='color'||k==='depth') && opening(kind);
      input.value=item?.[k]??defaults[k];
    }
    $('detailError').textContent='';
  }
  function edit(item) {
    editing=item;
    $('detailKind').value=item?.kind||'door';
    $('detailWall').value=String(item?.wall||0);
    $('removeDetail').hidden=!item;
    fill(item);
    dialog().showModal();
  }
  function replace(item) {
    const next={...plan,openings:plan.openings.filter(o=>o!==editing)};
    const kept=furniture.filter(o=>o!==editing);
    if(item)(opening(item.kind)?next.openings:kept).push(item);
    const error=modelProblem(next,kept);
    if(error){$('detailError').textContent=error;return;}
    plan=next; furniture=kept;
    dialog().close(); draw();
    $('extend').focus({preventScroll:true});
  }
  $('detailKind').onchange=()=>fill();
  $('detailWall').onchange=()=>{fields.x.value=round(span(plan,Number($('detailWall').value))/2);};
  $('itemForm').onsubmit=e=>{
    e.preventDefault();
    const kind=$('detailKind').value,wall=Number($('detailWall').value);
    const read=k=>{
      const value=fields[k].value.trim().replace(',','.');
      return /^(?:\d+\.?\d*|\.\d+)$/.test(value)?Number(value):NaN;
    };
    const x=read('x'),width=read('width'),height=read('height');
    replace({kind,wall,x,width,height,...(opening(kind)?
      {y:kind==='door'?height/2:read('y')}:{depth:read('depth'),color:fields.color.value})});
  };
  $('extend').onclick=()=>edit();
  $('cancelDetail').onclick=()=>dialog().close();
  $('removeDetail').onclick=()=>replace();
  $('stucco').onchange=draw;
  $('rotate').onclick=()=>{turn=(turn+1)%4;draw();};
  function resize(estimate) {
    const sizes={...estimate}; delete sizes.sources;
    if (['width','depth','height'].some(k=>sizes[k]!==plan[k])) {
      const fit=item=>fitDetail(item,plan,sizes);
      plan.art=resizePlan(plan,sizes).art;
      plan.openings=plan.openings.map(fit);
      furniture=furniture.map(fit);
      stored=stored.map(fit);
    }
    plan={...plan,...sizes};
    draw();
  }
  draw();
  return {
    resize, draw, get plan(){return plan;}, get items(){return furniture;},
    get allItems(){return [...stored,...furniture];}, get hasStored(){return !!stored.length;},
    toggle(room) {
      // Validate against any openings and art added since the room was emptied.
      const next=stored.length ? [...stored,...furniture] : [];
      const error=modelProblem(room,next);
      if (error) return error;
      stored=stored.length ? [] : furniture;
      furniture=next;
      return '';
    },
    restore(room) {plan={...room};draw();},
    problem:()=>modelProblem(plan,furniture),
    dispose() {
      for (const id of ['detailKind','detailWall','extend','cancelDetail','removeDetail','stucco','rotate'])
        $(id).onclick=$(id).onchange=null;
      $('itemForm').onsubmit=null;
      $('placements').replaceChildren();
    },
  };
}
