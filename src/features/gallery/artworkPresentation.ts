import type { Artwork, ArtworkFrame, ArtworkMat } from "./types";
import type { FinishOption } from "./designCatalog";

export const ARTWORK_FRAME_OPTIONS: FinishOption<ArtworkFrame>[] = [
  ["black", 39, "Thin Black"],
  ["white", 40, "Thin White"],
  ["oak", 41, "Natural Wood"],
  ["dark-wood", 42, "Dark Wood"],
  ["metal", 43, "Brushed Metal"],
  ["none", 44, "Frameless"],
];

export const ARTWORK_MAT_OPTIONS: FinishOption<ArtworkMat>[] = [
  ["white", 45, "Gallery White"],
  ["warm-white", 46, "Warm White"],
  ["black", 47, "Black"],
  ["none", 48, "No Mat"],
];

export type ArtworkPresentationMetrics = {
  imageWidth: number;
  imageHeight: number;
  matBorder: number;
  frameBorder: number;
  outerWidth: number;
  outerHeight: number;
  depth: number;
};

export function artworkPresentationMetrics(
  artwork: Pick<Artwork, "aspect" | "scale" | "frame" | "mat">,
): ArtworkPresentationMetrics {
  const imageHeight = 1.5 * artwork.scale;
  const imageWidth = imageHeight * artwork.aspect;
  const shortestEdge = Math.min(imageWidth, imageHeight);
  const matBorder =
    (artwork.mat ?? "none") === "none"
      ? 0
      : Math.min(0.18, Math.max(0.065, shortestEdge * 0.085));
  const frame = artwork.frame ?? "black";
  const frameBorder =
    frame === "none"
      ? 0.008
      : frame === "oak" || frame === "dark-wood"
        ? Math.min(0.085, Math.max(0.05, shortestEdge * 0.038))
        : Math.min(0.065, Math.max(0.038, shortestEdge * 0.03));
  const depth =
    frame === "none"
      ? 0.026
      : frame === "oak" || frame === "dark-wood"
        ? 0.078
        : 0.052;
  return {
    imageWidth,
    imageHeight,
    matBorder,
    frameBorder,
    outerWidth: imageWidth + (matBorder + frameBorder) * 2,
    outerHeight: imageHeight + (matBorder + frameBorder) * 2,
    depth,
  };
}

export function artworkFrameLabel(frame: ArtworkFrame) {
  return ARTWORK_FRAME_OPTIONS.find(([id]) => id === frame)?.[2] ?? frame;
}

export function artworkMatLabel(mat: ArtworkMat) {
  return ARTWORK_MAT_OPTIONS.find(([id]) => id === mat)?.[2] ?? mat;
}
