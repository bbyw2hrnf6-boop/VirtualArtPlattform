import * as THREE from "three";
import type { ArtworkPresentationMetrics } from "../artworkPresentation";

/** Four 45° mitres in one draw. Each rail runs along U so that both pairs
 * of stiles follow the grain, right around the return on the outside edge.
 * Recesses and light-catching cuts stay behind the colour-neutral print. */
export function createMountGeometry(metrics: ArtworkPresentationMetrics, mat = false) {
  const b = mat ? metrics.matBorder : metrics.frameBorder;
  if (!b) return new THREE.PlaneGeometry(metrics.imageWidth, metrics.imageHeight);
  const x = metrics.imageWidth / 2 + b + (mat ? 0 : metrics.matBorder);
  const y = metrics.imageHeight / 2 + b + (mat ? 0 : metrics.matBorder);
  const z = metrics.depth / 2;
  const cut = Math.min(.004, b * .16);
  // Inset from outside, depth, contact shading (linear colour).
  const profile = mat
    ? [[0,0,.62],[.012,0,1],[b-.003,0,1],[b,-.0015,.87]]
    : [[0,-z,.58],[0,z-cut,.95],[cut,z,1],[b*.76,z,1],[b*.9,z-cut,.78],[b,z-cut,.43]];
  const position: number[] = [], uv: number[] = [], color: number[] = [], indices: number[] = [];
  const corners = [[-1,-1],[1,-1],[1,1],[-1,1]];
  // Rail grain follows X or Y. The backing uses planar XY mapping.
  function vertex(i: number, inset: number, depth: number, tone: number, axis = 2) {
    const [sx,sy] = corners[i % 4];
    const px = sx * (x - inset), py = sy * (y - inset);
    position.push(px, py, depth);
    uv.push(axis === 1 ? py : px, axis === 2 ? py : (inset + depth) / b);
    color.push(tone,tone,tone);
  }
  function quad() {
    const n = position.length / 3;
    indices.push(n,n+1,n+2,n,n+2,n+3);
  }
  for (let i = 0; i < 4; i++) {
    for (let j = 1; j < profile.length; j++) {
      quad();
      for (const [rail, step] of [[i,j-1],[i+1,j-1],[i+1,j],[i,j]]) {
        const [inset, depth, tone] = profile[step];
        vertex(rail, inset, depth, tone, i % 2);
      }
    }
  }
  // An opaque backing keeps transparent pixels and the cutaway view legible.
  quad();
  for (let i = 0; i < 4; i++) vertex(i, b, profile.at(-1)![1], 1);
  if (!mat) {
    quad();
    for (let i = 3; i >= 0; i--) vertex(i, 0, -z, .74);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
