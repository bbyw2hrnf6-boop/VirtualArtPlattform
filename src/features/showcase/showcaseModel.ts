import { LoadingManager } from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Forest uses versioned files. Recover each one independently so a single
// interrupted connection cannot discard the other transfers or their decodes.
function downloadPart(url: string, signal: AbortSignal): Promise<string>;
function downloadPart(url: string, signal: AbortSignal, length: number, credit: (bytes: number) => void): Promise<ArrayBuffer>;
async function downloadPart(url: string, signal: AbortSignal, length = 0, credit?: (bytes: number) => void) {
  const data = new Uint8Array(length);
  let offset = 0, counted = 0, resume = false;
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw signal.reason;
    const request = new AbortController();
    const cancel = () => request.abort();
    signal.addEventListener('abort', cancel);
    // Reset on received bytes. Slow connections have no overall time limit.
    const watch = () => setTimeout(cancel, 25_000);
    let timer = watch();
    const range: boolean = resume && offset > 0 && offset < length;
    let transient = true;
    try {
      const response: Response = await fetch(url, {
        signal: request.signal,
        cache: attempt ? 'reload' : 'default',
        headers: range ? { Range: `bytes=${offset}-` } : undefined,
      });
      clearTimeout(timer);
      timer = watch();
      resume = false;
      if (!response.ok) {
        transient = response.status >= 500 || response.status === 408 || (range && response.status === 416);
        throw new Error(`Showcase download failed (${response.status})`);
      }
      const encoded = response.headers.has('Content-Encoding');
      if (response.status === 206) {
        if (!range || encoded || response.headers.get('Content-Range') !== `bytes ${offset}-${length - 1}/${length}`)
          throw new Error('Invalid showcase range');
      } else {
        // A CDN can ignore Range and return the full file.
        offset = 0;
      }
      resume = !encoded && response.headers.get('Accept-Ranges') === 'bytes';
      const decoder = length ? null : new TextDecoder('utf-8', { fatal: true });
      let manifest = '';
      const reader = response.body?.getReader();
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          clearTimeout(timer);
          timer = watch();
          if (decoder) {
            manifest += decoder.decode(value, { stream: true });
            continue;
          }
          data.set(value, offset);
          offset += value.length;
          if (offset > counted) {
            credit?.(offset - counted);
            counted = offset;
          }
        }
      }
      if (decoder) {
        manifest += decoder.decode();
        // Validate inside the retry boundary, even if a truncated response
        // stops at the closing brace of an inner object.
        JSON.parse(manifest);
        return manifest;
      }
      if (offset !== length) throw new Error('Truncated showcase resource');
      return data.buffer;
    } catch (error) {
      cancel();
      if (signal.aborted || !transient || attempt >= 2) throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
    await new Promise(resolve => setTimeout(resolve, attempt ? 750 : 200));
  }
}

// Only the GLB and the external, non-virtual buffers of a glTF count as
// transfer. Geometry and texture decoding can run as each buffer arrives.
export async function loadShowcaseModel(root: string, file: string, signal: AbortSignal, progress: (value: number) => void) {
  const split = file.includes('.gltf');
  let loaded = 0, total = 0, decoded = 0, images = 0, last = 0;
  function report() {
    const value = Math.floor(75 * (total ? loaded / total : 0) + (images ? 11 * decoded / images : 0));
    if (value > last && !signal.aborted) progress(last = Math.min(value, 86));
  }
  async function downloadGlb() {
    const response = await fetch(root + file, { signal });
    if (!response.ok) throw new Error('Missing showcase resource');
    if (!response.headers.get('Content-Encoding')) total = Number(response.headers.get('Content-Length'));
    let size = total;
    if (!response.body) {
      const buffer = await response.arrayBuffer();
      total = loaded = buffer.byteLength;
      report();
      return buffer;
    }
    const reader = response.body.getReader();
    let data = new Uint8Array(size || 12);
    let offset = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // On compressed or chunked transfers the decoded GLB length lives in
      // its 12-byte header. The first network chunk can be shorter than that.
      if (!size && offset + value.length >= 12) {
        data.set(value.subarray(0, 12 - offset), offset);
        const header = new DataView(data.buffer);
        size = total = header.getUint32(8, true);
        if (header.getUint32(0, true) !== 0x46546c67 || size < 12 || size > 256 * 1024 * 1024)
          throw new Error('Invalid showcase GLB header');
        const bytes = new Uint8Array(size);
        bytes.set(data);
        data = bytes;
      }
      data.set(value, offset);
      offset += value.length;
      loaded += value.length;
      report();
    }
    if (!size || offset !== size) throw new Error('Truncated showcase resource');
    return data.buffer;
  }

  const manager = new LoadingManager();
  let failed = false;
  manager.onProgress = () => { decoded++; report(); };
  // GLTFLoader can silently substitute null for an undecodable image.
  manager.onError = () => { failed = true; };
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
  loader.register(parser => {
    images = parser.json.images?.length ?? 0;
    if (split) {
      const buffers: { uri?: string; byteLength: number }[] = parser.json.buffers;
      const embedded = parser.loadBuffer.bind(parser);
      for (const buffer of buffers) if (buffer.uri) total += buffer.byteLength;
      parser.loadBuffer = i => {
        const { uri, byteLength } = buffers[i];
        if (!uri) return embedded(i);
        // GLTFLoader swallows rejected texture bufferViews before its image
        // manager is notified. Never let a partial house reach the GPU.
        return downloadPart(root + uri, signal, byteLength, n => { loaded += n; report(); })
          .catch(error => { failed = true; throw error; });
      };
    }
    return { name: 'LIEUVA_download' };
  });
  const result = await loader.parseAsync(await (split ? downloadPart(root + file, signal) : downloadGlb()), root);
  return { scene: result.scene, animations: result.animations, failed };
}
