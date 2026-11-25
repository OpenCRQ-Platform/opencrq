import type { RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { Point } from './column-graph-geometry';

/**
 * Screen pixels a press travels before it draws a link: a right press released within it stays a
 * menu request, and a left one in edit mode a click.
 */
export const LINK_DRAW_TOLERANCE_PX = 4;

/** A node's centre and the reach of its ink, in pixels of the graph's container. */
export type ScreenDisc = Point & { radius: number };

/** A link being drawn, in pixels of the graph's container. */
export interface LinkDraft {
  fromId: string,
  from: Point,
  pointer: Point,
  /** The node the link would end on if released here, `null` over none that accepts it. */
  target: ScreenDisc | null,
}

export interface LinkDrawGestureOptions {
  containerRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  /** Lets the left button draw too, from a node, in place of dragging it. */
  editMode: boolean,
  /** The node under a container point a link can start at, or with `fromId` end at; `null` for none. */
  nodeAt: (point: Point, fromId: string | null) => string | null,
  discOf: (id: string) => ScreenDisc | null,
  onDraw: (fromId: string, toId: string) => void,
  /** A left gesture ends with a click the caller must not read as a selection. */
  onLeftGestureEnd: () => void,
}

export const isPastDrawTolerance = (start: Point, current: Point): boolean =>
  Math.hypot(current.x - start.x, current.y - start.y) > LINK_DRAW_TOLERANCE_PX;

interface Press {
  fromId: string,
  button: number,
  start: Point,
  drawing: boolean,
}

/**
 * A drag from a node to another draws a link between them: with the right button always, with the
 * left one in edit mode. The listeners sit on the container in the capture phase and on the
 * document, so a left press is taken from d3-zoom before it starts a pan, and a release anywhere ends
 * the gesture. Escape cancels it.
 */
export const useLinkDrawGesture = (options: LinkDrawGestureOptions): LinkDraft | null => {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const [draft, setDraft] = useState<LinkDraft | null>(null);
  /** Outlives a registration of the listeners, which a change of mode makes in the middle of a gesture. */
  const pressRef = useRef<Press | null>(null);
  const { containerRef, enabled, editMode } = options;

  useEffect(() => {
    const container = containerRef.current;
    if (container === null || !enabled) {
      return undefined;
    }
    const local = (event: MouseEvent): Point => {
      const bounds = container.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const isCanvas = (target: EventTarget | null): boolean => target instanceof HTMLCanvasElement && container.contains(target);
    const stop = (): void => {
      pressRef.current = null;
      setDraft(null);
    };

    const onDown = (event: MouseEvent): void => {
      pressRef.current = null;
      if (!isCanvas(event.target) || !(event.button === 2 || (event.button === 0 && editMode))) {
        return;
      }
      const fromId = latest.current.nodeAt(local(event), null);
      if (fromId === null) {
        return;
      }
      pressRef.current = { fromId, button: event.button, start: { x: event.clientX, y: event.clientY }, drawing: false };
      if (event.button === 0) {
        event.stopPropagation();
      }
    };

    const onMove = (event: MouseEvent): void => {
      const press = pressRef.current;
      if (press === null || (!press.drawing && !isPastDrawTolerance(press.start, { x: event.clientX, y: event.clientY }))) {
        return;
      }
      press.drawing = true;
      const { fromId } = press;
      const pointer = local(event);
      const targetId = latest.current.nodeAt(pointer, fromId);
      setDraft({
        fromId,
        from: latest.current.discOf(fromId) ?? pointer,
        pointer,
        target: targetId === null ? null : latest.current.discOf(targetId),
      });
    };

    const onUp = (event: MouseEvent): void => {
      const press = pressRef.current;
      if (press === null || event.button !== press.button) {
        return;
      }
      const { fromId, drawing, button } = press;
      stop();
      if (!drawing) {
        return;
      }
      if (button === 0) {
        latest.current.onLeftGestureEnd();
      }
      const toId = latest.current.nodeAt(local(event), fromId);
      if (toId !== null) {
        latest.current.onDraw(fromId, toId);
      }
    };

    // The browser menu would open on the right press itself on macOS and Linux, before any drag.
    const onContextMenu = (event: MouseEvent): void => {
      if (isCanvas(event.target)) {
        event.preventDefault();
      }
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && pressRef.current !== null) {
        stop();
      }
    };

    container.addEventListener('mousedown', onDown, true);
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('mouseup', onUp, true);
    container.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      container.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('mouseup', onUp, true);
      container.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [containerRef, enabled, editMode]);

  return enabled ? draft : null;
};
