// A number means the poster is still covering the canvas. Only GPU readiness
// can publish 100, and only the subsequent paint can reveal the scene.
type Status = 'idle' | 'error' | 'ready' | number;
type Event = 'start' | 'idle' | 'error' | 'warmed' | 'reveal' | number;

export function showcaseLoad(status: Status, event: Event): Status {
  if (event === 'start') return 0;
  if (event === 'idle' || event === 'error') return event;
  if (typeof status !== 'number') return status;
  if (event === 'warmed') return 100;
  if (event === 'reveal') return status === 100 ? 'ready' : status;
  return Number.isFinite(event) ? Math.max(status, Math.min(99, Math.floor(event))) : status;
}

export function afterProgressPaint(reveal: () => void) {
  // A single RAF can run before the browser paints the committed progress bar.
  // Keep the completed bar legible for a tenth of a second even on 120 Hz.
  let frame = requestAnimationFrame(start => {
    const paint = (now: number) => {
      if (now - start >= 100) reveal();
      else frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
  });
  return () => cancelAnimationFrame(frame);
}

export function loadingPhase(progress: number) {
  if (progress === 100) return 'Ready to explore';
  if (progress >= 90) return 'Rendering the first view…';
  if (progress >= 75) return 'Preparing materials…';
  return 'Loading the 3D model…';
}
