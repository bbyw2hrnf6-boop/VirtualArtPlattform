import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_DRAFT, type GalleryDraft } from '../types';
import { loadGalleryDraft, saveGalleryDraft } from '../../../services/draftStorage';
import { prepareGalleryDraftForPublication } from '../../../services/galleryValidation';
import { galleryDraftSignature } from '../../account/projectWorkspace';
import { hideScanFurniture, showScanFurniture } from './scanFurniture';
import { validateDraftPlacements } from './placementValidation';

const draft: GalleryDraft = {
  ...EMPTY_DRAFT,
  scan: {
    version: 2, width: 5, depth: 4, height: 2.7,
    walls: Array(4).fill('#e2e0db'), floor: '#ab9072', ceiling: '#f1f0ef',
    wallFinish: 'limestone', floorFinish: 'parquet', stucco: true, art: [],
    openings: [{ wall: 2, x: 1.5, y: 1, width: 1, height: 2, kind: 'door' }],
    furnishings: [{ wall: 0, x: 2.5, width: 2, depth: .85, height: .98, color: '#226644', kind: 'sofa' }],
  },
};
const work = { id: 'art', title: 'Etude', wall: 'east', aspect: 1, x: 0, y: 1.45, scale: .7,
  src: 'data:image/png;base64,QQ==' } as const;
afterEach(() => vi.unstubAllGlobals());

describe('Studio furniture visibility', () => {
  it('restores a hidden layout on a new session with no artwork or undo history', async () => {
    vi.stubGlobal('window', { indexedDB });
    const hidden = hideScanFurniture(draft);
    expect(hideScanFurniture(hidden)).toBe(hidden);
    expect(galleryDraftSignature(hidden)).not.toBe(galleryDraftSignature(draft));
    const id = 'white-cube-private-furniture';
    await saveGalleryDraft(id, { ...hidden, wall: 'sage', floor: 'walnut' }, 1);
    const stored = await loadGalleryDraft(id);
    expect(stored?.draft.scan).toMatchObject({ furnishings: [], stucco: true });
    expect(showScanFurniture(stored!.draft)).toEqual({ draft: { ...draft, wall: 'sage', floor: 'walnut' } });
  });

  it('publishes the visible plan without the private furniture copy', () => {
    const hidden = hideScanFurniture({ ...draft, artworks: [work] });
    const published = prepareGalleryDraftForPublication(hidden);
    expect(published).not.toHaveProperty('hiddenScanFurniture');
    expect(published.scan).toMatchObject({ furnishings: [], openings: draft.scan!.openings });
    expect(prepareGalleryDraftForPublication(showScanFurniture(hidden).draft).scan).toEqual(draft.scan);
  });

  it('keeps new objects and artwork intact if restoration would overlap them', () => {
    const hidden = hideScanFurniture(draft);
    const vase = { id: 'vase', type: 'floor-vase', x: 0, z: -1.2, scale: 1, rotation: 0 } as const;
    for (const edited of [
      { ...hidden, decor: [vase] },
      { ...hidden, artworks: [{ ...work, wall: 'north' as const, y: .9 }] },
    ]) {
      expect(validateDraftPlacements(edited)).toEqual([]);
      const result = showScanFurniture(edited);
      expect(result.error).toContain('sofa');
      expect(result.draft).toBe(edited);
    }
    expect(showScanFurniture({ ...hidden, artworks: [work] }).draft).toEqual({ ...draft, artworks: [work] });
  });

  it('leaves normal rooms alone and rejects damaged local furniture data', () => {
    expect(hideScanFurniture(EMPTY_DRAFT)).toBe(EMPTY_DRAFT);
    expect(showScanFurniture(EMPTY_DRAFT).draft).toBe(EMPTY_DRAFT);
    const hidden = hideScanFurniture(draft);
    const damaged = { ...hidden, hiddenScanFurniture: [{ ...hidden.hiddenScanFurniture![0], width: 999 }] };
    expect(showScanFurniture(damaged).error).toBeTruthy();
  });
});
