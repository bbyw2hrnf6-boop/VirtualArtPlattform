import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PitchSections } from './PitchSections';
import { StoryPoster } from './StoryPoster';
import ThreeWorldStory from './ThreeWorldStory';
import { WORLD_CHAPTERS, WORLD_STORY_DURATION } from './threeWorldStoryModel';
import captions from '../../../public/assets/films/three-worlds-en.vtt?raw';

describe('Homepage access and timing', () => {
  it('distinguishes preparation from the permanent Data Saver path', () => {
    const pending = renderToStaticMarkup(createElement(StoryPoster, { pending: true }));
    const saved = renderToStaticMarkup(createElement(StoryPoster));
    expect(pending).toContain('Studio demo · 20s');
    expect(pending).toContain('disabled');
    expect(saved).toContain('href="#/demo"');
    expect(saved).not.toContain('disabled');
    for (const html of [pending, saved]) expect(html).toContain('href="#/create"');
  });

  it('distinguishes hosting, listing and local draft terms before creation', () => {
    const html = renderToStaticMarkup(createElement(PitchSections));
    expect(html).toContain('scan your own rectangular room');
    expect(html).toContain('Five guided photos');
    expect(html).toContain('Your room photos stay in the browser.');
    expect(html).toContain('A draft stays on your device.');
    expect(html).toContain('365 days');
    expect(html).toContain('seven days after first publication');
    expect(html).toContain('won’t transfer guest Spaces');
    expect(html).toContain('Permanent hosting and billing are not active.');
  });

  it('does not request movie or caption files on the still path', () => {
    const html = renderToStaticMarkup(createElement(ThreeWorldStory));
    expect(html).toContain('preload="none"');
    expect(html).not.toMatch(/\.mp4|\.vtt/);
    expect(html).toContain('Obsidian');
  });

  it('keeps captions within their corresponding film chapters', () => {
    const [header, ...blocks] = captions.trim().split(/\r?\n\r?\n/);
    expect(header).toBe('WEBVTT');
    let previousEnd = 0;
    const visited = new Set<string>();
    for (const block of blocks) {
      const match = /^00:00:(\d{2}\.\d{3}) --> 00:00:(\d{2}\.\d{3})[^\n]*\n\S/.exec(block);
      expect(match).toBeTruthy();
      const start = Number(match![1]), end = Number(match![2]);
      expect(start).toBeGreaterThanOrEqual(previousEnd);
      expect(end).toBeGreaterThan(start);
      const chapter = WORLD_CHAPTERS.find(c => start >= c.start && end <= c.end);
      expect(chapter).toBeDefined();
      visited.add(chapter!.id);
      previousEnd = end;
    }
    expect(previousEnd).toBeLessThanOrEqual(WORLD_STORY_DURATION);
    expect([...visited]).toEqual(WORLD_CHAPTERS.map(c => c.id));
  });
});
