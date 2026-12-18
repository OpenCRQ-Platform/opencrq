import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { CapabilityFunction } from '@app/module/client';
import { Icon, Text } from '@filigran/design-system';
import type { ReactNode } from 'react';
import type { ControlTechniqueTestReading, CoveredTechniqueTestReading, TechniqueTestOutcome } from '../types/validation';
import type { CellBar, HighlightedTechnique } from '../../../../components/shared/ttp-matrix-cell';
import type { EfficacyVerdict } from '../utils/engine-efficacy-utils';
import type { TestedUncoveredReading } from '../utils/control-technique-readings-utils';
import { CellBars } from '../../../../components/shared/ttp-matrix-cell';
import { GapIcon } from '../../../../components/ui/gap-icon';
import { cn } from '../../../../utils';
import { feedbackFigureColor, feedbackFillColor } from '../../../finding-score';
import { efficacyFigureColor } from '../components/engine-efficacy-cells';
import { formatEnginePercent } from '../utils/engine-efficacy-utils';
import { FUNCTION_COLOR } from '../utils/technique-matrix-utils';
import { verdictOfTechnique } from '../utils/control-technique-readings-utils';
import { testResultLine } from './test-result-text';

const BAR_ICON_SIZE = 16;
const DECLARED_BAR_COLOR = 'var(--text-default-secondary)';
const CONFIRMED_BAR_COLOR = 'var(--color-filigran-brand-primary)';

type Origin = Array<{ label: string, value: string }>;

/** What a cell needs from the matrix it sits in. */
export interface CellContext {
  capabilityFunction: CapabilityFunction,
  /** Whether an active edge ties the technique to the control. */
  isLinked: (techniqueId: string) => boolean,
  /** Opens the efficacy's explanation for the technique. */
  onExplain: (techniqueId: string) => void,
}

const declaredBar = (reading: CoveredTechniqueTestReading): CellBar => {
  const declared = formatEnginePercent(reading.declared);
  return {
    ratio: reading.declared,
    fillColor: DECLARED_BAR_COLOR,
    figureColor: DECLARED_BAR_COLOR,
    figure: declared,
    label: t`Declared ${declared}`,
    icon: <GapIcon name="pen-line" size={BAR_ICON_SIZE} />,
    name: t({ message: 'Declared', context: 'engine efficacy' }),
  };
};

const resultBar = (reading: ControlTechniqueTestReading, ratio: number): CellBar => {
  const isLowered = verdictOfTechnique(reading) === 'lowered';
  // A result the engine does not count keeps the declaration's neutral tone, never the covered ones.
  const color = reading.covered ? CONFIRMED_BAR_COLOR : DECLARED_BAR_COLOR;
  const rate = formatEnginePercent(ratio);
  return {
    ratio,
    fillColor: isLowered ? feedbackFillColor('warning') : color,
    figureColor: (reading.covered ? efficacyFigureColor(reading) : undefined) ?? color,
    figure: rate,
    label: t`Tests ${rate}`,
    icon: <Icon name="flask-conical" size={BAR_ICON_SIZE} />,
    name: t({ message: 'Tests', context: 'test result' }),
  };
};

const coveredVerdictLabel = (verdict: Exclude<EfficacyVerdict, 'untested'>): string =>
  (verdict === 'lowered' ? t`Covered · lowered by the tests` : t`Covered · confirmed by the tests`);

/**
 * A tested cell's tooltip: the verdict in its tone, the engine efficacy where the engine reads one,
 * the cell's bars named, and the tests behind the result.
 */
const TestedCellTooltip = ({ verdict, verdictColor, efficacy, efficacyColor, bars, result, origin }: {
  verdict: string,
  verdictColor: string,
  efficacy?: string,
  efficacyColor?: string,
  bars: Array<CellBar>,
  result: string,
  origin?: string,
}): ReactNode => (
  <>
    <Text as="span" variant="content-compact-medium" className="flex items-center gap-1.5" style={{ color: verdictColor }}>
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: verdictColor }} />
      {verdict}
    </Text>
    {efficacy !== undefined && (
      <span className="flex items-baseline gap-2">
        <Text as="span" variant="title-md" className="tabular-nums" style={efficacyColor === undefined ? undefined : { color: efficacyColor }}>{efficacy}</Text>
        <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Engine efficacy</Trans></Text>
      </span>
    )}
    <CellBars bars={bars} named />
    <Text as="span" variant="content-compact" className="text-default-secondary">{result}</Text>
    {origin !== undefined && <Text as="span" variant="content-compact" className="text-default-secondary">{origin}</Text>}
  </>
);

/** What a tested cell carries, said once above the matrix. */
export const MatrixLegend = (): ReactNode => (
  <div className="flex flex-wrap items-center gap-3.5 text-default-secondary">
    <span className="flex items-center gap-1.5">
      <Text as="span" variant="title-sm" aria-hidden="true" className="text-default-primary">%</Text>
      <Text as="span" variant="content-compact"><Trans>Engine efficacy, on the tested techniques</Trans></Text>
    </span>
    <span className="flex items-center gap-1.5">
      <GapIcon name="pen-line" size={BAR_ICON_SIZE} />
      <Text as="span" variant="content-compact"><Trans context="engine efficacy">Declared</Trans></Text>
    </span>
    <span className="flex items-center gap-1.5">
      <Icon name="flask-conical" size={BAR_ICON_SIZE} />
      <Text as="span" variant="content-compact"><Trans>Test result</Trans></Text>
    </span>
  </div>
);

