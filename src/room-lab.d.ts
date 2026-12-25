declare module '*room-lab/plan.mjs' {
  export function problem(plan: unknown): string;
}

declare module '*room-lab/furnish.mjs' {
  import type { BufferGeometry, Material, Object3D, Texture } from 'three';
  type Plan = Extract<import('./services/roomPlans').RoomPlan, {version: 2}>;
  type Layer = {
    use: (texture: Texture) => Texture;
    add: (parent: Object3D, geometry: BufferGeometry, material: Material) => void;
  };
  export function wallFace(width: number, height: number, openings: Plan['openings']): BufferGeometry;
  export function windowSky(): Texture;
  export function furnish(items: Plan['furnishings'], walls: Object3D[], parent: Object3D, layer: Layer, compact: boolean): void;
  export function stucco(plan: Plan, walls: Object3D[], parent: Object3D, layer: Layer): void;
}
