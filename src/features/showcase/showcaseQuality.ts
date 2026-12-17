// A nominal 4G connection can still spend nearly two minutes on the 71 MB
// Forest payload. Both versions use the same geometry and lighting groups.
export function slowHouseConnection(downlink?: number) {
  return downlink !== undefined && downlink > 0 && downlink <= 5;
}

/** Adapt only on frames already requested by the visitor. Recovery never starts
 * an idle render loop, and a pause cannot count as a run of fast GPU samples. */
export function createShowcaseQuality(detailed = false) {
  let warmup = 3, full = false, slow = 0, fast = 0;
  let changedAt = 0, fastSince = 0, lastSample = -Infinity;
  return {
    warming: () => warmup > 0,
    full: () => full,
    sample(now: number, frameMs: number, drawMs: number, fullWorkloadRatio: number, allowUpscale = true): boolean | undefined {
      const before = full;
      if (warmup) {
        if (--warmup === 0) { full = allowUpscale && frameMs <= 36; changedAt = now; }
      } else if (full) {
        // Obsidian's high-resolution mirror can miss a frame budget long
        // before the old 150 ms fallback. Count severe stalls twice as before.
        const severe = !detailed && frameMs > 150;
        slow = severe ? slow + 2 : frameMs > 26 && now - lastSample < 250 ? slow + 1 : 0;
        if (slow >= 4) { full = false; changedAt = now; fast = 0; }
      } else {
        // Leave headroom for the larger full-resolution canvas/reflection.
        // The RAF interval includes display timing, so scale drawing cost only.
        const headroom = allowUpscale && frameMs <= 24 && drawMs * Math.max(1, fullWorkloadRatio) <= (detailed ? 26 : 75);
        if (!headroom || now - lastSample > 250) fast = 0;
        if (headroom) {
          if (!fast) fastSince = now;
          fast++;
          if (fast >= 30 && now - fastSince >= 750 && now - changedAt >= 10_000) {
            full = true; slow = 0; changedAt = now;
          }
        }
      }
      lastSample = now;
      return full !== before ? full : undefined;
    },
  };
}
