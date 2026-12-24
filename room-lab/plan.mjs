// The only serializable state. Keep in lockstep with blender/room-lab/lab.py.
export const faces = ['Front', 'Right', 'Back', 'Left'];
export const dimensions = ['width', 'depth', 'height'];
export const span = (r, wall) => wall % 2 ? r.depth : r.width;
export const round = n => Math.round(n * 1000) / 1000;

const number = (n, low, high) => Number.isFinite(n) && n >= low && n <= high;
const colour = s => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
const has = (obj, keys) => {
  const required = keys.split(' ');
  return obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === required.length && required.every(key => Object.hasOwn(obj,key));
};

export function problem(r) {
  const extra=r?.version===2;
  const keys='version width depth height walls floor ceiling openings art';
  if (!has(r,extra ? keys+' furnishings stucco wallFinish floorFinish' : keys) || (!extra && r.version!==1) ||
      !Array.isArray(r.walls) || r.walls.length !== 4 || ![...r.walls, r.ceiling, r.floor].every(colour) ||
      !Array.isArray(r.openings) || !Array.isArray(r.art)) return 'Invalid Room Lab plan.';
  if (!number(r.width, 1.5, 30) || !number(r.depth, 1.5, 30) || !number(r.height, 2, 6))
    return 'Width and depth must be 1.5–30 m. Height must be 2–6 m.';
  if (r.openings.length > 12 || r.art.length > 16) return 'Limit of 12 openings or 16 artworks reached.';
  const placed = [];
  for (const key of ['openings', 'art']) for (const o of r[key]) {
    const art = key === 'art';
    if (!has(o, 'wall x y width height ' + (art ? 'color' : 'kind')) ||
        !(art ? colour(o.color) : ['window','door'].includes(o.kind)) ||
        !Number.isInteger(o.wall) || !number(o.wall, 0, 3)) return 'Invalid placement.';
    const w = span(r, o.wall), h = r.height, a = o.width / 2, b = o.height / 2;
    if (!number(o.width, .02, w) || !number(o.height, .02, h) ||
        !number(o.x, a - 1e-6, w - a + 1e-6) || !number(o.y, b - 1e-6, h - b + 1e-6))
      return `Keep the entire piece on the ${faces[o.wall]} wall (${w} × ${h} m).${placed.length ? ' Check previous placements too.' : ''}`;
    if (placed.some(p => p.wall === o.wall && Math.abs(p.x - o.x) < a + p.width / 2 - 1e-6 &&
        Math.abs(p.y - o.y) < b + p.height / 2 - 1e-6)) return 'Items overlap. Move the centre or choose another wall.';
    placed.push(o);
  }
  if (!extra) return '';
  if (!Array.isArray(r.furnishings) || typeof r.stucco!=='boolean' ||
      !['chalk','limestone','warm','travertine','charcoal'].includes(r.wallFinish) ||
      !['oak','walnut','parquet','concrete','marble','terrazzo'].includes(r.floorFinish))
    return 'Invalid room finishes.';
  return furnitureProblem(r,r.furnishings);
}

export function point(r, wall, x, inset = 0) {
  switch (wall) {
    case 0: return [x,inset];
    case 1: return [r.width-inset,x];
    case 2: return [r.width-x,r.depth-inset];
    default: return [inset,r.depth-x];
  }
}

function footprint(r, item) {
  const {wall,x,width,depth} = item;
  const [a,b] = point(r,wall,x-width/2);
  const [c,d] = point(r,wall,x+width/2,depth);
  return [Math.min(a,c),Math.min(b,d),Math.max(a,c),Math.max(b,d)];
}

export function furnitureProblem(r, furniture) {
  if (furniture.length > 12) return 'This room fits up to 12 pieces of furniture.';
  const boxes = [];
  for (const item of furniture) {
    if (!item) return 'Invalid furniture.';
    const {wall,x,width,height,depth} = item;
    if (!has(item,'kind wall x width height depth color') || !colour(item.color) ||
        !['sofa','bed','cabinet','table'].includes(item.kind) || !Number.isInteger(wall) || wall < 0 || wall > 3 ||
        ![x,width,height,depth].every(Number.isFinite) || Math.min(width,height,depth) < .1 ||
        height > r.height || depth > span(r,wall+1) || x < width/2-1e-6 || x+width/2 > span(r,wall)+1e-6)
      return 'Keep furniture inside the room. Minimum size is 10 cm.';
    const box = footprint(r,item);
    const [l,t,bottomX,bottomY] = box;
    if (boxes.some(([a,b,c,d]) => l < c-1e-6 && bottomX > a+1e-6 && t < d-1e-6 && bottomY > b+1e-6))
      return 'Furniture overlaps. Try another position or reduce the depth.';
    for (const o of [...r.openings,...r.art]) {
      if (o.y-o.height/2 >= height) continue;
      const [a,b,c,d] = footprint(r,{...o,depth:.03});
      if (l < c && bottomX > a && t < d && bottomY > b)
        return 'Keep doors, windows and artwork clear of furniture.';
    }
    boxes.push(box);
  }
  return '';
}

export function projected(hint, r, wall) {
  const length = span(r, wall);
  const height = round(hint.height * r.height);
  return { wall, kind: hint.kind, x: round((hint.x + hint.width / 2) * length),
    y: hint.kind === 'door' ? height / 2 : round((1 - hint.y - hint.height / 2) * r.height),
    width: round(hint.width * length), height };
}

export function resize(r, next) {
  if (dimensions.every(k => r[k] === next[k]))
    return { ...r, ...next, art: [...r.art], openings: [...r.openings] };
  // Rescale centers with the wall, preserving the physical size of each work.
  const scale = o => ({ ...o, x: round(o.x * span(next, o.wall) / span(r, o.wall)),
    y: o.kind === 'door' ? o.height / 2 : round(o.y * next.height / r.height) });
  return { ...r, ...next, art: r.art.map(scale), openings: r.openings.map(scale) };
}
