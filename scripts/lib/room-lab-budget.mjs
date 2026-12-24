// Cap the first visit separately. The total includes the deferred outline,
// model review, collision checks, editing tools and 3D furniture renderer.
export const ROOM_LAB_CEILINGS = Object.freeze({ jsGzip: 41_000, cssGzip: 6_000, captureGzip: 21_000 });

function reachableAssets(manifest, entry, eagerOnly = false) {
  if (!manifest?.[entry]?.isEntry) throw new Error(`Missing Vite entry: ${entry}`);
  const paths = new Set();
  const visited = new Set();
  function visit(key) {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk?.file) throw new Error(`Missing manifest dependency: ${key}`);
    for (const path of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])])
      if (/\.(js|css)$/.test(path)) paths.add(path);
    for (const dependency of chunk.imports ?? []) visit(dependency);
    if (!eagerOnly) for (const dependency of chunk.dynamicImports ?? []) visit(dependency);
  }
  visit(entry);
  return paths;
}

export function roomLabBudget(manifest, assetByPath) {
  const eager = reachableAssets(manifest, 'room-lab/index.html', true);
  for (const chunk of Object.values(manifest)) {
    if (chunk && eager.has(chunk.file) && ['three', 'firebase', 'roomPlans', 'PrivateRoomPlans'].includes(chunk.name))
      throw new Error('Room Lab must defer 3D and account services until requested.');
  }
  // Compare emitted paths, since different chunks can reference the same stylesheet.
  const paths = reachableAssets(manifest, 'room-lab/index.html');
  for (const path of reachableAssets(manifest, 'index.html')) paths.delete(path);
  let jsGzip = 0, captureGzip = 0;
  let cssGzip = 0;
  for (const path of paths) {
    const gzip = assetByPath.get(path)?.gzip;
    if (!Number.isSafeInteger(gzip) || gzip < 0) throw new Error(`Missing or invalid Room Lab asset: ${path}`);
    if (path.endsWith('.js')) { jsGzip += gzip; if (eager.has(path)) captureGzip += gzip; }
    else cssGzip += gzip;
  }
  return { paths, jsGzip, cssGzip, captureGzip };
}
