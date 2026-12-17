import { DataTexture, DataUtils, EquirectangularReflectionMapping, HalfFloatType, LinearFilter, LinearSRGBColorSpace, RGBAFormat } from 'three';

const width = 512, height = 256;

/** A/B/C or Day/Night in a single lossless, opaque WebP per showcase. The logarithmic channels keep
 * bright skylights without an alpha multiplier that Canvas would premultiply.
 * The file has each room's first scanline at the nadir, as in DataTexture. */
export async function loadShowcaseProbes(signal: AbortSignal, forest = false): Promise<DataTexture[] | undefined> {
  if (signal.aborted || typeof createImageBitmap !== 'function') return;
  const rooms = forest ? [0, 1] : [0, 1, 2];
  const id = forest ? 'forest-fold-house' : 'sculpture-pavilion';
  let image: ImageBitmap | undefined;
  try {
    // A stalled optional request must not block scene entry indefinitely.
    const request = AbortSignal.any?.([signal, AbortSignal.timeout(6000)]) ?? signal;
    const response = await fetch('/assets/showcases/' + id + '/probes-v1.webp', { signal: request });
    if (!response.ok) return;
    image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
    if (request.aborted || image.width !== width || image.height !== height * rooms.length) return;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, width, canvas.height);
    const linear = Uint16Array.from({ length: 256 }, (_, i) => DataUtils.toHalfFloat((2 ** (i * 16 / 255) - 1) / 256));
    return rooms.map(room => {
      const pixels = new Uint16Array(width * height * 4);
      const offset = room * pixels.length;
      for (let i = 0; i < pixels.length; i++) {
        pixels[i] = i % 4 === 3 ? 0x3c00 : linear[data[offset + i]];
      }
      const texture = new DataTexture(pixels, width, height, RGBAFormat, HalfFloatType);
      texture.mapping = EquirectangularReflectionMapping;
      texture.colorSpace = LinearSRGBColorSpace;
      texture.minFilter = texture.magFilter = LinearFilter;
      texture.needsUpdate = true;
      return texture;
    });
  } catch {
    // The viewer can still capture the local environment from geometry.
    return;
  } finally { image?.close(); }
}
