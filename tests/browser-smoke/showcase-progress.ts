import { expect, type Page } from '@playwright/test';

// Only CI's isolated SwiftShader journeys need extra rendering time.
export const showcaseTimeout = (normal: number, software: number) =>
  process.env.LIEUVA_SHOWCASE_GPU === '1' && (process.env.CI || process.env.LIEUVA_BROWSER_SMOKE_SOFTWARE_GL === '1')
    ? software : normal;

// Observe the real entrance journey in the page. A Playwright poll can miss
// the single complete frame between GPU readiness and the opening flight.
export async function watchShowcaseOpening(page: Page) {
  const stage = page.locator('.obsidian__stage');
  const recorder = await stage.evaluateHandle(root => {
    const values: number[] = [];
    let visibleProgress = false, completeFrame = false, earlyReveal = false;
    let firstCamera: string | null = null;
    const observer = new MutationObserver(() => {
      const poster = root.querySelector('.obsidian__poster');
      if (!poster) firstCamera ??= root.querySelector('.obsidian__scene')?.getAttribute('data-camera-owner') ?? 'missing';
      if (!completeFrame && (!poster || root.querySelector('.obsidian__room-picker, .visitor-controls'))) earlyReveal = true;
      const bar = root.querySelector('[role="progressbar"][aria-label="Loading 3D view"]');
      if (!bar) return;
      const value = Number(bar.getAttribute('aria-valuenow'));
      if (value === values.at(-1)) return;
      values.push(value);
      requestAnimationFrame(() => {
        if (!bar.isConnected || !poster?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
        const box = bar.getBoundingClientRect();
        if (!bar.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) return;
        const percent = Number(bar.getAttribute('aria-valuenow'));
        if (bar.textContent?.trim() !== percent + '%') return;
        if (percent > 0 && percent < 100) visibleProgress = true;
        if (percent === 100 && root.querySelector('.obsidian__scene[data-ready="true"]')) {
          const fill = bar.querySelector('i');
          completeFrame = !!fill && fill.clientWidth > 0 && fill.clientWidth === fill.parentElement?.clientWidth;
        }
      });
    });
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-valuenow'] });
    return () => {
      observer.disconnect();
      return { values, visibleProgress, completeFrame, earlyReveal, firstCamera };
    };
  });

  return async () => {
    // On SwiftShader, the stability frames for a pointer click can outlast
    // the opening flight. Pause with the native keyboard control as soon
    // as it appears. Both walks still exit with a real pointer click.
    const pause = stage.getByRole('button', { name: 'Pause flight', exact: true });
    await expect(pause).toBeVisible();
    await pause.press('Enter');
    await expect(stage.getByRole('button', { name: 'Resume flight', exact: true })).toBeVisible();
    await expect(stage).toHaveAttribute('data-flight', 'paused');
    // The opening flight temporarily hides (but mounts) the room picker.
    await expect(stage.locator('.obsidian__room-picker select')).toBeAttached();
    await expect(stage.locator('.obsidian__poster, [role="progressbar"]')).toHaveCount(0);
    const trace = await recorder.evaluate(stop => stop());
    await recorder.dispose();
    expect(trace.values[0]).toBe(0);
    expect(trace.values.at(-1)).toBe(100);
    expect(trace.values).toEqual([...trace.values].sort((a, b) => a - b));
    expect(trace).toMatchObject({ visibleProgress: true, completeFrame: true, earlyReveal: false, firstCamera: 'flight' });
  };
}
