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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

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
    expect(fetcher).toHaveBeenLastCalledWith(root+'mesh.bin', expect.objectContaining({signal: expect.any(AbortSignal)}));
    expect(progress).toEqual([25,75]);
  });

  it.each(['resume', 'restart', 'bad range', 'compressed'])('recovers a partial file (%s) and counts each byte once', async mode => {
    const progress: number[] = [];
    const requests: RequestInit[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!url.endsWith('.bin')) return Response.json(model);
      requests.push(init);
      if (requests.length === 1) {
        const headers = new Headers({'Accept-Ranges': 'bytes'});
        if (mode === 'compressed') headers.set('Content-Encoding', 'br');
        return new Response(bytes.slice(0,12), { headers });
      }
      if (requests.length === 2 && mode !== 'restart' && mode !== 'compressed') {
        const start = mode === 'bad range' ? 0 : 12;
        return new Response(bytes.slice(start), {
          status: 206, headers: { 'Content-Range': `bytes ${start}-35/36` },
        });
      }
      return stream(bytes);
    });
    const result = await loadShowcaseModel(root,'demo.gltf',new AbortController().signal,n=>progress.push(n));
    expect(result.failed).toBe(false);
    expect(requests).toHaveLength(mode === 'bad range' ? 3 : 2);
    expect(requests[1].cache).toBe('reload');
    expect(requests[1].headers).toEqual(mode === 'compressed' ? undefined : { Range: 'bytes=12-' });
    expect(requests[2]?.headers).toBeUndefined();
    expect(progress).toEqual([25,75]);
  });

  it('recovers a truncated manifest and a transient server failure independently', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('{"asset":{"version":"2.0"}'))
      .mockResolvedValueOnce(Response.json(model))
      .mockResolvedValueOnce(new Response(null, {status:503}))
      .mockResolvedValueOnce(stream(bytes));
    vi.stubGlobal('fetch',fetcher);
    const result = await loadShowcaseModel(root,'demo.gltf',new AbortController().signal,vi.fn());
    expect(result.failed).toBe(false);
    expect(fetcher.mock.calls.map(c=>c[0])).toEqual(['demo.gltf','demo.gltf','mesh.bin','mesh.bin'].map(s=>root+s));
  });

  it('restarts a hung request, but does not restart healthy ongoing transfers', async () => {
    vi.useFakeTimers();
    let attempts = 0;
    vi.stubGlobal('fetch', async (url: string, {signal}: RequestInit) => {
      if (!url.endsWith('.bin')) return new Response(new ReadableStream({
        start(c) {
          signal!.addEventListener('abort', () => c.error(signal!.reason));
          const json = new TextEncoder().encode(JSON.stringify(model));
          setTimeout(() => c.enqueue(json.slice(0,20)), 18_000);
          setTimeout(() => { c.enqueue(json.slice(20)); c.close(); }, 36_000);
        },
      }));
      if (++attempts === 1) return new Promise((_,reject) => {
        signal!.addEventListener('abort', () => reject(signal!.reason));
      });
      return new Response(new ReadableStream({
        start(c) {
          signal!.addEventListener('abort', () => c.error(signal!.reason));
          setTimeout(() => c.enqueue(bytes.slice(0,12)), 18_000);
          setTimeout(() => { c.enqueue(bytes.slice(12)); c.close(); }, 36_000);
        },
      }));
    });
    const pending = loadShowcaseModel(root,'demo.gltf',new AbortController().signal,vi.fn());
    await vi.advanceTimersByTimeAsync(36_000 + 24_999);
    expect(attempts).toBe(1);
    await vi.advanceTimersByTimeAsync(37_000);
    expect((await pending).failed).toBe(false);
    expect(attempts).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('immediately stops on leaving the page or a permanent HTTP error', async () => {
    const controller = new AbortController();
    const fetcher = vi.fn(async (_url: string, {signal}: RequestInit) => {
      if (controller.signal.aborted) return new Response(null, {status:404});
      controller.abort();
      signal!.throwIfAborted();
    });
    vi.stubGlobal('fetch', fetcher);
    await expect(loadShowcaseModel(root,'demo.gltf',controller.signal,vi.fn())).rejects.toMatchObject({name:'AbortError'});
    await expect(loadShowcaseModel(root,'demo.gltf',new AbortController().signal,vi.fn())).rejects.toThrow('404');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('flags an exhausted texture-only failure even when Three substitutes a null texture', async () => {
    vi.stubGlobal('self',globalThis);
    vi.spyOn(console,'error').mockImplementation(()=>{});
    const textured = {
      ...model, meshes:[{primitives:[{attributes:{POSITION:0}, material:0}]}],
      materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}],
      textures:[{source:0}], images:[{bufferView:1,mimeType:'image/png'}],
      bufferViews:[...model.bufferViews,{buffer:1,byteLength:24}],
      buffers:[model.buffers[0],{uri:'atlas.bin',byteLength:24}],
    };
    const fetcher = vi.fn(async (url:string) => {
      if (url.endsWith('atlas.bin')) throw new TypeError('Connection dropped');
      return url.endsWith('mesh.bin') ? stream(bytes) : Response.json(textured);
    });
    vi.stubGlobal('fetch',fetcher);
    const result = await loadShowcaseModel(root,'demo.gltf',new AbortController().signal,vi.fn());
    expect(result.failed).toBe(true);
    expect(fetcher.mock.calls.filter(([url])=>url.endsWith('atlas.bin'))).toHaveLength(3);
    expect(fetcher).toHaveBeenCalledTimes(5);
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
