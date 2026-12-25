import { expect, test, type Page } from '@playwright/test';

test.use({
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  deviceScaleFactor: 1, serviceWorkers: 'block',
});

// Each view has a different solid colour. This verifies the actual assignment
// to room surfaces, not just the number of thumbnails shown by the camera.
const colours = ['#bfd3e0', '#809e8c', '#d2a778', '#985740', '#ddd6cc', '#995522', '#774630'];
async function photos(page: Page) {
  const png = await page.evaluate(values => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 200;
    const context = canvas.getContext('2d')!;
    return values.map(value => {
      context.fillStyle = value;
      context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png').split(',')[1];
    });
  }, colours);
  return png.map((data, i) => ({
    name: 'shot-' + i + '.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64'),
  }));
}

test('guided gallery keeps the five photos when backing out of floor capture and accepts a floor retake', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined });
  });
  await page.goto('/room-lab/');
  const shots = await photos(page);
  await page.locator('#startGuide').tap();
  const guide = page.getByRole('dialog', { name: 'Guided room scan' });
  const button = (name: string) => guide.getByRole('button', { name, exact: true });
  const gallery = guide.locator('input[type=file]:not([capture])');
  await expect(gallery).toHaveAttribute('multiple', '');
  await gallery.setInputFiles(shots);
  await expect(guide.getByText(/Choose up to six photos/)).toBeVisible();
  await gallery.setInputFiles(shots.slice(0, 5));
  await button('Add floor').tap();
  await expect(guide.getByRole('heading')).toHaveText('Look down');
  await button('Back').tap();
  await expect(button('Use 5 photos')).toBeVisible();
  await button('Add floor').tap();
  await gallery.setInputFiles(shots[5]);
  await button('Remove floor').tap();
  await expect(button('Use 5 photos')).toBeVisible();
  await button('Add floor').tap();
  await gallery.setInputFiles(shots[5]);
  await button('Retake').tap();
  await button('Back').tap();
  await expect(button('Use 6 photos')).toBeVisible();
  await button('Retake').tap();
  await gallery.setInputFiles(shots[6]);
  await button('Use 6 photos').tap();
  await expect(page.locator('#modelActions')).toBeVisible();
  await expect(page.locator('#colours input').nth(4)).toHaveValue(colours[6]);
  await expect(page.locator('#colours input').nth(5)).toHaveValue(colours[4]);
});

test('ordered import asks for no camera permission and a swap corrects the wall assignment', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      getUserMedia: async () => {
        document.documentElement.dataset.cameraUsed = 'true';
        throw new DOMException('Denied', 'NotAllowedError');
      },
    } });
  });
  await page.goto('/room-lab/?from=create');
  const shots = await photos(page);
  const guide = page.getByRole('dialog', { name: 'Guided room scan' });
  const button = (name: string) => guide.getByRole('button', { name, exact: true });
  // B and A were supplied in reverse order. A and D also differ from the
  // order the editor uses internally to walk clockwise around the room.
  await page.locator('#guidedFiles').setInputFiles([shots[1], shots[0], ...shots.slice(2, 6)]);
  await expect(button('Review wall B')).toHaveAttribute('aria-pressed', 'true');
  await button('Swap').tap();
  await expect(button('Use 6 photos')).toBeDisabled();
  await button('Review wall A').tap();
  await expect(button('Use 6 photos')).toBeEnabled();
  expect(await guide.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button('Use 6 photos').tap();
  await expect(page.locator('#modelActions')).toBeVisible();
  const swatches = await page.locator('#colours input').evaluateAll(inputs =>
    inputs.map(input => (input as HTMLInputElement).value));
  expect(swatches).toEqual([0, 2, 1, 3, 5, 4].map(i => colours[i]));
  await expect(page.locator('html')).not.toHaveAttribute('data-camera-used', 'true');
});
