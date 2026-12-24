import { initCamera } from './camera.mjs';
import { analyzePhoto, rectifyPhoto, suggestOpening } from './measure.mjs';
import { faces } from './plan.mjs';

const $ = id => document.getElementById(id);
const names = [...faces, 'Front R', 'Back R', 'Back L', 'Front L'];
const points = ['top left','top right','bottom right','bottom left'];
const warnings = { dark:'very dark', bright:'overexposed', blurry:'possibly blurred', flat:'low contrast',
  'invalid-quad':'unclear perspective, try a straighter shot or mark again' };
const pixels = canvas => canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);

export async function thumbnail(file, limit) {
  if (file.size > 25 * 1024 * 1024 || !/\.(jpe?g|jfif|png|heic|heif|avif|webp)$/i.test(file.name) &&
      !/^image\/(jpeg|png|heic|heif|avif|webp)$/i.test(file.type))
    throw new Error('Choose a photo up to 25 MB. JPEG works across devices.');
  const url = URL.createObjectURL(file), image = new Image();
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, limit / Math.max(image.naturalWidth,image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1,Math.round(image.naturalHeight * scale));
    const c = canvas.getContext('2d', { willReadFrequently:true });
    c.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch {
    throw new Error('Photo could not be decoded. Try a smaller JPEG or PNG.');
  } finally { URL.revokeObjectURL(url); image.removeAttribute('src'); }
}

