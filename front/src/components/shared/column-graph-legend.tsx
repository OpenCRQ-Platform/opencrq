import { IconButton, Switch } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cloneElement, isValidElement } from 'react';
import type { FunctionComponent, ReactNode } from 'react';
import { LEGEND_EDGE_OFFSET_PX } from './column-graph-legend-utils';
import { TooltipHint, TooltipHintProvider } from './tooltip-hint';

export interface ColumnGraphLegendRow {
  id: string,
  label: string,
  /** Left out for a plain sentence, which then wraps under the rows. */
  swatch?: ReactNode,
  count?: number,
  /** Drawn struck through, its swatch dimmed. */
  faded?: boolean,
  /** Makes the row a button that fades what it stands for, or brings it back. */
  onToggleFaded?: () => void,
  /** The nodes a click on the row selects in place of the selection, for a row that fades nothing: the carriers of a badge. */
  selects?: ReadonlyArray<string>,
  /** Struck through like a faded row: what the row stands for is not drawn. */
  hidden?: boolean,
  /** Icon buttons beside the row, OpenCTI's "Group by type". */
  actions?: ReadonlyArray<{ id: string, label: string, icon: ReactNode, pressed?: boolean, onSelect: () => void }>,
  toggle?: { checked: boolean, disabled?: boolean, onChange: (checked: boolean) => void, hint?: string },
}

export interface ColumnGraphLegendSection {
  id: string,
  title?: string,
  rows: ReadonlyArray<ColumnGraphLegendRow>,
}

/** What a card puts in its graph's legend. */
export interface ColumnGraphLegendContent {
  sections: ReadonlyArray<ColumnGraphLegendSection>,
  /** The nodes the legend hides, which the graph leaves out and counts with the ones its reader hid. */
  hiddenIds?: ReadonlySet<string>,
  /** Told when the graph's "Show hidden" brings every hidden node back. */
  onShowHidden?: () => void,
}

const stopPropagation = (event: { stopPropagation: () => void }): void => event.stopPropagation();

/** OpenCTI's legend buttons hold a small (20 px) icon, whatever size a caller gave. */
const actionIcon = (icon: ReactNode): ReactNode => (isValidElement<{ className?: string }>(icon) ? cloneElement(icon, { className: 'size-5' }) : icon);

const Count: FunctionComponent<{ count?: number }> = ({ count }) => (
  count === undefined ? null : <span className="tabular-nums text-default-secondary">{count}</span>
);

type SelectNodes = (nodeIds: ReadonlyArray<string>) => void;

