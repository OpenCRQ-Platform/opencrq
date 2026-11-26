import { t } from '@lingui/core/macro';
import type { ColumnGraphFilters, ColumnGraphFilterSection } from './column-graph-filters-utils';
import type { ColumnGraphLegendContent, ColumnGraphLegendRow } from './column-graph-legend';
import type { ColumnGraphViews } from './column-graph-toolbar';
import type { GraphStep } from './graph-history-utils';
import { stepLabelOf } from './graph-history';

type Record = (step: GraphStep) => void;

/*
 * A card's callbacks close over the state of the render that made them, so a step undone later
 * calls the ones of the latest render, looked up by id, rather than the ones it recorded.
 */

const legendRow = (content: ColumnGraphLegendContent | undefined, rowId: string): ColumnGraphLegendRow | undefined =>
  content?.sections.flatMap((section) => section.rows).find((row) => row.id === rowId);

const runLegendAction = (latest: () => ColumnGraphLegendContent | undefined, rowId: string, actionId: string): void => {
  legendRow(latest(), rowId)?.actions?.find((action) => action.id === actionId)?.onSelect();
};

/** The legend rows whose hide action is on: "Show the hidden nodes" turns them off. */
export const legendRowsHidden = (content: ColumnGraphLegendContent | undefined): Array<string> =>
  content?.sections.flatMap((section) => section.rows).filter((row) => row.actions?.some((action) => action.id === 'hide' && action.pressed === true) === true).map((row) => row.id) ?? [];

export const showLegendRowsAgain = (latest: () => ColumnGraphLegendContent | undefined, rowIds: ReadonlyArray<string>): void => {
  for (const rowId of rowIds) {
    runLegendAction(latest, rowId, 'hide');
  }
};

/** The legend, its row toggles recorded: each of them is undone by running it once more. */
export const undoableLegend = (
  content: ColumnGraphLegendContent,
  record: Record,
  latest: () => ColumnGraphLegendContent | undefined,
): ColumnGraphLegendContent => ({
  ...content,
  sections: content.sections.map((section) => ({
    ...section,
    rows: section.rows.map((row): ColumnGraphLegendRow => {
      const { onToggleFaded, actions, toggle, label: rowLabel } = row;
      const fadeAgain = (): void => legendRow(latest(), row.id)?.onToggleFaded?.();
      return {
        ...row,
        onToggleFaded: onToggleFaded === undefined
          ? undefined
          : () => {
            onToggleFaded();
            record({ label: row.faded === true ? t`bring back ${rowLabel}` : t`fade ${rowLabel}`, undo: fadeAgain, redo: fadeAgain });
          },
        actions: actions?.map((action) => (action.pressed === undefined
          ? action
          : {
            ...action,
            onSelect: () => {
              action.onSelect();
              const again = (): void => runLegendAction(latest, row.id, action.id);
              const actionText = stepLabelOf(action.label);
              // An action may name its row's type or not ("Hide" beside "Web application").
              record({ label: action.label.includes(rowLabel) ? actionText : `${actionText} ${rowLabel}`, undo: again, redo: again });
            },
          })),
        toggle: toggle === undefined
          ? undefined
          : {
            ...toggle,
            onChange: (checked) => {
              toggle.onChange(checked);
              record({
                label: checked ? t`turn on ${rowLabel}` : t`turn off ${rowLabel}`,
                undo: () => legendRow(latest(), row.id)?.toggle?.onChange(!checked),
                redo: () => legendRow(latest(), row.id)?.toggle?.onChange(checked),
              });
            },
          },
      };
    }),
  })),
});

const filterSection = (filters: ColumnGraphFilters | undefined, id: string): ColumnGraphFilterSection | undefined =>
  filters?.sections.find((section) => section.id === id);

const restoreSection = (latest: () => ColumnGraphFilters | undefined, was: ColumnGraphFilterSection): void => {
  const now = filterSection(latest(), was.id);
  if (now?.kind === 'single' && was.kind === 'single' && now.value !== was.value) {
    now.onChange(was.value);
  }
  if (now?.kind === 'multi' && was.kind === 'multi') {
    const checked = new Set(now.checked);
    const wanted = new Set(was.checked);
    for (const option of now.options) {
      if (checked.has(option.id) !== wanted.has(option.id)) {
        now.onToggle(option.id);
      }
    }
  }
};

export const undoableFilters = (
  filters: ColumnGraphFilters,
  record: Record,
  latest: () => ColumnGraphFilters | undefined,
): ColumnGraphFilters => ({
  ...filters,
  onClear: () => {
    const before = filters.sections;
    filters.onClear();
    record({
      label: t`clear the filters`,
      undo: () => before.forEach((section) => restoreSection(latest, section)),
      redo: () => latest()?.onClear(),
    });
  },
  sections: filters.sections.map((section): ColumnGraphFilterSection => {
    if (section.kind === 'multi') {
      return {
        ...section,
        onToggle: (optionId) => {
          section.onToggle(optionId);
          const option = section.options.find((candidate) => candidate.id === optionId)?.label ?? '';
          const again = (): void => {
            const now = filterSection(latest(), section.id);
            if (now?.kind === 'multi') {
              now.onToggle(optionId);
            }
          };
          record({ label: section.checked.includes(optionId) ? t`filter out ${option}` : t`show ${option}`, undo: again, redo: again });
        },
      };
    }
    return {
      ...section,
      onChange: (optionId) => {
        const before = section.value;
        section.onChange(optionId);
        const option = section.options.find((candidate) => candidate.id === optionId)?.label ?? '';
        const { title } = section;
        const choose = (value: string): void => {
          const now = filterSection(latest(), section.id);
          if (now?.kind === 'single') {
            now.onChange(value);
          }
        };
        record({ label: t`${title}: ${option}`, undo: () => choose(before), redo: () => choose(optionId) });
      },
    };
  }),
});

export const undoableViews = <V extends string>(
  views: ColumnGraphViews<V>,
  record: Record,
  latest: () => ColumnGraphViews<V> | undefined,
): ColumnGraphViews<V> => ({
  ...views,
  onChange: (value) => {
    const before = views.value;
    if (value === before) {
      return;
    }
    views.onChange(value);
    const view = stepLabelOf(views.choices.find((choice) => choice.value === value)?.label ?? '');
    record({ label: t`switch to ${view}`, undo: () => latest()?.onChange(before), redo: () => latest()?.onChange(value) });
  },
});
