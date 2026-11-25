import type { PointerEvent, ReactElement } from 'react';
import { useRef, useState } from 'react';
import type { Point } from './column-graph-geometry';

export type SelectionTool = 'box' | 'lasso';

/** In the pixels of the gesture layer, which covers the canvas exactly. */
export type SelectionShape = { kind: 'box', from: Point, to: Point } | { kind: 'lasso', points: ReadonlyArray<Point> };

export interface Modifiers {
  shiftKey: boolean,
  altKey: boolean,
  metaKey: boolean,
  ctrlKey: boolean,
}

interface SelectionGestureProps {
  tool: SelectionTool,
  /** Screen pixels a press travels before it draws a shape rather than clicks. */
  clickTolerance: number,
  onShape: (shape: SelectionShape, modifiers: Modifiers) => void,
  onClick: (clientX: number, clientY: number, modifiers: Modifiers) => void,
}

const modifiersOf = (event: Modifiers): Modifiers => ({ shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey });

const SHAPE_STYLE = {
  fill: 'var(--fds-color-filigran-brand-primary-transparency-10)',
  stroke: 'var(--fds-color-filigran-brand-primary)',
  strokeDasharray: '4 3',
};

/**
 * Laid over the canvas while a tool is on, so a press draws a shape instead of panning the view or
 * dragging a node. A press released where it started is a click, handed back to the canvas's own rules.
 */
export const SelectionGesture = ({ tool, clickTolerance, onShape, onClick }: SelectionGestureProps): ReactElement => {
  const [points, setPoints] = useState<ReadonlyArray<Point>>([]);
  const pressRef = useRef<{ start: Point, points: ReadonlyArray<Point> } | null>(null);

  const pointOf = (event: PointerEvent<HTMLDivElement>): Point => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  const finish = (event: PointerEvent<HTMLDivElement>): void => {
    const press = pressRef.current;
    pressRef.current = null;
    setPoints([]);
    if (press === null) {
      return;
    }
    const end = pointOf(event);
    const travelled = Math.max(...press.points.map((point) => Math.hypot(point.x - press.start.x, point.y - press.start.y)), Math.hypot(end.x - press.start.x, end.y - press.start.y));
    if (travelled <= clickTolerance) {
      onClick(event.clientX, event.clientY, modifiersOf(event));
      return;
    }
    onShape(tool === 'box' ? { kind: 'box', from: press.start, to: end } : { kind: 'lasso', points: [...press.points, end] }, modifiersOf(event));
  };

  const [first] = points;
  const last = points.at(-1);
  return (
    <div
      data-testid="column-graph-selection-gesture"
      className="absolute inset-0 cursor-crosshair touch-none"
      // The press and its release land on this layer, whose click would reach the canvas's own handler as a click on the background.
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        const start = pointOf(event);
        pressRef.current = { start, points: [start] };
        setPoints([start]);
      }}
      onPointerMove={(event) => {
        const press = pressRef.current;
        if (press === null) {
          return;
        }
        const point = pointOf(event);
        const next = tool === 'box' ? [press.start, point] : [...press.points, point];
        pressRef.current = { start: press.start, points: next };
        setPoints(next);
      }}
      onPointerUp={finish}
      onPointerCancel={() => {
        pressRef.current = null;
        setPoints([]);
      }}
    >
      {first !== undefined && last !== undefined && points.length > 1 && (
        <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible">
          {tool === 'box'
            ? (
              <rect
                x={Math.min(first.x, last.x)}
                y={Math.min(first.y, last.y)}
                width={Math.abs(last.x - first.x)}
                height={Math.abs(last.y - first.y)}
                style={SHAPE_STYLE}
              />
            )
            : <polygon points={points.map((point) => `${point.x},${point.y}`).join(' ')} style={SHAPE_STYLE} />}
        </svg>
      )}
    </div>
  );
};

export interface SelectionType {
  id: string,
  label: string,
  count: number,
}
