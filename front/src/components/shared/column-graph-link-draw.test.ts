/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LinkDrawGestureOptions } from './column-graph-link-draw';
import { isPastDrawTolerance, useLinkDrawGesture } from './column-graph-link-draw';

/** Two nodes, `a` left of `b`, each a 10 pixel square of the container. */
const nodeAt = (point: { x: number, y: number }, fromId: string | null): string | null => {
  const id = point.x < 10 ? 'a' : (point.x >= 100 && point.x < 110 ? 'b' : null);
  return id === fromId ? null : id;
};

const setUp = (overrides: Partial<LinkDrawGestureOptions> = {}) => {
  const container = document.createElement('div');
  const canvas = document.createElement('canvas');
  container.append(canvas);
  document.body.append(container);
  const onDraw = vi.fn();
  const onLeftGestureEnd = vi.fn();
  const containerRef = { current: container };
  const { result } = renderHook(() => useLinkDrawGesture({
    containerRef,
    enabled: true,
    editMode: false,
    nodeAt,
    discOf: (id) => ({ x: id === 'a' ? 5 : 105, y: 5, radius: 5 }),
    onDraw,
    onLeftGestureEnd,
    ...overrides,
  }));
  const mouse = (type: string, target: EventTarget, x: number, button: number): MouseEvent => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 5, button });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };
  return { canvas, container, result, onDraw, onLeftGestureEnd, mouse };
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('isPastDrawTolerance', () => {
  it('should leave a press that moved four pixels or less a click', () => {
    expect(isPastDrawTolerance({ x: 0, y: 0 }, { x: 4, y: 0 })).toBe(false);
    expect(isPastDrawTolerance({ x: 0, y: 0 }, { x: 4, y: 1 })).toBe(true);
  });
});

describe('useLinkDrawGesture', () => {
  it('should draw a link from the node under a right press to the node under its release', () => {
    const { canvas, result, onDraw, mouse } = setUp();
    mouse('mousedown', canvas, 5, 2);
    mouse('mousemove', canvas, 105, 2);
    expect(result.current).toEqual({ fromId: 'a', from: { x: 5, y: 5, radius: 5 }, pointer: { x: 105, y: 5 }, target: { x: 105, y: 5, radius: 5 } });
    mouse('mouseup', canvas, 105, 2);
    expect(onDraw).toHaveBeenCalledWith('a', 'b');
    expect(result.current).toBeNull();
  });

  it('should leave a right click without a move to the menu', () => {
    const { canvas, onDraw, mouse } = setUp();
    mouse('mousedown', canvas, 5, 2);
    mouse('mousemove', canvas, 7, 2);
    mouse('mouseup', canvas, 7, 2);
    expect(onDraw).not.toHaveBeenCalled();
  });

  it('should draw nothing when released over no node', () => {
    const { canvas, result, onDraw, mouse } = setUp();
    mouse('mousedown', canvas, 5, 2);
    mouse('mousemove', canvas, 50, 2);
    expect(result.current?.target).toBeNull();
    mouse('mouseup', canvas, 50, 2);
    expect(onDraw).not.toHaveBeenCalled();
  });

  it('should leave the left button to the node drag and the pan outside edit mode', () => {
    const { canvas, onDraw, mouse } = setUp();
    const pan = vi.fn();
    canvas.addEventListener('mousedown', pan);
    mouse('mousedown', canvas, 5, 0);
    mouse('mousemove', canvas, 105, 0);
    mouse('mouseup', canvas, 105, 0);
    expect(onDraw).not.toHaveBeenCalled();
    expect(pan).toHaveBeenCalled();
  });

  it('should draw with the left button in edit mode, keeping the press from the pan and the click from the selection', () => {
    const { canvas, onDraw, onLeftGestureEnd, mouse } = setUp({ editMode: true });
    const pan = vi.fn();
    canvas.addEventListener('mousedown', pan);
    mouse('mousedown', canvas, 5, 0);
    expect(pan).not.toHaveBeenCalled();
    mouse('mousemove', canvas, 105, 0);
    mouse('mouseup', canvas, 105, 0);
    expect(onDraw).toHaveBeenCalledWith('a', 'b');
    expect(onLeftGestureEnd).toHaveBeenCalled();
  });

  it('should cancel the link on Escape', () => {
    const { canvas, result, onDraw, mouse } = setUp();
    mouse('mousedown', canvas, 5, 2);
    mouse('mousemove', canvas, 105, 2);
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(result.current).toBeNull();
    mouse('mouseup', canvas, 105, 2);
    expect(onDraw).not.toHaveBeenCalled();
  });

  it('should keep the browser menu off the canvas only while the gesture is offered', () => {
    const { canvas, mouse } = setUp();
    expect(mouse('contextmenu', canvas, 5, 2).defaultPrevented).toBe(true);
    const off = setUp({ enabled: false });
    expect(off.mouse('contextmenu', off.canvas, 5, 2).defaultPrevented).toBe(false);
  });
});
