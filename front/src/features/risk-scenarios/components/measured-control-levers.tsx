import { Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import type { StrengthRung } from '@app/module/client';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { WhatIfEntry } from '../scenario-control-rows-utils';
import type { NamedRungs } from '../../controls/capability/utils/named-rungs-utils';
import { InfoTooltip } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatDollar } from '../../../utils';
import { formatNumber } from '../../../utils/format-number';
import { coverageLabel } from '../../controls/capability/ui/coverage-label';
import { strengthLabel } from '../../controls/capability/ui/strength-label';
import { namedRungsOf } from '../../controls/capability/utils/named-rungs-utils';
import { OlderThanAleChip } from '../../treatment-plans/ui/plan-chips';
import { isMaximalStep } from '../scenario-control-rows-utils';
import { riskLeft } from '../measured-controls-utils';
import { AleReductionFigure } from './ale-reduction-figure';

export type MeasuredLevers = inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioMeasuredLevers'][number];
type FailingFixLever = MeasuredLevers['lever'];

interface LeverRow {
  id: string,
  label: string,
  /** What the label's count leaves out, under it. */
  caption?: string,
  gain: { mean: number, p10: number | null, p90: number | null } | null,
  reason: ReactElement | null,
}

const TOP_STRENGTH_RUNG: StrengthRung = 'L3';

const NOT_COMPUTED = <Trans>No simulation has priced the control levers of this scenario yet. Run a CRQ simulation.</Trans>;
const NO_ALE = <Trans>The control levers were computed while this scenario had no annual loss exposure. Give the scenario a threat event frequency and a loss magnitude, then recompute them.</Trans>;
const WORTH_NOTHING = <Trans>This move does not lower the simulated annual loss of this scenario.</Trans>;

