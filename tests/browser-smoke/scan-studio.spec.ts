import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const plan = fileURLToPath(new URL('../../blender/room-lab/sample-v2.json', import.meta.url));

for (const [device, viewport] of [
  ['mobile', { width: 390, height: 844 }],
  ['desktop', { width: 1440, height: 960 }],
] as const) {
  test.describe(device, () => {
    const mobile = device === 'mobile';
    test.use({ viewport, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 1,
      contextOptions: { reducedMotion: 'reduce' }, serviceWorkers: 'block' });

    test('a furnished scan opens directly in an independent editable Studio project', async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message));
      // Exercise device storage only. No account or real publication.
      await page.route(/cloudfunctions\.net|firestore\.googleapis\.com|firebasestorage\.googleapis\.com/, route => route.abort());
      await page.goto('/room-lab/?from=create');
      await page.locator('#plan').setInputFiles(plan);
      await expect(page.locator('#modelActions')).toBeVisible();
      await page.locator('#build').click();
      await expect(page.locator('#scene')).toBeVisible();
      await page.locator('#toStudio').click();
      await expect(page).toHaveURL(/#\/create\/white-cube\/white-cube-[a-zA-Z0-9-]+$/);
      await expect(page.locator('.recovery-dialog')).toHaveCount(0);

      const scene = page.locator('.studio .gallery-scene');
      const canvas = scene.locator('canvas[data-scene-canvas="room"]');
      await expect(scene).toHaveAttribute('data-arrival', 'ready');
      await expect(scene).toHaveAttribute('data-architecture', 'scanned-room');
      await expect(scene).toHaveAttribute('data-room-dimensions', '5.4 × 4.65 × 2.92');
      await expect(scene).toHaveAttribute('data-scan-openings', '2');
      await expect(scene).toHaveAttribute('data-scan-furniture', '3');
      await expect(scene).toHaveAttribute('data-floor', 'oak');
      await expect(scene).toHaveAttribute('data-wall', 'warm');
      await expect(scene).toHaveAttribute('data-render-idle', 'true');
      await canvas.evaluate(el => { el.dataset.identity = 'scan'; });
      const furnished = await canvas.screenshot({path: info.outputPath('furnished.png')});
      expect(furnished.byteLength).toBeGreaterThan(3000);

      const button = (name: string) => page.getByRole('button', { name, exact: true });
      if (mobile) await button('Edit more').click();
      await button('Hide scanned furniture · 3').click();
      await expect(scene).toHaveAttribute('data-scan-furniture', '0');
      await expect(scene).toHaveAttribute('data-scan-openings', '2');
      await button(mobile ? 'Undo' : 'Undo last change').click();
      await expect(scene).toHaveAttribute('data-scan-furniture', '3');
      await button('Hide scanned furniture · 3').click();
      for (const [tool, label, name, value] of [
        ['walls', 'sage plaster', 'wall', 'sage'], ['floor', 'walnut', 'floor', 'walnut'],
      ]) {
        if (mobile) await button('Edit ' + tool).click();
        else await page.locator(`details[data-studio-tool="${tool}"] > summary`).click();
        await button(label).click();
        await expect(scene).toHaveAttribute('data-' + name, value);
        if (mobile) await page.getByRole('button', { name: /^Done · Back to room/ }).click();
      }
      await expect(scene).toHaveAttribute('data-render-idle', 'true');
      await expect(canvas).toHaveAttribute('data-identity', 'scan');
      const cleared = await canvas.screenshot({path: info.outputPath('cleared.png')});
      expect(cleared.equals(furnished)).toBe(false);
      await expect(page.locator('.draft-save-status__state')).toHaveText('Saved');
      await page.reload();
      await button('Recover draft').click();
      await expect(scene).toHaveAttribute('data-arrival', 'ready');
      await expect(scene).toHaveAttribute('data-scan-furniture', '0');
      await expect(scene).toHaveAttribute('data-scan-openings', '2');
      await expect(scene).toHaveAttribute('data-floor', 'walnut');
      await expect(scene).toHaveAttribute('data-wall', 'sage');
      if (mobile) await button('Edit more').click();
      await button('Show scanned furniture · 3').click();
      await expect(scene).toHaveAttribute('data-scan-furniture', '3');
      await expect(scene).toHaveAttribute('data-floor', 'walnut');
      await expect(scene).toHaveAttribute('data-wall', 'sage');
      await expect(page.locator('.draft-save-status__state')).toHaveText('Saved');
      if (mobile) await button('Close tools').click();
      await button('Walk preview').click();
      await expect(scene).toHaveAttribute('data-scene-mode', 'walk');
      await expect(scene).toHaveAttribute('data-transition', 'idle');
      await expect(page.locator('.draft-preview-status')).toHaveCount(0);
      await expect(scene.locator('[data-visitor-smart-view], [aria-controls="artwork-directory"]')).toHaveCount(0);
      await expect(scene.locator('[data-visitor-tour-control]')).toContainText('Room overview');
      await page.screenshot({ path: info.outputPath('walk.png') });
      if (!mobile) {
        await button('Arrange').click();
        await expect(scene).toHaveAttribute('data-scene-mode', 'arrange');
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.locator('#studio-tool-panel')).toBeHidden();
        await button('Edit more').click();
        await expect(button('Hide scanned furniture · 3')).toBeVisible();
      }
      expect(errors).toEqual([]);
    });
  });
}
