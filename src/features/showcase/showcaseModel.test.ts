import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadShowcaseModel } from './showcaseModel';

const root = '/assets/demo/';
const geometry = new Float32Array([0,0,0, 1,0,0, 0,1,0]);
const bytes = new Uint8Array(geometry.buffer);
const model = {
  asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{mesh: 0}],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0,0,0], max: [1,1,0] }],
  bufferViews: [{ buffer: 0, byteLength: bytes.length }],
  buffers: [{ uri: 'mesh.bin', byteLength: bytes.length }, { byteLength: 90000 }],
};
const stream = (data: Uint8Array, size = data.byteLength) => new Response(new ReadableStream({
  start(c) { c.enqueue(data.slice(0,12)); c.enqueue(data.slice(12)); c.close(); },
}), { headers: { 'Content-Length': String(size) } });

afterEach(() => vi.unstubAllGlobals());

describe('showcase model downloads', () => {
  it('counts external geometry once and excludes virtual meshopt buffers', async () => {
    const signal = new AbortController().signal;
    const fetcher = vi.fn(async (url: string) => url.endsWith('.bin') ? stream(bytes) : Response.json(model));
    vi.stubGlobal('fetch', fetcher);
    const progress: number[] = [];
    const result = await loadShowcaseModel(root,'demo.gltf?v=2',signal,n=>progress.push(n));
    expect(result.scene.children).toHaveLength(1);
    expect(result.failed).toBe(false);
    expect(fetcher.mock.calls.map(c=>c[0])).toEqual([root+'demo.gltf?v=2',root+'mesh.bin']);
    expect(fetcher).toHaveBeenLastCalledWith(root+'mesh.bin',{signal});
    expect(progress).toEqual([25,75]);
  });

  it('streams compressed transfers by their decoded glTF length', async () => {
    const resource = stream(bytes, 19);
    resource.headers.set('Content-Encoding','br');
    vi.stubGlobal('fetch', (url: string) => url.endsWith('.bin') ? resource : Response.json(model));
    const progress: number[] = [];
    await loadShowcaseModel(root,'demo.gltf',new AbortController().signal,n=>progress.push(n));
    expect(progress).toEqual([25,75]);
  });

  it('refuses truncated transfers and never reports ready', async () => {
    vi.stubGlobal('fetch', () => stream(bytes, 48));
    const progress = vi.fn();
    await expect(loadShowcaseModel(root,'demo.glb',new AbortController().signal,progress)).rejects.toThrow('Truncated');
    expect(progress).not.toHaveBeenCalledWith(100);
  });

  it('supports transfers without a content length and embedded buffers', async () => {
    const doc = { ...model, buffers: [{ byteLength: bytes.length }] };
    const json = new TextEncoder().encode(JSON.stringify(doc));
    const buffer = new ArrayBuffer(28 + Math.ceil(json.length/4)*4 + bytes.length);
    const words = new Uint32Array(buffer), content = new Uint8Array(buffer);
    const length = buffer.byteLength - bytes.length - 28;
    words.set([0x46546c67,2,buffer.byteLength,length,0x4e4f534a]);
    content.fill(32,20,20+length); content.set(json,20);
    words.set([bytes.length,0x004e4942],(20+length)/4);
    content.set(bytes,buffer.byteLength-bytes.length);
    vi.stubGlobal('fetch', () => new Response(buffer));
    const progress: number[] = [];
    const result = await loadShowcaseModel(root,'demo.glb',new AbortController().signal,n=>progress.push(n));
    expect(result.scene.children).toHaveLength(1);
    expect(progress).toEqual([75]);
    // Transfer length and decoded GLB size differ. Split the header across
    // chunks to verify that progress follows the latter throughout.
    vi.stubGlobal('fetch', () => new Response(new ReadableStream({
      start(c) {
        c.enqueue(content.slice(0, 4));
        c.enqueue(content.slice(4, buffer.byteLength / 2));
        c.enqueue(content.slice(buffer.byteLength / 2));
        c.close();
      },
    }), { headers: { 'Content-Encoding': 'br', 'Content-Length': '81' } }));
    progress.length = 0;
    await loadShowcaseModel(root,'demo.glb',new AbortController().signal,n=>progress.push(n));
    expect(progress).toEqual([37, 75]);
  });
});
