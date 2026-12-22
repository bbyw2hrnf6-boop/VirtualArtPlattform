import { describe, expect, it } from "vitest";
import appSource from "../../App.tsx?raw";
import menuSource from "./ExploreSpacesMenu.tsx?raw";

describe("landing Space discovery contract", () => {
  it("opens a dedicated Space dialog instead of scrolling to Discover", () => {
    expect(appSource).toContain("<BrandHero onExplore={openSpaces}");
    expect(appSource).toContain("<ExploreSpacesMenu");
    expect(appSource).toContain("open={spacesOpen}");
    expect(appSource).toContain("focusSpaceId={focusedSpaceId}");
    expect(appSource).not.toContain("function DiscoverGalleries");
    expect(appSource).not.toContain("#discover-spaces");
  });

  it("keeps the Danny Hirsch reference Space pinned ahead of live rooms", () => {
    const pinnedIndex = menuSource.indexOf("space-menu-card--pinned");
    const liveRoomsIndex = menuSource.indexOf("orderedSpaces.slice(0, 8).map");

    expect(menuSource).toContain("Danny Hirsch Arts · Reference Space");
    expect(menuSource).toContain("Threshold");
    expect(menuSource).toContain("./assets/demo/threshold-angle-v3.webp");
    expect(appSource).toContain("./assets/demo/threshold-front-v3.webp");
    expect(pinnedIndex).toBeGreaterThan(-1);
    expect(pinnedIndex).toBeLessThan(liveRoomsIndex);
  });

  it("loads real published rooms with searchable room imagery", () => {
    expect(menuSource).toContain("galleryRepository");
    expect(menuSource).toContain(".discover()");
    expect(menuSource).toContain("space.coverSrc ?? fallback");
    expect(menuSource).toContain('type="search"');
  });

  it("distinguishes the guest listing window from exhibition hosting", () => {
    expect(menuSource).toContain("Approved guest listings in Explore end 7 days after first publication.");
    expect(menuSource).not.toContain("7-day exhibition");
    expect(menuSource).not.toContain("7 days after review");
  });

  it("keeps the independent showcase collection in the product-proof section", () => {
    expect(appSource).toContain("<ShowcaseCollection />");
    expect(appSource.match(/<ShowcaseCollection/g)).toHaveLength(1);
    expect(appSource).not.toContain("room-showcase--embedded");
  });
});