export function captures(notice, change) {
  const series=[];
  let slots=Array(8).fill(null), current=0, reading=false, certain=false, adjusted=false;
  const cameraOpen=initCamera(()=>series.length,add,notice);
  const buttons=names.map((name,i)=>{
    const button=document.createElement('button'), title=document.createElement('span');
    button.append(title);
    $(i<4?'walls':'corners').append(button);
    $('position').add(new Option(name,String(i)));
    button.onclick=()=>{
      if(!reading && slots[i]) {
        current=i; draw();
        if (matchMedia('(max-width:800px)').matches) $('frame').scrollIntoView({block:'center'});
      }
    };
    return button;
  });
  const intro=$('instruction').textContent;
  const headline=$('face').textContent;
  const progress=names.map(()=>{
    const el=document.createElement('i'); $('progress').append(el);return el;
  });
  const canvas = $('photo');
  function mark(slot) {
    const { image, quad } = slot;
    canvas.width = image.width;
    canvas.height = image.height;
    const c = canvas.getContext('2d');
    c.drawImage(image,0,0);
    const size = Math.max(canvas.width,canvas.height) / 42;
    c.lineWidth = size / 6;
    c.strokeStyle = '#d9ff43';
    c.fillStyle = '#d9ff432f';
    c.beginPath();
    for (const [x,y] of quad) c.lineTo(x*canvas.width,y*canvas.height);
    if (quad.length === 4) { c.closePath(); c.fill(); }
    c.stroke();
    c.font = 'bold ' + size + 'px sans-serif';
    c.textAlign = 'center';
    quad.forEach(([x,y],i) => {
      c.beginPath();
      c.arc(x*canvas.width,y*canvas.height,size*.85,0,2*Math.PI);
      c.fillStyle = '#d9ff43';
      c.fill();
      c.fillStyle = '#191b17';
      c.fillText(String(i+1),x*canvas.width,y*canvas.height+size*.35);
    });
  }

  function draw() {
    const total=series.length;
    const slot=slots[current], wall=current<4;
    buttons.forEach((b,i)=>{
      const s=slots[i];
      b.disabled=!s || reading;
      b.setAttribute('aria-pressed',String(i===current && !!s));
      b.lastChild.textContent=names[i]+(wallReady(i)?' ✓':'');
      b.setAttribute('aria-label',names[i]+(s?' photo '+(series.indexOf(s)+1):' empty'));
      const prior=b.querySelector('canvas');
      if(prior && prior!==s?.image)prior.remove();
      if(s && s.image!==prior)b.prepend(s.image);
      progress[i].classList.toggle('filled',i<total);
    });
    $('startScan').hidden=$('otherWays').hidden=!!slot;
    $('scale').hidden=$('instruction').hidden=$('face').hidden=!slot;
    $('position').value=String(current);
    $('snap').disabled=$('pick').disabled=$('native').disabled=reading || total===8;
    $('scale').disabled=reading || !total;
    $('count').textContent=total+' of 8 photos';
    $('guide').toggleAttribute('hidden',!!slot);
    $('frame').hidden=$('markTools').hidden=$('layout').hidden=!slot;
    $('counter').textContent=slot?`${names[current]} · Photo ${series.indexOf(slot)+1}`:'4 walls + ceiling';
    $('face').textContent=!slot ? headline : total<8 ? 'Your photo series' : 'Your room layout';
    $('instruction').textContent=!slot?intro:adjusted?'Using your adjustments. Adding more photos will sort the series again.':
      certain?'The wall and corner views line up. Check the preview or continue to scale.':
      total<4?'Add overlapping views to link the walls. You can also continue with a partial room.':
      'Some views look alike or lack overlap. Check the suggested order below. You can continue as it is.';
    $('redraw').hidden=$('undo').hidden=!wall;
    $('sort').disabled=reading;
    if(!slot)return;
    mark(slot);
    $('undo').disabled=!slot.quad.length;
    $('redraw').disabled=!slot.quad.length;
    const flags=slot.analysis.flags.map(f=>warnings[f]);
    const tip=!wall?'Connecting view · between two walls.':slot.quad.length<4?
      'Optional · Tap the '+points[slot.quad.length]+' corner to refine the outline ('+(slot.quad.length+1)+'/4).':
      slot.analysis.aspect?(slot.manual?'Wall marked.':'Wall edges detected automatically.'):'Check the wall outline or try a straighter shot.';
    $('markHelp').textContent=tip+(flags.length?' Check photo — '+flags.join(', ')+'.':'');
    const repeats=series.flatMap((s,i)=>s.duplicate?[i+1]:[]);
    $('quality').textContent=repeats.length?'Possible duplicate photos — '+repeats.join(', ')+'. Select a thumbnail, then choose Remove photo.':
      [0,1,2,3].filter(wallReady).length+' of 4 walls outlined. You can enter missing measurements on Scale.';
  }
  function wallReady(i){return i<4 && !!slots[i]?.analysis.aspect;}
  function analyse(s) {
    const values=pixels(s.image);
    s.analysis=analyzePhoto(values,s.quad.length===4?s.quad:undefined);
    s.hint=s.analysis.aspect?suggestOpening(values,s.quad):null;
    s.rectified=null;
  }
  function place(next) {
    slots=next;
    slots.forEach((s,i)=>{
      if(!s)return;
      const quad=i>=4?[]:s.manual??s.outline.quad??[];
      if(s.quad!==quad){
        s.quad=quad;
        analyse(s);
      }
    });
    change();
  }
  async function add(files) {
    if(reading)return;
    reading=true;
    const errors=[];
    const locked=['sample','open','snap','pick','native','remove','undo','redraw','scale','swap','sort'];
    for(const id of locked)$(id).disabled=true;
    try {
      const roomLeft=8-series.length;
      const {describe,matchSeries}=await import('./recognise.mjs');
      for(const [i,file] of files.entries()){
        if(series.length===8){ errors.push('Eight photos fit. Remove a photo to replace it.');break; }
        notice('Matching views on this device · '+(i+1)+' / '+Math.min(files.length,roomLeft));
        await new Promise(resolve=>setTimeout(resolve,0));
        try {
          const image=file instanceof HTMLCanvasElement ? file : await thumbnail(file,1200);
          const input=pixels(image), analysis=analyzePhoto(input);
          series.push({image,quad:[],...describe(input,analysis)});
        }catch(e){errors.push(e.message);}
      }
      if(!series.length)return;
      if(files.length && series.length===8-roomLeft)return;
      const result=matchSeries(series);
      certain=result.reliable;
      adjusted=false;
      place(result.order.map(i=>series[i]??null));
      current=0;
    } catch {errors.push('Could not load automatic matching. Please try again.');}
    finally {
      reading=false;
      for(const id of locked)$(id).disabled=false;
      draw();
      notice([...new Set(errors)].join(' '));
    }
  }
  function manual(quad) {
    const s=slots[current];
    s.manual=s.quad=quad;
    analyse(s);
    change(); draw();
  }
  canvas.onclick=e=>{
    const s=slots[current];
    if(!s || current>=4 || s.quad.length===4 || reading)return;
    const rect=canvas.getBoundingClientRect();
    manual([...s.quad,[(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height]]);
  };
  $('undo').onclick=()=>manual(slots[current].quad.slice(0,-1));
  $('redraw').onclick=()=>manual([]);
  $('swap').onclick=()=>{
    const i=Number($('position').value);
    if(i===current || reading)return;
    const next=slots.slice();
    [next[i],next[current]]=[next[current],next[i]];
    adjusted=true;
    current=i;
    place(next);
    draw();
  };
  $('sort').onclick=()=>add([]);
  $('remove').onclick=()=>{
    const s=slots[current];
    series.splice(series.indexOf(s),1);
    s.image.width=s.image.height=1;
    slots[current]=null;
    if(series.length && !adjusted){void add([]);return;}
    current=Math.max(0,slots.findIndex(Boolean));
    change(); draw(); notice('');
  };
  $('pick').onclick=()=>$('files').click();
  for(const id of ['files','camera'])$(id).onchange=()=>{
    const files=Array.from($(id).files);
    $(id).value='';
    if(files.length)void add(files);
  };
  draw();
  return {
    busy: () => reading || cameraOpen(),
    data: () => slots.map(s => s?.analysis),
    hints: () => slots.slice(0,4).map(s => s?.hint),
    projections: () => slots.slice(0,4).map(s => {
      if (!s?.analysis.aspect) return null;
      if (!s.rectified) {
        const r = rectifyPhoto(pixels(s.image),s.quad);
        if (!r) return null;
        const out = document.createElement('canvas');
        out.width = r.width; out.height = r.height;
        out.getContext('2d').putImageData(new ImageData(r.data,r.width,r.height),0,0);
        s.rectified = out;
      }
      return s.rectified;
    })
  };
}