const fixLeverRow = (id: string, label: string, lever: FailingFixLever): LeverRow => {
  switch (lever.state) {
    case 'amount': return { id, label, gain: lever, reason: null };
    case 'zero': return { id, label, gain: null, reason: WORTH_NOTHING };
    case 'none-failing': return { id, label, gain: null, reason: <Trans>The latest simulation of this scenario counted no failing asset for this control. Recompute the scenario's control levers to price this fix.</Trans> };
    case 'no-ale': return { id, label, gain: null, reason: NO_ALE };
    case 'not-computed': return { id, label, gain: null, reason: NOT_COMPUTED };
  }
};

const fixedCount = (lever: FailingFixLever, fallback: number): number =>
  (lever.state === 'amount' || lever.state === 'zero' ? lever.failingAssets : fallback);

const fixFailingRow = (levers: MeasuredLevers, ownFailed: number, thirdPartyFailed: number): LeverRow => {
  const fixed = fixedCount(levers.lever, ownFailed);
  const row = fixLeverRow('fix-failing', plural(fixed, {
    one: 'Fix the failing asset',
    other: 'Fix every failing asset (#)',
  }), levers.lever);
  if (thirdPartyFailed === 0) {
    return row;
  }
  const own = formatNumber(fixed);
  const endpoints = plural(thirdPartyFailed, {
    one: '# third-party endpoint under Ask the third party',
    other: '# third-party endpoints under Ask the third party',
  });
  return { ...row, caption: t`${own} of your own, ${endpoints}` };
};

const askThirdPartyRow = ({ thirdPartyId, thirdPartyName, lever }: MeasuredLevers['thirdPartyLevers'][number]): LeverRow =>
  fixLeverRow(`ask-third-party-${thirdPartyId}`, plural(fixedCount(lever, 0), {
    one: `Ask ${thirdPartyName} to fix its failing endpoint`,
    other: `Ask ${thirdPartyName} to fix its failing endpoints (#)`,
  }), lever);

const topRungRow = (levers: MeasuredLevers, strengthRung: StrengthRung): LeverRow => {
  const { topRung } = levers;
  const named = namedRungsOf({ parentId: levers.parentId, rungs: levers.rungLabels });
  const titleOf = (rung: StrengthRung): string => strengthLabel(rung, named);
  const current = topRung.state === 'amount' || topRung.state === 'zero' ? topRung.currentStrength : strengthRung;
  const from = titleOf(current);
  const to = titleOf(TOP_STRENGTH_RUNG);
  const label = t`${from} to ${to}`;
  switch (topRung.state) {
    case 'amount': return { id: 'top-rung', label, gain: topRung, reason: null };
    case 'zero': return { id: 'top-rung', label, gain: null, reason: WORTH_NOTHING };
    case 'not-offered': return { id: 'top-rung', label, gain: null, reason: <Trans>The latest simulation priced no move to the top rung: the control was absent or already there.</Trans> };
    case 'no-ale': return { id: 'top-rung', label, gain: null, reason: NO_ALE };
    case 'not-computed': return { id: 'top-rung', label, gain: null, reason: NOT_COMPUTED };
  }
};

const stepLabel = (step: WhatIfEntry, named: NamedRungs | null): string => {
  const strengthOf = (rung: StrengthRung): string => strengthLabel(rung, named);
  switch (step.dimension) {
    case 'strength': {
      const from = strengthOf(step.currentStrength);
      const to = strengthOf(step.upgradedStrength);
      return t`${from} to ${to}`;
    }
    case 'coverage': {
      const from = coverageLabel(step.currentCoverage);
      const to = coverageLabel(step.upgradedCoverage);
      return t`Coverage ${from} to ${to}`;
    }
    case 'deploy': {
      const strength = strengthOf(step.upgradedStrength);
      const coverage = coverageLabel(step.upgradedCoverage);
      return t`Deploy at ${strength}, coverage ${coverage}`;
    }
  }
};

/**
 * The one-notch moves every control gets, as the Top Controls card reads them. A strength step to
 * the top rung is the top rung row already, and a maximal step moves nothing.
 */
const stepRows = (steps: ReadonlyArray<WhatIfEntry>, named: NamedRungs | null): Array<LeverRow> => steps
  .filter((step) => !isMaximalStep(step) && !(step.dimension === 'strength' && step.upgradedStrength === TOP_STRENGTH_RUNG))
  .map((step) => {
    const id = `step-${step.dimension}`;
    const label = stepLabel(step, named);
    if (step.aleReductionMean === null) {
      return { id, label, gain: null, reason: NO_ALE };
    }
    return step.aleReductionMean > 0
      ? { id, label, gain: { mean: step.aleReductionMean, p10: step.aleReductionP10, p90: step.aleReductionP90 }, reason: null }
      : { id, label, gain: null, reason: WORTH_NOTHING };
  });

interface MeasuredControlLeversProps {
  levers: MeasuredLevers,
  /** The tenant's own failing assets the control counts today, its third parties' endpoints left out, named while no run priced the fix. */
  ownFailed: number,
  /** The failing assets that are a third party's endpoint, priced under asking that third party. */
  thirdPartyFailed: number,
  strengthRung: StrengthRung,
  /** The run's one-notch moves of this control, the ones the Top Controls card ranks with these levers. */
  steps: ReadonlyArray<WhatIfEntry>,
}

/**
 * Every lever of a measured control, each with the annual loss it removes and the one it leaves:
 * fixing the tenant's own failing assets, asking each third party to fix its failing endpoints, the
 * one-notch moves every control gets, and the top strength rung.
 */
export const MeasuredControlLevers: FunctionComponent<MeasuredControlLeversProps> = ({ levers, ownFailed, thirdPartyFailed, strengthRung, steps }) => {
  const rows = [
    ...(ownFailed > 0 || levers.lever.state === 'amount' || levers.lever.state === 'zero' ? [fixFailingRow(levers, ownFailed, thirdPartyFailed)] : []),
    ...levers.thirdPartyLevers.map(askThirdPartyRow),
    ...stepRows(steps, namedRungsOf({ parentId: levers.parentId, rungs: levers.rungLabels })),
    topRungRow(levers, strengthRung),
  ];
  const { aleMean } = levers;
  const columns: Array<ColumnDefWithOptionsHeader<LeverRow, unknown>> = [
    {
      id: 'lever',
      header: t({ message: 'Move', context: 'a lever of a measured control' }),
      size: 280,
      cell: ({ row }): ReactElement => (
        <div className="flex flex-col items-start gap-0.5">
          <span className="font-medium">{row.original.label}</span>
          {row.original.caption !== undefined && (
            <Text variant="content-caption" className="text-default-secondary">{row.original.caption}</Text>
          )}
        </div>
      ),
    },
    {
      id: 'reduction',
      header: t`ALE Reduction`,
      size: 220,
      cell: ({ row }): ReactElement => {
        const { gain, reason } = row.original;
        if (gain !== null) {
          return <AleReductionFigure mean={gain.mean} p10={gain.p10} p90={gain.p90} baselineAle={aleMean} />;
        }
        return (
          <div className="flex items-center gap-1">
            <EmptyValue />
            {reason !== null && <InfoTooltip label={t`Why this move has no figure`}>{reason}</InfoTooltip>}
          </div>
        );
      },
    },
    {
      id: 'riskLeft',
      header: t`Risk left`,
      size: 180,
      cell: ({ row }): ReactElement => {
        const { gain } = row.original;
        const left = gain === null ? null : riskLeft(aleMean, gain.mean);
        return left === null ? <EmptyValue /> : <span>{formatDollar(left)}</span>;
      },
    },
  ];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Text as="h3" variant="title-xs"><Trans>Levers of this control</Trans></Text>
        {levers.olderThanHeadline && <OlderThanAleChip />}
      </div>
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>Each move is priced alone on the run's own worlds. The risk left is the scenario's annual loss exposure once the move is made. A third party's endpoints are theirs to fix: asking the third party is a lever of its own, out of fixing your failing assets.</Trans>
      </Text>
      <DataPageLayout data={rows} columns={columns} isLoading={false} storageKey="riskScenarioMeasuredControlLevers" enableSorting={false} hideToolbar />
    </div>
  );
};
