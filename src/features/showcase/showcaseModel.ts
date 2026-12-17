import { LoadingManager } from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Only the GLB and the external, non-virtual buffers of a glTF count as
// transfer. Geometry and texture decoding can run as each buffer arrives.
export async function loadShowcaseModel(root: string, file: string, signal: AbortSignal, progress: (value: number) => void) {
  const split = file.includes('.gltf');
  let loaded = 0, total = 0, decoded = 0, images = 0, last = 0;
  function report() {
    const value = Math.floor(75 * (total ? loaded / total : 0) + (images ? 11 * decoded / images : 0));
    if (value > last && !signal.aborted) progress(last = Math.min(value, 86));
  }
  async function download(path: string, length?: number) {
    const response = await fetch(root + path, { signal });
    if (!response.ok) throw new Error('Missing showcase resource');
    if (!split && !response.headers.get('Content-Encoding')) total = Number(response.headers.get('Content-Length'));
    let size = length ?? total;
    if (!response.body || (split && !length)) {
      const buffer = await response.arrayBuffer();
      if (length && length !== buffer.byteLength) throw new Error('Truncated showcase resource');
      if (!split) total = buffer.byteLength;
      if (!split || length) { loaded += buffer.byteLength; report(); }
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
        return uri ? download(uri, byteLength) : embedded(i);
      };
    }
    return { name: 'LIEUVA_download' };
  });
  const result = await loader.parseAsync(await download(file), root);
  return { scene: result.scene, animations: result.animations, failed };
}
