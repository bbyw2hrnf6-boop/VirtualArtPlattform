import { analyzePhoto, isDuplicate, rectifyPhoto, suggestOpening } from './measure.mjs';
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
  const slots = Array(8).fill(null);
  let current = 0, reading = false;
  const buttons = names.map((name,i) => {
    const button = document.createElement('button'), title = document.createElement('span');
    button.append(title);
    $(i < 4 ? 'walls' : 'corners').append(button);
    button.onclick = () => { if (!reading) { current = i; draw(); notice(''); } };
    return button;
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
    const slot = slots[current], wall = current < 4;
    buttons.forEach((b,i) => {
      b.setAttribute('aria-pressed',String(i===current));
      b.lastChild.textContent = names[i] + (slots[i]?.analysis.aspect ? ' ✓' : '');
      b.setAttribute('aria-label', names[i] + (slots[i] ? ' photo' : ' empty'));
      if (slots[i]) b.prepend(slots[i].image);
      else b.querySelector('canvas')?.remove();
    });
    const total = slots.filter(Boolean).length;
    $('nextShot').hidden = total === 8;
    $('snap').disabled = $('pick').disabled = reading || total === 8;
    $('count').textContent = slots.slice(0,4).filter(Boolean).length + ' of 4';
    $('scale').disabled = reading || !total;
    $('counter').textContent = `0${current+1} / 08`;
    $('face').textContent = wall ? names[current]+' wall' : 'Face the '+names[current].replace(/ R$/,' right').replace(/ L$/,' left').toLowerCase()+' corner';
    $('instruction').textContent = wall ? 'Face the wall straight on. Include all four corners, floor and ceiling. Use 1× in landscape.' :
      'Stand in the opposite corner. Frame both walls with the floor and ceiling for better colour samples.';
    $('guide').toggleAttribute('hidden', !!slot);
    $('frame').hidden = $('markTools').hidden = !slot;
    $('undo').hidden = !wall;
    Array.from($('planes').children).forEach((el,i) => el.classList.toggle('active',
      wall ? current===i : [current-4,(current-3)%4].includes(i)));
    $('arrow').setAttribute('transform', `rotate(${(current%4)*90-(wall ? 45 : 0)} 240 190)`);
    if (!slot) return;
    mark(slot);
    $('undo').disabled = !slot.quad.length;
    const hints = slot.analysis.flags.map(f => warnings[f]);
    if (slots.some(s => s && s!==slot && isDuplicate(s.analysis,slot.analysis))) hints.push('possible duplicate');
    const tip = !wall ? 'Corner added.' : slot.quad.length < 4 ?
      'Optional · Tap the '+points[slot.quad.length]+' corner of this wall ('+(slot.quad.length+1)+'/4) to estimate proportions.' :
      slot.analysis.aspect ? 'Wall marked. Add a measurement on Scale.' : 'Undo the last point to correct the outline.';
    $('markHelp').textContent = tip + (hints.length ? ' Check photo — '+hints.join(', ')+'.' : '') +
      (total===8 ? ' All shots filled. Remove one to replace it.' : ' Next photo goes to '+names[emptySlots()[0]]+'.');
  }

  function emptySlots() {
    return slots.map((_,i) => (current+i)%8).filter(i => !slots[i]);
  }

  async function add(input) {
    if (reading || !input.files?.length) return;
    const files = Array.from(input.files);
    input.value = '';
    const queue = emptySlots();
    reading = true;
    const errors = [];
    let last = current;
    for (const id of ['sample','open','snap','pick','remove','undo','scale']) $(id).disabled = true;
    try {
      for (let i=0; i<files.length && queue.length; i++) {
        notice('Reading photo '+(i+1)+' of '+files.length+' on this device…');
        try {
          const image = await thumbnail(files[i], i<4 ? 1200 : 960);
          const analysis = analyzePhoto(pixels(image));
          last = queue.shift();
          slots[last] = { image, analysis, quad:[] };
          change();
        } catch (e) { errors.push(e.message); }
        if (!queue.length && i+1<files.length) errors.push('No empty slots left. Remove a shot to replace it.');
      }
      current = last;
    } finally {
      reading = false;
      for (const id of ['sample','open','snap','pick','remove','undo','scale']) $(id).disabled = false;
      notice([...new Set(errors)].join(' '));
      draw();
    }
  }

  function analyse() {
    const s = slots[current], values = pixels(s.image);
    s.analysis = analyzePhoto(values,s.quad.length===4 ? s.quad : undefined);
    s.hint = s.analysis.aspect ? suggestOpening(values,s.quad) : null;
    s.rectified = null;
    draw();
    change();
  }
  canvas.onclick = e => {
    const s = slots[current];
    if (!s || current>=4 || s.quad.length===4 || reading) return;
    const rect = canvas.getBoundingClientRect();
    s.quad.push([(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height]);
    analyse();
  };
  $('undo').onclick = () => { slots[current].quad.pop(); analyse(); };
  $('remove').onclick = () => { slots[current] = null; change(); draw(); };
  $('nextShot').onclick = () => { if (!reading) { current = emptySlots()[0] ?? current; draw(); notice(''); } };
  $('snap').onclick = () => $('camera').click();
  $('pick').onclick = () => $('files').click();
  for (const id of ['files','camera']) $(id).onchange = () => add($(id));
  draw();
  return {
    busy: () => reading,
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
