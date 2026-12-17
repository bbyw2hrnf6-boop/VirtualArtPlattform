import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterProgressPaint, loadingPhase, showcaseLoad } from './showcaseLoad';

describe('showcase entry', () => {
  it('counts completed work monotonically and reserves completion for the warmed scene', () => {
    const start = showcaseLoad('idle', 'start');
    expect(start).toBe(0);
    expect(showcaseLoad(start, 18.99)).toBe(18);
    for (const value of [-1, 21, 65, NaN, Infinity]) expect(showcaseLoad(65, value)).toBe(65);
    expect(showcaseLoad(65, 101)).toBe(99);
    expect(showcaseLoad(99, 'reveal')).toBe(99);
    expect(showcaseLoad(99, 'warmed')).toBe(100);
    expect(showcaseLoad(100, 91)).toBe(100);
    expect(showcaseLoad(100, 'reveal')).toBe('ready');
    expect(showcaseLoad('ready', 22)).toBe('ready');
  });

  it('keeps failure and collection exits closed to late callbacks, then retries from zero', () => {
    for (const exit of ['error', 'idle'] as const) {
      expect(showcaseLoad(100, exit)).toBe(exit);
      expect(showcaseLoad(exit, 'warmed')).toBe(exit);
      expect(showcaseLoad(exit, 'reveal')).toBe(exit);
      expect(showcaseLoad(exit, 74)).toBe(exit);
      expect(showcaseLoad(exit, 'start')).toBe(0);
    }
  });

  it('announces new phases without repeating a message per percentage point', () => {
    const phases = [0, 74, 75, 89, 90, 99, 100].map(loadingPhase);
    expect(phases[0]).toBe(phases[1]);
    expect(phases[2]).toBe(phases[3]);
    expect(phases[4]).toBe(phases[5]);
    expect(new Set(phases).size).toBe(4);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('gives 100% a painted frame and cancels pending reveals on exit or failure', () => {
    let next = 0;
    const queue = new Map<number, FrameRequestCallback>();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      queue.set(++next, callback);
      return next;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => queue.delete(id));
    const paint = (time = 0) => {
      const tasks = [...queue.values()];
      queue.clear();
      tasks.forEach(task => task(time));
    };
    const reveal = vi.fn();
    const before = afterProgressPaint(reveal);
    before();
    const during = afterProgressPaint(reveal);
    paint();
    during();
    paint();
    expect(reveal).not.toHaveBeenCalled();
    afterProgressPaint(reveal);
    paint();
    expect(reveal).not.toHaveBeenCalled();
    paint(99);
    expect(reveal).not.toHaveBeenCalled();
    paint(100);
    expect(reveal).toHaveBeenCalledOnce();
  });
});
