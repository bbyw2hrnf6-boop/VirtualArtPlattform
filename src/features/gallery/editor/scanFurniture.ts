import { problem } from '../../../../room-lab/plan.mjs';
import type { GalleryDraft } from '../types';
import { validateDraftPlacements } from './placementValidation';

// Keep scan itself authoritative for rendering, collisions and public manifests.
// The private copy lives outside the plan and survives reloads without history.
export function hideScanFurniture(draft: GalleryDraft): GalleryDraft {
  const { scan } = draft;
  if (scan?.version !== 2 || !scan.furnishings.length) return draft;
  return { ...draft, hiddenScanFurniture: scan.furnishings, scan: { ...scan, furnishings: [] } };
}

export function showScanFurniture(draft: GalleryDraft): { draft: GalleryDraft; error?: string } {
  const { hiddenScanFurniture, ...visible } = draft;
  const { scan } = draft;
  if (scan?.version !== 2 || !hiddenScanFurniture?.length || scan.furnishings.length) return { draft };
  const restored = { ...visible, scan: { ...scan, furnishings: hiddenScanFurniture } };
  if (problem(restored.scan)) return { draft, error: 'The saved furniture no longer fits this room.' };
  const [issue] = validateDraftPlacements(restored);
  if (issue) return { draft, error: 'To show the furniture, move the ' +
    (issue.target === 'artwork' ? 'artwork' : 'object') + ' first. ' + issue.message };
  return { draft: restored };
}
