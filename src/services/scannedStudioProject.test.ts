import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_DRAFT, type GalleryDraft } from '../features/gallery/types';
import { portableFinishes, studioFinishes } from '../../room-lab/palette.mjs';
import { problem } from '../../room-lab/plan.mjs';
import { FLOOR_OPTIONS, WALL_OPTIONS } from '../features/gallery/designCatalog';
import { floorColors, wallColors } from '../features/gallery/scene/roomFinishes';
import { galleryDraftSignature } from '../features/account/projectWorkspace';
import { getTemplate } from '../features/gallery/templates';
import { findAvailableArtworkPlacement, validateArtworkPlacement, validateDecorPlacement } from '../features/gallery/editor/placementValidation';
import type { RoomPlan } from './roomPlans';
import { createScannedStudioProject } from './scannedStudioProject';
import { consumeStudioHandoff } from './studioHandoff';
import { loadGalleryDraft, saveGalleryDraft } from './draftStorage';
import { prepareGalleryDraftForPublication, validateGalleryDraft } from './galleryValidation';

const scan: Extract<RoomPlan, {version: 2}> = {
  version: 2, width: 5, depth: 4, height: 2.7,
  walls: Array(4).fill('#e2e0db'), floor: '#ab9072', ceiling: '#f1f0ef',
  wallFinish: 'limestone', floorFinish: 'parquet', stucco: true, art: [],
  openings: [{ wall: 2, x: 1.5, y: 1, width: 1, height: 2, kind: 'door' },
    { wall: 3, x: 1, y: 1.4, width: 1, height: 1.2, kind: 'window' }],
  furnishings: [{ wall: 0, x: 2.5, width: 2, depth: .85, height: .98, color: '#226644', kind: 'sofa' }],
};

const work = { id: 'art', title: 'Etude', wall: 'east', aspect: 1, x: 0, y: 1.45, scale: .7,
  src: 'data:image/png;base64,QQ==' } as const;
const draft: GalleryDraft = { ...EMPTY_DRAFT, scan, artworks: [work] };
afterEach(() => vi.unstubAllGlobals());

