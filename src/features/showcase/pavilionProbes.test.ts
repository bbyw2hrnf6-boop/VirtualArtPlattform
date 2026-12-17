import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataUtils, EquirectangularReflectionMapping, HalfFloatType, LinearSRGBColorSpace } from 'three';
import { loadShowcaseProbes } from './pavilionProbes';

function fixture() {
  const request = new AbortController();
  const fetcher = vi.fn(async () => new Response(new Blob()));
  const image = { width: 512, height: 768, close: vi.fn() };
  const decode = vi.fn(async () => image);
  const data = new Uint8ClampedArray(512 * 768 * 4);
  const context = { drawImage: vi.fn(), getImageData: vi.fn(() => ({ data })) };
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('createImageBitmap', decode);
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
  return { request, fetcher, image, decode, data, context };
}
afterEach(() => vi.unstubAllGlobals());

describe('Showcase reflection probes', () => {
  it('decodes the three rooms independently from one deferred transfer with correct orientation and linear HDR response', async () => {
    const { request, fetcher, image, data } = fixture();
    const stride = 512 * 256 * 4;
    data[0] = 128;
    data[stride + 1] = 16;
    data[3 * stride - 2] = 192;
    const probes = (await loadShowcaseProbes(request.signal))!;
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith('/assets/showcases/sculpture-pavilion/probes-v1.webp', { signal: expect.any(AbortSignal) });
    expect(image.close).toHaveBeenCalledOnce();
    expect(probes).toHaveLength(3);
    for (const texture of probes) {
      expect(texture.image.width).toBe(512);
      expect(texture.image.height).toBe(256);
      expect(texture.flipY).toBe(false);
      expect(texture.mapping).toBe(EquirectangularReflectionMapping);
      expect(texture.colorSpace).toBe(LinearSRGBColorSpace);
      expect(texture.type).toBe(HalfFloatType);
      expect(texture.version).toBe(1);
      expect(DataUtils.fromHalfFloat(texture.image.data![3])).toBe(1);
    }
    expect(DataUtils.fromHalfFloat(probes[0].image.data![0])).toBeCloseTo(1.018, 2);
    expect(DataUtils.fromHalfFloat(probes[1].image.data![1])).toBeCloseTo(.00393, 4);
    expect(DataUtils.fromHalfFloat(probes[2].image.data![stride - 2])).toBeGreaterThan(16);
    expect(probes[2].image.data![0]).toBe(0);
    probes.forEach(p => p.dispose());
  });

  it('keeps the Forest day and night probes separate from the Pavilion and each other', async () => {
    const { request, fetcher, image, data } = fixture();
    image.height = 512;
    data[0] = 192;
    data[512 * 256 * 4] = 32;
    const probes = (await loadShowcaseProbes(request.signal, true))!;
    expect(fetcher).toHaveBeenCalledWith('/assets/showcases/forest-fold-house/probes-v1.webp', { signal: expect.any(AbortSignal) });
    expect(probes).toHaveLength(2);
    expect(DataUtils.fromHalfFloat(probes[0].image.data![0])).toBeGreaterThan(16);
    expect(DataUtils.fromHalfFloat(probes[1].image.data![0])).toBeLessThan(.02);
    expect(image.close).toHaveBeenCalledOnce();
    probes.forEach(p => p.dispose());
  });

  it('skips all optional transfer on early cancellation or an unavailable decoder', async () => {
    const { request, fetcher } = fixture();
    request.abort();
    await loadShowcaseProbes(request.signal);
    vi.stubGlobal('createImageBitmap', undefined);
    await loadShowcaseProbes(new AbortController().signal);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('falls back on transfer and bitmap failures', async () => {
    const { request, fetcher, decode } = fixture();
    fetcher.mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await loadShowcaseProbes(request.signal)).toBeUndefined();
    expect(decode).not.toHaveBeenCalled();
    decode.mockRejectedValueOnce(new Error('Cannot decode'));
    expect(await loadShowcaseProbes(request.signal)).toBeUndefined();
  });

  it('releases the bitmap on invalid dimensions or cancellation during decode', async () => {
    const { image, request, context } = fixture();
    image.height--;
    expect(await loadShowcaseProbes(request.signal)).toBeUndefined();
    image.height++;
    const pending = loadShowcaseProbes(request.signal);
    request.abort();
    expect(await pending).toBeUndefined();
    expect(image.close).toHaveBeenCalledTimes(2);
    expect(context.drawImage).not.toHaveBeenCalled();
  });
});
