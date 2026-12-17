import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ARTWORK_FRAME_OPTIONS, ARTWORK_MAT_OPTIONS } from "../artworkPresentation";
import { CEILING_OPTIONS, FLOOR_OPTIONS, LIGHTING_OPTIONS, WALL_OPTIONS, type FinishOption } from "../designCatalog";
import { FinishPalette } from "./FinishPalette";

const palettes: FinishOption[][] = [
  WALL_OPTIONS, FLOOR_OPTIONS, CEILING_OPTIONS, LIGHTING_OPTIONS, ARTWORK_FRAME_OPTIONS, ARTWORK_MAT_OPTIONS,
];

describe("Studio finish previews", () => {
  it("assigns each tile of the 7×7 palette exactly once", () => {
    expect(palettes.flat().map(([, tile]) => tile).sort((a,b) => a - b))
      .toEqual(Array.from({ length: 49 }, (_, i) => i));
  });

  it("keeps all labels and pressed states without pulling room textures into the picker", () => {
    for (const options of palettes) {
      const [choice, , label] = options[1];
      const markup = renderToStaticMarkup(
        <FinishPalette options={options} value={choice} onChange={() => {}} onDone={() => {}} />,
      );
      expect(markup).toContain("Selected · " + label);
      expect(markup.match(/aria-pressed="true"/g)).toHaveLength(1);
      expect(markup.match(/studio-finishes-v1.webp/g)).toHaveLength(options.length);
      expect(markup).not.toContain("premium-v3/");
      expect(markup).not.toContain("materials/aura-");
      for (const [, , text] of options) expect(markup).toContain("<span>" + text + "</span>");
    }
  });
});
