import { afterEach, describe, expect, it, vi } from 'vitest';
import { arrowFor, captionUnit, CROWDED_NODE_COUNT, fadedAlpha, LABEL_TEXT, labelDetail, LINK_WIDTH, linkArrow, linkInk } from './column-graph-paint';

describe('labelDetail', () => {
  it('draws every caption line of a graph that is not crowded, at any zoom', () => {
    expect(labelDetail(0.3, CROWDED_NODE_COUNT)).toEqual({ names: true, types: true });
  });

  it('draws the names of a crowded graph from the zoom where they read, and the types closer still', () => {
    const crowded = CROWDED_NODE_COUNT + 1;

    expect(labelDetail(0.5, crowded)).toEqual({ names: false, types: false });
    expect(labelDetail(0.8, crowded)).toEqual({ names: true, types: false });
    expect(labelDetail(1, crowded)).toEqual({ names: true, types: true });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fadedAlpha', () => {
  const inTheme = (light: boolean): void => {
    vi.stubGlobal('document', { documentElement: { classList: { contains: (name: string) => light && name === 'light' } } });
  };

  it('is 0.16 in the dark theme, which is the one without a class, and 0.22 in the light one', () => {
    inTheme(false);
    expect(fadedAlpha()).toBe(0.16);
    inTheme(true);
    expect(fadedAlpha()).toBe(0.22);
  });
});

describe('captionUnit', () => {
  const pixels = (zoom: number, emphasised: boolean): number => LABEL_TEXT * captionUnit(zoom, emphasised) * zoom;

  it('lifts an emphasised name to 12 px on screen and holds every name to 18 px', () => {
    expect(pixels(0.3, true)).toBeCloseTo(12);
    expect(pixels(0.3, false)).toBeCloseTo(9.6);
    expect(pixels(1, true)).toBeCloseTo(12);
    expect(pixels(1.2, false)).toBeCloseTo(14.4);
    expect(pixels(3, true)).toBeCloseTo(18);
    expect(pixels(3, false)).toBeCloseTo(18);
  });
});

describe('linkArrow', () => {
  it('follows the width of the link, up to one and a half times the base head', () => {
    expect(arrowFor(LINK_WIDTH).length).toBeCloseTo(8);
    expect(arrowFor(LINK_WIDTH * 2).length).toBeCloseTo(12);
    expect(arrowFor(LINK_WIDTH / 2).length).toBeCloseTo(4);
  });

  it('is left out under 3 px on screen unless the link is emphasised', () => {
    expect(linkArrow(LINK_WIDTH, 0.3, false)).toBeNull();
    expect(linkArrow(LINK_WIDTH, 0.3, true)).not.toBeNull();
    expect(linkArrow(LINK_WIDTH, 0.4, false)).not.toBeNull();
  });
});

describe('linkInk', () => {
  it('draws the link under the pointer 1.6 times wider, at full opacity, with its head', () => {
    const resting = linkInk({ width: LINK_WIDTH, alpha: 0.7 }, 0.3, { emphasised: false, pointed: false });
    const pointed = linkInk({ width: LINK_WIDTH, alpha: 0.7 }, 0.3, { emphasised: false, pointed: true });

    expect(resting).toMatchObject({ width: LINK_WIDTH, alpha: 0.7, arrow: null });
    expect(pointed.width).toBeCloseTo(LINK_WIDTH * 1.6);
    expect(pointed.alpha).toBe(1);
    expect(pointed.arrow).not.toBeNull();
  });
});
