import { problem } from '../../room-lab/plan.mjs';
import { studioFinishes } from '../../room-lab/palette.mjs';
import { hideScanFurniture } from '../features/gallery/editor/scanFurniture';
import { EMPTY_DRAFT, type GalleryDraft } from '../features/gallery/types';
import { createGalleryProjectId, loadGalleryDraft, saveGalleryDraft } from './draftStorage';
import type { RoomPlan } from './roomPlans';
import { stageScannedHandoff } from './studioHandoff';

type Options = Partial<Pick<GalleryDraft, 'wall' | 'floor'>> & { hideFurniture?: boolean };

/** A scan starts a fresh, independent project. No photo, prompt, or account reference crosses over. */
export async function createScannedStudioProject(plan: RoomPlan, title?: string, options: Options = {}) {
  const error = problem(plan);
  if (error) throw new Error(error);
  const project: GalleryDraft = {
    ...EMPTY_DRAFT, title: title?.trim().slice(0, 100) || 'My scanned room',
    ...studioFinishes(plan, options),
    decor: [], artworks: [], scan: structuredClone(plan),
  };
  const draft = options.hideFurniture === true ? hideScanFurniture(project) : project;
  const id = createGalleryProjectId('white-cube');
  const saved = await saveGalleryDraft(id, draft, 1, undefined, undefined, null);
  const stored = await loadGalleryDraft(id);
  if (stored?.savedAt !== saved.savedAt || JSON.stringify(stored?.draft) !== JSON.stringify(draft))
    throw new Error('Could not verify the local copy. Keep this page open and try again.');
  stageScannedHandoff(id);
  return `../#/create/white-cube/${id}`;
}
