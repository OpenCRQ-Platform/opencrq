import {
  Button,
  IconButton,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { ChevronDown, Eye, EyeOff, Lasso, ListChecks, Network, Repeat, SquareDashed, Tags, X } from 'lucide-react';
import type { PointerEvent, ReactElement } from 'react';
import { useRef, useState } from 'react';
import type { ColumnGraphNodeAction } from './column-graph';
import type { Point } from './column-graph-geometry';
import { shortcutKeys } from './column-graph-keyboard';
import { KeyCaps, ToolHint } from './column-graph-shortcuts-dialog';
import { TooltipHintProvider } from './tooltip-hint';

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

interface SelectionBarProps {
  countsLabel: string,
  /** `null` while nothing is selected. */
  selectedLabel: string | null,
  onFrameSelection: () => void,
  tool: SelectionTool | null,
  onToolChange: (tool: SelectionTool | null) => void,
  types: ReadonlyArray<SelectionType>,
  hasSelection: boolean,
  hasNodeSelection: boolean,
  onSelectNeighbours: () => void,
  onSelectType: (typeId: string) => void,
  onInvert: () => void,
  onSelectAll: () => void,
  onClear: () => void,
  onHide: () => void,
  /** The caller's own, in the order it gave them. */
  actions: ReadonlyArray<ColumnGraphNodeAction>,
  onRunAction: (actionId: string) => void,
  /** `null` while nothing is hidden. */
  showHiddenLabel: string | null,
  onShowHidden: () => void,
}

/** The totals, then what acts on the selection. */
export const SelectionBar = ({
  countsLabel,
  selectedLabel,
  onFrameSelection,
  tool,
  onToolChange,
  types,
  hasSelection,
  hasNodeSelection,
  onSelectNeighbours,
  onSelectType,
  onInvert,
  onSelectAll,
  onClear,
  onHide,
  actions,
  onRunAction,
  showHiddenLabel,
  onShowHidden,
}: SelectionBarProps): ReactElement => (
  <TooltipHintProvider>
    <span className="whitespace-nowrap px-1 text-content-caption text-default-secondary">{countsLabel}</span>
    {selectedLabel !== null && (
      <ToolHint label={t`Frame the selection`} shortcut="fitSelection">
        <Button priority="tertiary" size="sm" onClick={onFrameSelection}>
          {selectedLabel}
        </Button>
      </ToolHint>
    )}
    <span aria-hidden className="mx-0.5 h-4 border-l border-elevation-subtle-soft" />
    <ToolHint label={t`Select in a box: drag over the nodes, Shift to add them`}>
      <IconButton
        priority="tertiary"
        size="sm"
        active={tool === 'box'}
        aria-pressed={tool === 'box'}
        aria-label={t`Select in a box`}
        icon={<SquareDashed className="size-4" aria-hidden />}
        onClick={() => onToolChange(tool === 'box' ? null : 'box')}
      />
    </ToolHint>
    <ToolHint label={t`Select in a free outline: draw around the nodes, Shift to add them`}>
      <IconButton
        priority="tertiary"
        size="sm"
        active={tool === 'lasso'}
        aria-pressed={tool === 'lasso'}
        aria-label={t`Select in a free outline`}
        icon={<Lasso className="size-4" aria-hidden />}
        onClick={() => onToolChange(tool === 'lasso' ? null : 'lasso')}
      />
    </ToolHint>
    <Menu modal={false}>
      <MenuTrigger asChild>
        <Button priority="tertiary" size="sm" endIcon={<ChevronDown className="size-3" aria-hidden />}>
          {t`Select`}
        </Button>
      </MenuTrigger>
      <MenuContent align="start">
        <MenuItem startIcon={<Network className="size-4" />} disabled={!hasSelection} onSelect={onSelectNeighbours} endIcon={<KeyCaps keys={shortcutKeys('selectNeighbours')} />}>
          {t`Select the neighbours`}
        </MenuItem>
        <MenuSub>
          <MenuSubTrigger startIcon={<Tags className="size-4" />} disabled={types.length === 0}>{t`Select by type`}</MenuSubTrigger>
          <MenuSubContent>
            {types.map((type) => (
              <MenuItem key={type.id} onSelect={() => onSelectType(type.id)} endIcon={<span className="text-default-secondary">{type.count}</span>}>
                {type.label}
              </MenuItem>
            ))}
          </MenuSubContent>
        </MenuSub>
        <MenuItem startIcon={<Repeat className="size-4" />} onSelect={onInvert}>{t`Invert the selection`}</MenuItem>
        <MenuItem startIcon={<ListChecks className="size-4" />} onSelect={onSelectAll} endIcon={<KeyCaps keys={shortcutKeys('selectAll')} />}>{t`Select all`}</MenuItem>
        <MenuSeparator />
        <MenuItem startIcon={<X className="size-4" />} disabled={!hasSelection} onSelect={onClear} endIcon={<KeyCaps keys={shortcutKeys('escape')} />}>
          {t`Clear the selection`}
        </MenuItem>
      </MenuContent>
    </Menu>
    <ToolHint label={t`Hide the selection`} shortcut="hide" reason={hasNodeSelection ? undefined : t`Select a node first`}>
      <IconButton
        priority="tertiary"
        size="sm"
        aria-disabled={!hasNodeSelection}
        aria-label={t`Hide the selection`}
        icon={<EyeOff className="size-4" aria-hidden />}
        onClick={() => {
          if (hasNodeSelection) {
            onHide();
          }
        }}
      />
    </ToolHint>
    {actions.map((action) => (
      <ToolHint key={action.id} label={action.label} reason={action.disabledReason}>
        <Button
          priority="tertiary"
          size="sm"
          startIcon={action.icon}
          /* Button paints only native `disabled`, which would drop the tab stop and the hint: these are its tertiary disabled classes under aria-disabled. */
          className="aria-disabled:bg-transparent aria-disabled:text-default-disabled"
          aria-disabled={action.disabledReason !== undefined}
          onClick={() => onRunAction(action.id)}
        >
          {action.label}
        </Button>
      </ToolHint>
    ))}
    {showHiddenLabel !== null && (
      <ToolHint label={showHiddenLabel} shortcut="showHidden">
        <Button priority="tertiary" size="sm" startIcon={<Eye className="size-3" aria-hidden />} onClick={onShowHidden}>
          {showHiddenLabel}
        </Button>
      </ToolHint>
    )}
  </TooltipHintProvider>
);