const Row: FunctionComponent<{ row: ColumnGraphLegendRow, onSelectNodes?: SelectNodes }> = ({ row, onSelectNodes }) => {
  const { label, swatch, count, faded, hidden, onToggleFaded, selects, actions, toggle } = row;
  const struck = faded === true || hidden === true;
  if (toggle !== undefined) {
    const switchControl = (
      <Switch
        label={label}
        checked={toggle.checked}
        disabled={!toggle.checked && toggle.disabled === true}
        onCheckedChange={toggle.onChange}
      />
    );
    return (
      <div className="flex items-center justify-between gap-2 px-1 py-0.5">
        <TooltipHintProvider>
          {toggle.hint === undefined ? switchControl : <TooltipHint hint={toggle.hint}><span>{switchControl}</span></TooltipHint>}
        </TooltipHintProvider>
        <Count count={count} />
      </div>
    );
  }
  const content = (
    <>
      {swatch !== undefined && <span className={`flex shrink-0 items-center ${struck ? 'opacity-40' : ''}`}>{swatch}</span>}
      <span className={`min-w-0 flex-1 break-words ${struck ? 'line-through' : ''}`}>{label}</span>
      <Count count={count} />
    </>
  );
  const main = ((): ReactNode => {
    if (onToggleFaded !== undefined) {
      return (
        <button
          type="button"
          aria-pressed={faded !== true}
          aria-label={count === undefined ? label : `${label}: ${count}`}
          onClick={onToggleFaded}
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-sm border-0 bg-transparent px-1 py-0.5 text-left text-content-caption hover:bg-hover ${struck ? 'text-default-secondary' : 'text-default-primary'}`}
        >
          {content}
        </button>
      );
    }
    if (selects !== undefined && selects.length > 0 && onSelectNodes !== undefined) {
      const carriers = selects.length;
      return (
        <TooltipHintProvider>
          <TooltipHint hint={t`Select the nodes that carry it`} side="right">
            <button
              type="button"
              aria-label={t`Select the ${carriers} nodes carrying: ${label}`}
              onClick={() => onSelectNodes(selects)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-sm border-0 bg-transparent px-1 py-0.5 text-left text-content-caption hover:bg-hover text-default-primary"
            >
              {content}
            </button>
          </TooltipHint>
        </TooltipHintProvider>
      );
    }
    return <div className="flex min-w-0 flex-1 items-center gap-2 px-1 py-0.5 text-content-caption text-default-primary">{content}</div>;
  })();
  return (
    <div className="flex items-center gap-1">
      {main}
      {actions !== undefined && actions.length > 0 && (
        <TooltipHintProvider>
          {actions.map((action) => (
            <TooltipHint key={action.id} hint={action.label} side="right">
              <IconButton
                priority="tertiary"
                size="sm"
                active={action.pressed === true}
                aria-pressed={action.pressed}
                aria-label={action.label}
                icon={actionIcon(action.icon)}
                onClick={action.onSelect}
              />
            </TooltipHint>
          ))}
        </TooltipHintProvider>
      )}
    </div>
  );
};

interface ColumnGraphLegendProps {
  content: ColumnGraphLegendContent,
  /** The ids of the sections folded to their title. */
  folded: ReadonlyArray<string>,
  onToggleSection: (id: string) => void,
  onSelectNodes?: SelectNodes,
}

/**
 * A plain list of what the graph draws, on a translucent surface in the canvas's bottom left corner,
 * which the toolbar below leaves free. A titled section folds to its title, so a long legend keeps
 * every title in reach. Its place is marked as a panel, so the framing keeps the drawing clear of it.
 */
export const ColumnGraphLegend: FunctionComponent<ColumnGraphLegendProps> = ({ content, folded, onToggleSection, onSelectNodes }) => (
  <div
    data-column-graph-panel=""
    data-column-graph-legend=""
    role="region"
    aria-label={t`Graph legend`}
    style={{ left: LEGEND_EDGE_OFFSET_PX, bottom: LEGEND_EDGE_OFFSET_PX }}
    className="absolute z-10 flex max-h-[60%] w-[248px] flex-col gap-2 overflow-y-auto rounded-md bg-[color-mix(in_srgb,var(--fds-bg-elevation-default-layer-1)_82%,transparent)] p-2 backdrop-blur-sm"
    onClick={stopPropagation}
    onDoubleClick={stopPropagation}
    onContextMenu={stopPropagation}
    onPointerMove={stopPropagation}
  >
    {content.sections.map((section) => {
      const isFolded = section.title !== undefined && folded.includes(section.id);
      const Chevron = isFolded ? ChevronRight : ChevronDown;
      return (
        <section key={section.id} className="flex flex-col gap-0.5">
          {section.title !== undefined && (
            <h3 className="m-0 font-[inherit]">
              <button
                type="button"
                aria-expanded={!isFolded}
                onClick={() => onToggleSection(section.id)}
                className="flex w-full items-center gap-1 rounded-sm border-0 bg-transparent px-1 pt-1 text-left text-content-caption text-default-secondary hover:bg-hover"
              >
                <Chevron className="size-3.5 shrink-0" aria-hidden />
                {section.title}
              </button>
            </h3>
          )}
          {!isFolded && section.rows.map((row) => <Row key={row.id} row={row} onSelectNodes={onSelectNodes} />)}
        </section>
      );
    })}
  </div>
);
