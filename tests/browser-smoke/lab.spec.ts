import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true, isMobile: true, deviceScaleFactor: 1,
  contextOptions: { reducedMotion: 'reduce' }, serviceWorkers: 'block',
});

test('Room Lab turns a local phone photo into three views and a private, editable plan', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/room-lab/');
  await expect(page.locator('#camera')).toHaveAttribute('capture', 'environment');
  await expect(page.locator('#files')).toHaveAttribute('multiple', '');

  // The viewer may lazy-load Three.js. Once a photo is selected only static
  // dependencies from this origin are allowed. Block any upload before it leaves.
  const origin = new URL(page.url()).origin;
  const unexpected: string[] = [];
  page.on('websocket', () => unexpected.push('WebSocket'));
  await page.route(/^https?:/, route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.origin === origin && !url.search &&
        /\.(m?js|css|woff2)$/.test(url.pathname)) return route.continue();
    unexpected.push(`${request.method()} ${request.resourceType()}`);
    return route.abort();
  });

  const photo = new URL('../../public/assets/demo/threshold-front-v3.webp', import.meta.url);
  await page.locator('#files').setInputFiles(fileURLToPath(photo));
  await expect(page.locator('#walls canvas')).toHaveCount(1);
  await page.locator('#scale').tap();
  const description = '4,5 m breit, 5 m lang, 2,7 m hoch';
  await page.locator('#prompt').fill(description);
  await page.locator('#read').tap();
  await page.locator('#build').tap();
  const scene = page.locator('#scene');
  await expect(scene).toBeVisible();
  await scene.tap();
  await page.locator('#overview').tap();
  await expect(page.locator('#overview')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#walk').tap();
  await expect(page.locator('#walk')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#add').tap();
  await expect(page.locator('#items .item')).toHaveCount(1);

  await page.locator('#render').tap();
  const proofs = page.locator('#proofs img');
  await expect(proofs).toHaveCount(3);
  // Check decoded pixels at low resolution, without storing photos in CI.
  const views = await proofs.evaluateAll(async images => Promise.all(images.map(async element => {
    const image = element as HTMLImageElement;
    await image.decode();
    const sample = document.createElement('canvas');
    sample.width = 16;
    sample.height = 10;
    const context = sample.getContext('2d')!;
    context.drawImage(image, 0, 0, 16, 10);
    const pixels = new Uint32Array(context.getImageData(0, 0, 16, 10).data.buffer);
    return { width: image.naturalWidth, height: image.naturalHeight,
      colours: new Set(pixels).size, signature: pixels.join(',') };
  })));
  expect(new Set(views.map(view => view.signature)).size).toBe(3);
  for (const view of views) {
    expect([view.width, view.height]).toEqual([1280, 800]);
    expect(view.colours).toBeGreaterThan(8);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save').tap()]);
  expect(download.suggestedFilename()).toMatch(/^Room-.*\.json$/);
  const text = await readFile(await download.path(), 'utf8');
  expect(text).not.toContain(description);
  expect(text).not.toMatch(/threshold-front-v3|data:image|blob:|prompt/i);
  const colour = expect.stringMatching(/^#[0-9a-f]{6}$/i);
  const number = expect.any(Number);
  expect(JSON.parse(text)).toEqual({
    version: 1, width: 4.5, depth: 5, height: 2.7,
    walls: [colour, colour, colour, colour], ceiling: colour, floor: colour,
    openings: [], art: [{ wall: number, x: number, y: number, width: number, height: number, color: colour }],
  });
  expect(unexpected).toEqual([]);
  expect(errors).toEqual([]);
});
