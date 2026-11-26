import { describe, expect, it } from 'vitest';
import { pointerCursor } from './column-graph-cursor-utils';

const idle = { hit: null, draggable: true, dragging: false, panning: false, drawsLink: false, gesture: null } as const;

describe('pointerCursor', () => {
  it('is the default arrow over the background and anything out of reach', () => {
    expect(pointerCursor(idle)).toBe('default');
  });

  it('offers a grab over a draggable node and a pointer over one that stays put', () => {
    expect(pointerCursor({ ...idle, hit: 'node' })).toBe('grab');
    expect(pointerCursor({ ...idle, hit: 'node', draggable: false })).toBe('pointer');
  });

  it('points at a link whether nodes can be dragged or not', () => {
    expect(pointerCursor({ ...idle, hit: 'link' })).toBe('pointer');
    expect(pointerCursor({ ...idle, hit: 'link', draggable: false })).toBe('pointer');
  });

  it('closes the hand while a node is dragged or the background is panned, wherever the pointer is', () => {
    expect(pointerCursor({ ...idle, hit: 'node', dragging: true })).toBe('grabbing');
    expect(pointerCursor({ ...idle, panning: true })).toBe('grabbing');
    expect(pointerCursor({ ...idle, hit: 'link', panning: true })).toBe('grabbing');
  });

  it('draws a cross while a link is drafted or a node starts one', () => {
    expect(pointerCursor({ ...idle, hit: 'node', drawsLink: true })).toBe('crosshair');
    expect(pointerCursor({ ...idle, drawsLink: true, panning: true })).toBe('crosshair');
  });

  it('draws a cross for the box and the lasso over everything else', () => {
    expect(pointerCursor({ ...idle, gesture: 'box' })).toBe('crosshair');
    expect(pointerCursor({ ...idle, gesture: 'lasso', hit: 'node', dragging: true })).toBe('crosshair');
  });
});
