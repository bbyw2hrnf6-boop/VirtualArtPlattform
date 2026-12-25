// A same-page transition can use memory. Crossing the Room Lab document
// requires one tab-local receipt for the newly verified, independent copy.
let pendingProject: string | undefined;
const scanReceipt = 'lieuva-studio-scan-handoff-v1';
export function stageStudioHandoff(projectId: string) { pendingProject = projectId; }
export function stageScannedHandoff(projectId: string) {
  try { sessionStorage.setItem(scanReceipt, projectId); }
  catch { /* Studio will offer normal draft recovery. */ }
}
export function consumeStudioHandoff(projectId: string, scan = false) {
  if (pendingProject === projectId) {
    pendingProject = undefined;
    return true;
  }
  if (scan) {
    try {
      if (sessionStorage.getItem(scanReceipt) === projectId) {
        sessionStorage.removeItem(scanReceipt);
        return true;
      }
    } catch { /* Keep the recovery prompt. */ }
  }
  return false;
}
