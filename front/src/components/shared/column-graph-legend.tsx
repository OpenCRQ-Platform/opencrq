import { IconButton, Switch, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent, ReactNode } from 'react';
import { LEGEND_EDGE_OFFSET_PX } from './column-graph-legend-utils';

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
  /** An icon button shown while the pointer or the focus is on the row, and kept once `pressed`. */
  action?: { label: string, icon: ReactNode, pressed?: boolean, onSelect: () => void },
  toggle?: { checked: boolean, disabled?: boolean, onChange: (checked: boolean) => void },
}

export interface ColumnGraphLegendSection {
  id: string,
  title?: string,
  rows: ReadonlyArray<ColumnGraphLegendRow>,
}

/** What a card puts in its graph's legend. */
export interface ColumnGraphLegendContent {
  sections: ReadonlyArray<ColumnGraphLegendSection>,
}

const stopPropagation = (event: { stopPropagation: () => void }): void => event.stopPropagation();

const Count: FunctionComponent<{ count?: number }> = ({ count }) => (
  count === undefined ? null : <span className="tabular-nums text-default-secondary">{count}</span>
);

const Row: FunctionComponent<{ row: ColumnGraphLegendRow }> = ({ row }) => {
  const { label, swatch, count, faded, onToggleFaded, action, toggle } = row;
  if (toggle !== undefined) {
    return (
      <div className="flex items-center justify-between gap-2 px-1 py-0.5">
        <Switch
          label={label}
          checked={toggle.checked}
          disabled={!toggle.checked && toggle.disabled === true}
          onCheckedChange={toggle.onChange}
        />
        <Count count={count} />
      </div>
    );
  }
  const content = (
    <>
      {swatch !== undefined && <span className={`flex shrink-0 items-center ${faded === true ? 'opacity-40' : ''}`}>{swatch}</span>}
      <span className={`min-w-0 flex-1 break-words ${faded === true ? 'line-through' : ''}`}>{label}</span>
      <Count count={count} />
    </>
  );
  return (
    <div className="group flex items-center gap-1">
      {onToggleFaded === undefined
        ? <div className="flex min-w-0 flex-1 items-center gap-2 px-1 py-0.5 text-content-caption text-default-primary">{content}</div>
        : (
          <button
            type="button"
            aria-pressed={faded !== true}
            aria-label={faded === true ? t`Bring back ${label}` : t`Fade ${label}`}
            onClick={onToggleFaded}
            className={`flex min-w-0 flex-1 items-center gap-2 rounded-sm border-0 bg-transparent px-1 py-0.5 text-left text-content-caption hover:bg-hover ${faded === true ? 'text-default-secondary' : 'text-default-primary'}`}
          >
            {content}
          </button>
        )}
      {action !== undefined && (
        <span className={action.pressed === true ? undefined : 'opacity-[0] focus-within:opacity-[1] group-hover:opacity-[1]'}>
          <IconButton
            priority="tertiary"
            size="sm"
            aria-pressed={action.pressed}
            aria-label={action.label}
            icon={action.icon}
            onClick={action.onSelect}
          />
        </span>
      )}
    </div>
  );
};

interface ColumnGraphLegendProps {
  content: ColumnGraphLegendContent,
  /** A sentence under the sections, such as how the wheel zooms. */
  hint?: string,
}

/**
 * A plain list of what the graph draws, on a translucent surface in the canvas's bottom left corner,
 * which the toolbar below leaves free. Its place is marked as a panel, so the framing keeps the
 * drawing clear of it.
 */
export const ColumnGraphLegend: FunctionComponent<ColumnGraphLegendProps> = ({ content, hint }) => (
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
    {content.sections.map((section) => (
      <section key={section.id} className="flex flex-col gap-0.5">
        {section.title !== undefined && (
          <Text as="h3" variant="content-caption" className="px-1 pt-1 text-default-secondary">{section.title}</Text>
        )}
        {section.rows.map((row) => <Row key={row.id} row={row} />)}
      </section>
    ))}
    {hint !== undefined && <Text as="p" variant="content-caption" className="m-0 px-1 text-default-secondary">{hint}</Text>}
  </div>
);