const explainOnClick = (techniqueId: string, { onExplain }: CellContext): HighlightedTechnique['renderLink'] => ({ className, children }) => (
  <button type="button" className={cn(className, 'text-left')} onClick={() => onExplain(techniqueId)}>
    {children}
  </button>
);

// The cell hue is already the function's, which tells the reader whether they are looking at
// prevention or detection. What the tests did to the declaration rides the figure, the bars and
// the tooltip, never a recolouring.
const pricedHighlight = (
  base: HighlightedTechnique,
  origin: Origin,
  reading: ControlTechniqueTestReading & CoveredTechniqueTestReading & { tested: TechniqueTestOutcome },
  context: CellContext,
): HighlightedTechnique => {
  const verdict = verdictOfTechnique(reading) === 'lowered' ? 'lowered' : 'confirmed';
  const efficacy = formatEnginePercent(reading.efficacy);
  const bars = [declaredBar(reading), resultBar(reading, reading.tested.rate)];
  const originLine = origin.map((entry) => `${entry.label}: ${entry.value}`).join(' · ');
  const result = testResultLine(context.capabilityFunction, reading.tested);
  return {
    ...base,
    categoryLabel: coveredVerdictLabel(verdict),
    tooltipExtra: [
      ...origin,
      { label: t`Engine efficacy`, value: efficacy },
      { label: t({ message: 'Declared', context: 'engine efficacy' }), value: formatEnginePercent(reading.declared) },
      { label: t({ message: 'Tests', context: 'test result' }), value: result },
    ],
    tooltipContent: (
      <TestedCellTooltip
        verdict={verdict === 'lowered'
          ? t({ message: 'Lowered by the tests', context: 'technique filter' })
          : t({ message: 'Confirmed by the tests', context: 'technique filter' })}
        verdictColor={verdict === 'lowered' ? feedbackFigureColor('warning') : feedbackFigureColor('success')}
        efficacy={efficacy}
        efficacyColor={efficacyFigureColor(reading)}
        bars={bars}
        result={result}
        origin={originLine === '' ? undefined : originLine}
      />
    ),
    tooltipHint: t`Click for the procedures, the assets and the calculation`,
    marker: efficacy,
    markerColor: efficacyFigureColor(reading),
    bars,
    keepsHue: true,
    renderLink: explainOnClick(reading.mitreTechniqueId, context),
  };
};

/**
 * A tested technique the engine does not read for the control takes no function hue: a cell with
 * its result alone, dashed, or in the warning tone where nothing links it to the control.
 * `linkedLabel` names why a linked control is not read, "Not covered" by default.
 */
export const uncoveredHighlight = (reading: TestedUncoveredReading, context: CellContext, linkedLabel?: string): HighlightedTechnique => {
  const isUnlinked = !context.isLinked(reading.mitreTechniqueId);
  const unlinkedLabel = t`Tested, not declared`;
  const result = testResultLine(context.capabilityFunction, reading.tested);
  return {
    id: reading.mitreTechniqueId,
    color: FUNCTION_COLOR[context.capabilityFunction],
    categoryLabel: isUnlinked ? unlinkedLabel : linkedLabel ?? t`Not covered · tested`,
    tooltipExtra: [{ label: t({ message: 'Tests', context: 'test result' }), value: result }],
    tooltipContent: (
      <TestedCellTooltip
        verdict={isUnlinked ? unlinkedLabel : linkedLabel ?? t`Not covered by this control`}
        verdictColor={isUnlinked ? feedbackFigureColor('warning') : DECLARED_BAR_COLOR}
        bars={[resultBar(reading, reading.tested.rate)]}
        result={result}
      />
    ),
    tooltipHint: isUnlinked ? t`Click to see the tests and link the technique` : t`Click for what was tested`,
    // The cell drops an accent it is outlined with, so the warning takes the dashes' place.
    ...(isUnlinked ? { accent: feedbackFillColor('warning') } : { outlined: true }),
    bars: [resultBar(reading, reading.tested.rate)],
    renderLink: explainOnClick(reading.mitreTechniqueId, context),
  };
};

/** A covered technique's cell, read through its reading when it has one; `reading` is omitted where results are not shown. */
export const coveredHighlight = (
  techniqueId: string,
  origin: Origin,
  reading: ControlTechniqueTestReading | undefined,
  context: CellContext,
): HighlightedTechnique => {
  const base: HighlightedTechnique = {
    id: techniqueId,
    color: FUNCTION_COLOR[context.capabilityFunction],
    categoryLabel: t`Covered`,
    tooltipExtra: origin.length === 0 ? undefined : origin,
  };
  if (reading === undefined) {
    return base;
  }
  if (!reading.covered) {
    return reading.tested === null
      ? { ...base, categoryLabel: t({ message: 'Not covered', context: 'engine efficacy' }), outlined: true }
      : uncoveredHighlight({ ...reading, tested: reading.tested }, context);
  }
  // A covered technique nothing has tested keeps the plain cell, which keeps hundreds of them quiet.
  return reading.tested === null ? base : pricedHighlight(base, origin, { ...reading, tested: reading.tested }, context);
};
