/** Adapt only on frames already requested by the visitor. Recovery never starts
 * an idle render loop, and a pause cannot count as a run of fast GPU samples. */
export function createShowcaseQuality(detailed = false) {
  // React to sustained misses earlier in the house and pavilion, which
  // also pay for additional reflection and refraction passes.
  const limit = detailed ? 26 : 150;
  let warmup = 3, full = false, slow = 0, fast = 0;
  let changedAt = 0, fastSince = 0, lastSample = -Infinity;
  return {
    warming: () => warmup > 0,
    full: () => full,
    sample(now: number, frameMs: number, drawMs: number, fullWorkloadRatio: number, allowUpscale = true): boolean | undefined {
      const before = full;
      if (warmup) {
        if (--warmup === 0) { full = allowUpscale && frameMs <= (detailed ? 36 : limit); changedAt = now; }
      } else if (full) {
        slow = frameMs > limit && (!detailed || now - lastSample < 250) ? slow + 1 : 0;
        if (slow >= (detailed ? 4 : 2)) { full = false; changedAt = now; fast = 0; }
      } else {
        // Leave headroom for the larger full-resolution canvas/reflection.
        // The RAF interval includes display timing, so scale drawing cost only.
        const headroom = allowUpscale && frameMs <= (detailed ? 24 : 40) && drawMs * Math.max(1, fullWorkloadRatio) <= (detailed ? 26 : 75);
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
