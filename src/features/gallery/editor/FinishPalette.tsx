import { publicAssetUrl } from "../../../services/publicAssetUrl";
import type { FinishOption } from "../designCatalog";

const atlas = publicAssetUrl("assets/materials/studio-finishes-v1.webp");

export function FinishPalette<T extends string>({
  options, value, onChange, onDone,
}: {
  options: FinishOption<T>[];
  value: T;
  onChange: (value: T) => void;
  onDone?: () => void;
}) {
  return (
    <div className="swatches">
      {onDone && <p className="object-help swatch-current" aria-live="polite">
        Selected · {options.find(([id]) => id === value)?.[2]}
      </p>}
      {options.map(([id, tile, label]) => (
        <button type="button" key={id} className={value === id ? "active" : ""}
          aria-pressed={value === id} onClick={() => id !== value && onChange(id)}>
          <i aria-hidden="true" style={{
            background: `url("${atlas}") ${tile % 7 * 100 / 6}% ${Math.floor(tile / 7) * 100 / 6}% / 700% 700%`,
          }} />
          <span>{label}</span>
        </button>
      ))}
      {onDone && <button type="button" className="inspector-done material-done" onClick={onDone}>Done · Back to room</button>}
    </div>
  );
}