describe('Scan to Studio', () => {
  it('matches Studio swatches but never infers slatted architecture from colour alone', () => {
    for (const [wall] of WALL_OPTIONS) {
      const auto = studioFinishes({ ...scan, walls: Array(4).fill(wallColors[wall]) }).wall;
      if (wall.endsWith('slats')) expect(auto).not.toMatch(/slats/);
      else expect(auto).toBe(wall);
    }
    for (const [floor] of FLOOR_OPTIONS)
      expect(studioFinishes({ ...scan, floor: floorColors[floor] }).floor).toBe(floor);
  });

  it('compensates the shared amber cast in the furnished bedroom without overriding a choice', () => {
    const bedroom = { walls: ['#9e866a', '#9b7f51', '#a58451', '#a08154'], ceiling: '#ba9c72', floor: '#947350' };
    expect(studioFinishes(bedroom)).toEqual({ wall: 'sand', floor: 'microcement' });
    expect(portableFinishes(bedroom)).toEqual({ wall: 'travertine', floor: 'terrazzo' });
    const explicit = { wall: 'oak-slats', floor: 'terracotta' } as const;
    expect(studioFinishes(bedroom, explicit)).toEqual(explicit);
    const blue = { ...bedroom, walls: Array(4).fill(wallColors['ink-blue']) };
    expect(studioFinishes(blue)).toEqual({ wall: 'ink-blue', floor: 'cork' });
  });

  it('ignores a shadow or bright window and applies only explicit Studio finish overrides', () => {
    const sample = { ...scan, floor: '#A66043', walls: ['#8c9b89', '#8b9b88', '#8c9c88', '#090909'] };
    expect(studioFinishes(sample)).toEqual({ wall: 'sage', floor: 'terracotta' });
    expect(studioFinishes({ ...sample, walls: ['#ffffff', ...sample.walls.slice(0, 3)] }).wall).toBe('sage');
    expect(studioFinishes(sample, { floor: 'marble' })).toEqual({ wall: 'sage', floor: 'marble' });
    expect(studioFinishes(sample, { wall: 'constructor', floor: 'sage' } as never))
      .toEqual({ wall: 'sage', floor: 'terracotta' });
  });

  it('limits the portable match to compatible v2 finishes without altering the scan', () => {
    const near = { walls: Array(4).fill('#dedcd4'), floor: '#b28a61' };
    expect(portableFinishes(near)).toEqual({ wall: 'chalk', floor: 'parquet' });
    for (const [id] of WALL_OPTIONS) for (const [tile] of FLOOR_OPTIONS) {
      const sample = { ...scan, walls: Array(4).fill(wallColors[id]), floor: floorColors[tile] };
      const { wall, floor } = portableFinishes(sample);
      expect(problem({ ...sample, wallFinish: wall, floorFinish: floor })).toBe('');
      expect(studioFinishes(sample, { wall: id, floor: tile })).toEqual({ wall: id, floor: tile });
    }
  });

  it('creates a separate verified copy and skips recovery once only for this project', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', { indexedDB });
    vi.stubGlobal('sessionStorage', {
      getItem: (id: string) => store.get(id),
      setItem: (id: string, value: string) => store.set(id, value),
      removeItem: (id: string) => store.delete(id),
    });
    const earlier = await saveGalleryDraft('white-cube-existing', EMPTY_DRAFT, 8);
    const url = await createScannedStudioProject(scan, '  My living room  ', {
      wall: scan.wallFinish, floor: scan.floorFinish,
    });
    expect(url).toMatch(/^\.\.\/#\/create\/white-cube\/white-cube-/);
    const id = url.split('/').at(-1)!;
    const saved = await loadGalleryDraft(id);
    expect(saved?.draft).toEqual({ ...EMPTY_DRAFT, title: 'My living room', wall: 'limestone', floor: 'parquet', scan });
    expect(saved?.publication).toBeUndefined();
    expect(await loadGalleryDraft('white-cube-existing')).toEqual(earlier);
    expect(consumeStudioHandoff('white-cube-existing', true)).toBe(false);
    expect(consumeStudioHandoff(id, true)).toBe(true);
    expect(consumeStudioHandoff(id, true)).toBe(false);
    expect([...store]).toEqual([]);
  });

  it('transfers the preview palette and keeps hidden furniture out of publication', async () => {
    vi.stubGlobal('window', { indexedDB });
    vi.stubGlobal('sessionStorage', { setItem: vi.fn() });
    const sample = { ...scan, floor: floorColors.walnut, walls: Array(4).fill(wallColors['ink-blue']) };
    const url = await createScannedStudioProject(sample, undefined, { hideFurniture: true });
    const saved = (await loadGalleryDraft(url.split('/').at(-1)!))!.draft;
    expect(saved).toMatchObject({ wall: 'ink-blue', floor: 'walnut', scan: { furnishings: [] } });
    expect(saved.hiddenScanFurniture).toEqual(sample.furnishings);
    const published = prepareGalleryDraftForPublication({ ...saved, artworks: [work] });
    expect(published).not.toHaveProperty('hiddenScanFurniture');
    expect(published.scan).toEqual({ ...sample, furnishings: [] });
    expect(sample.furnishings).toHaveLength(1);
  });

  it('fails closed on extra fields, invalid plans, or an incompatible base template', async () => {
    const invalid = { ...scan, photo: 'private' };
    await expect(createScannedStudioProject(invalid)).rejects.toThrow();
    expect(() => validateGalleryDraft({ ...draft, scan: invalid })).toThrow();
    expect(() => validateGalleryDraft({ ...draft, scan: { ...scan, height: -42 } })).toThrow();
    expect(() => validateGalleryDraft({ ...draft, templateId: 'pavilion' })).toThrow();
  });

  it('uses the measured dimensions for both small and oversized scanned rooms', () => {
    expect(getTemplate('white-cube', scan)).toMatchObject({ dimensions: [5, 4], height: 2.7 });
    expect(getTemplate('white-cube').dimensions).toEqual([16, 12]);
    expect(validateArtworkPlacement(draft, { ...work, x: 2 })?.code).toBe('out-of-bounds');
    const large = { ...draft, scan: { ...scan, depth: 24 }, artworks: [{ ...work, x: 9 }] };
    expect(prepareGalleryDraftForPublication(large)).toEqual(large);
  });

  it('blocks both mirrored openings and protects the floor until the sofa is cleared', () => {
    expect(validateArtworkPlacement(draft, { ...work, wall: 'south', x: 1 })?.code).toBe('opening');
    expect(validateArtworkPlacement(draft, { ...work, wall: 'west', x: 1 })?.code).toBe('opening');
    expect(validateArtworkPlacement(draft, { ...work, wall: 'west', x: -1 })).toBeNull();
    expect(validateArtworkPlacement(draft, { ...work, wall: 'north', y: .9 })?.code).toBe('opening');
    const decor = { id: 'vase', type: 'floor-vase', x: 0, z: -1.2, scale: 1, rotation: 0 } as const;
    expect(validateDecorPlacement(draft, decor)?.code).toBe('architecture');
    const cleared = { ...draft, scan: { ...scan, furnishings: [] } };
    expect(validateDecorPlacement(cleared, decor)).toBeNull();
    expect(galleryDraftSignature(cleared)).not.toBe(galleryDraftSignature(draft));
    expect(prepareGalleryDraftForPublication(cleared).scan).toEqual(cleared.scan);
    const placement = findAvailableArtworkPlacement(draft, work.id, 'north');
    expect(placement).not.toBeNull();
    expect(validateArtworkPlacement(draft, { ...work, ...placement })).toBeNull();
  });
});
