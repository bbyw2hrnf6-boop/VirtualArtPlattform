import type { GalleryDraft } from '../types';
import { hideScanFurniture, showScanFurniture } from './scanFurniture';

export default function ScannedRoomTools({ draft, onChange, onError }: {
  draft: GalleryDraft;
  onChange: (draft: GalleryDraft) => void;
  onError: (message?: string) => void;
}) {
  const { scan, hiddenScanFurniture } = draft;
  if (!scan) return null;
  const count = scan.version === 2 ? scan.furnishings.length || hiddenScanFurniture?.length || 0 : 0;
  const hidden = scan.version === 2 && !scan.furnishings.length;
  return (
    <section data-studio-tool="more" aria-label="Scanned room">
      <p className="tool-label">Your room · {scan.width} × {scan.depth} × {scan.height} m</p>
      {count > 0 && (
        <button className="catalog-control" type="button" onClick={() => {
          const result = hidden ? showScanFurniture(draft) : { draft: hideScanFurniture(draft) };
          onError(result.error);
          if (!result.error) onChange(result.draft);
        }}>{hidden ? 'Show' : 'Hide'} scanned furniture · {count}</button>
      )}
      {scan.art.length > 0 && (
        <button className="catalog-control" type="button"
          onClick={() => onChange({ ...draft, scan: { ...scan, art: [] } })}>
          Remove colour studies · {scan.art.length}
        </button>
      )}
      <p className="object-help">{hidden && count > 0
        ? 'Hidden furniture stays in this device’s draft. You can show it again here.'
        : 'Edit walls and flooring anytime. Your original scan stays separate.'}</p>
    </section>
  );
}
