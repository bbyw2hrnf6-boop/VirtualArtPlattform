export const PRODUCT_BRAND = {
  name: "LIEUVA",
  category: "Immersive 3D presentation platform",
  claim: "Give your work a place.",
  description:
    "Create, publish and explore immersive 3D spaces for art, design and ideas — directly in your browser.",
  supportingStatement:
    "Create and publish immersive 3D spaces for art, design and ideas—directly in the browser, with no 3D expertise required.",
  heroCopy: "Build a 3D exhibition directly in your browser. Share one link and let people walk through it.",
  primaryCta: "Create a Space",
  secondaryCta: "Explore the demo",
  previewLabel: "LIEUVA Early Access",
} as const;

export const productTitle = (title?: string) =>
  title ? `${title} | ${PRODUCT_BRAND.name}` : `${PRODUCT_BRAND.name} — ${PRODUCT_BRAND.category}`;
