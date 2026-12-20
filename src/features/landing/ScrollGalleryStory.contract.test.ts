import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { ScrollGalleryStory } from './ScrollGalleryStory';
import { StoryPoster } from './StoryPoster';

describe('Product-story handoff and fallback', () => {
  it('keeps literal product copy and real create links available before WebGL starts', () => {
    const html = renderToStaticMarkup(createElement(ScrollGalleryStory, { onOpenStudio: () => undefined }));
    const poster = renderToStaticMarkup(createElement(StoryPoster));
    for (const markup of [html, poster]) {
      expect(markup).toContain('field-studies.webp');
      expect(markup).toContain('Build a 3D exhibition directly in your browser.');
      expect(markup).toContain('Create a Space');
    }
    expect(html).toContain('Studio demo · 20s');
    expect(html).not.toContain('Play the film');
    expect(poster).toContain('href="#/create"');
    expect(html).not.toContain('Open this Space in Studio');
    expect(html).toContain('directly in your browser');
    expect(html).toContain('sgs__accessible-sequence');
    expect(html).not.toContain('Danny');
  });
});
