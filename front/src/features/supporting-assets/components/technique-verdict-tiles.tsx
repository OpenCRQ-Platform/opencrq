import { Icon, Text } from '@filigran/design-system';
import { Trans } from '@lingui/react/macro';
import type { CSSProperties, FunctionComponent } from 'react';
import type { TechniqueVerdict } from '@app/module/client';
import type { TileVerdict } from './technique-verdict-utils';
import { cn } from '../../../utils';
import { feedbackFigureColor, feedbackFillColor } from '../../finding-score';
import { hiddenByClearanceLabel, notAssessedLegendLabel, tileSubtitle, verdictFamily, verdictLabel } from './technique-verdict-labels';
import { TILE_VERDICTS, VERDICT_ORDER } from './technique-verdict-utils';

const LEGEND_ICON_SIZE = 16;

/* eslint-disable lingui/no-unlocalized-strings -- CSS values, not copy */
const swatchStyle = (verdict: TechniqueVerdict): CSSProperties => {
  const family = verdictFamily(verdict);
  if (family === null) {
    return {};
  }
  const color = feedbackFillColor(family);
  return {
    background: `color-mix(in srgb, ${color} 22%, transparent)`,
    borderColor: `color-mix(in srgb, ${color} 40%, transparent)`,
    boxShadow: `inset 3px 0 0 0 ${color}`,
  };
};
/* eslint-enable lingui/no-unlocalized-strings */

const Swatch: FunctionComponent<{ verdict: TechniqueVerdict, className?: string }> = ({ verdict, className }) => (
  <span
    aria-hidden="true"
    className={cn('block size-3 shrink-0 rounded-[3px] border border-elevation-subtle', verdict === 'out_of_category' && 'border-dashed', className)}
    style={swatchStyle(verdict)}
  />
);

interface TechniqueVerdictTilesProps {
  counts: Record<TechniqueVerdict, number>,
  /** Counted in `counts`: the cells of each verdict the reader's markings hide. */
  hiddenCounts: Record<TechniqueVerdict, number>,
  active: TileVerdict | null,
  onToggle: (verdict: TileVerdict) => void,
}

export const TechniqueVerdictTiles: FunctionComponent<TechniqueVerdictTilesProps> = ({ counts, hiddenCounts, active, onToggle }) => (
  <div className="grid grid-cols-[repeat(5,minmax(0,1fr))] gap-3">
    {TILE_VERDICTS.map((verdict) => {
      const family = verdictFamily(verdict);
      const isActive = active === verdict;
      return (
        <button
          key={verdict}
          type="button"
          aria-pressed={isActive}
          onClick={() => onToggle(verdict)}
          className={cn(
            'flex min-w-0 flex-col items-start gap-1.5 rounded-md border px-4 py-3 text-left',
            isActive ? 'bg-[var(--bg-elevation-default-layer-2)]' : 'border-elevation-subtle hover:bg-[var(--bg-elevation-default-layer-1)]',
          )}
          style={isActive && family !== null ? { borderColor: feedbackFillColor(family) } : undefined}
        >
          <span className="flex items-center gap-2 font-content-caption text-content-caption font-semibold text-default-secondary">
            <Swatch verdict={verdict} />
            {verdictLabel(verdict)}
          </span>
          <span
            className="font-title-2xl text-title-2xl tabular-nums"
            style={family === null ? undefined : { color: feedbackFigureColor(family) }}
          >
            {counts[verdict]}
          </span>
          <span className="font-content-caption text-content-caption text-default-secondary">
            {tileSubtitle(verdict)}
            {hiddenCounts[verdict] > 0 && <> · {hiddenByClearanceLabel(hiddenCounts[verdict])}</>}
          </span>
        </button>
      );
    })}
  </div>
);

export const TechniqueVerdictLegend: FunctionComponent<{ categoryLabel: string }> = ({ categoryLabel }) => (
  <Text as="div" variant="content-compact" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-default-secondary">
    {VERDICT_ORDER.map((verdict) => (
      <span key={verdict} className="flex items-center gap-1.5">
        <Swatch verdict={verdict} />
        {verdict === 'not_assessed' ? notAssessedLegendLabel(categoryLabel) : verdictLabel(verdict)}
      </span>
    ))}
    <span aria-hidden="true" className="h-4 w-px bg-[var(--border-elevation-subtle)]" />
    <span className="flex items-center gap-1.5">
      <Icon name="bug" size={LEGEND_ICON_SIZE} />
      <Trans>Vulnerability</Trans>
    </span>
    <span className="flex items-center gap-1.5">
      <Icon name="sliders-horizontal" size={LEGEND_ICON_SIZE} />
      <Trans>Misconfiguration</Trans>
    </span>
    <span className="flex items-center gap-1.5">
      <Icon name="list-checks" size={LEGEND_ICON_SIZE} />
      <Trans>Compliance check</Trans>
    </span>
    <span className="flex items-center gap-1.5">
      <Icon name="shield" size={LEGEND_ICON_SIZE} />
      <Trans>Prevention</Trans>
    </span>
    <span className="flex items-center gap-1.5">
      <Icon name="eye" size={LEGEND_ICON_SIZE} />
      <Trans>Detection</Trans>
    </span>
  </Text>
);
