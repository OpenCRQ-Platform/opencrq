import { Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import type { StrengthRung } from '@app/module/client';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { InfoTooltip } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatDollar } from '../../../utils';
import { strengthLabel } from '../../controls/capability/ui/strength-label';
import { OlderThanAleChip } from '../../treatment-plans/ui/plan-chips';
import { riskLeft, rungTitle } from '../measured-controls-utils';
import { AleReductionFigure } from './ale-reduction-figure';

export type MeasuredLevers = inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioMeasuredLevers'][number];

interface LeverRow {
  id: string,
  label: string,
  gain: { mean: number, p10: number | null, p90: number | null } | null,
  /** Why the gain is not an amount, when it is not. */
  reason: ReactElement | null,
}

const TOP_STRENGTH_RUNG: StrengthRung = 'L3';

const NOT_COMPUTED = <Trans>No simulation has priced the control levers of this scenario yet. Run a CRQ simulation.</Trans>;
const NO_ALE = <Trans>The control levers were computed while this scenario had no annual loss exposure. Give the scenario a threat event frequency and a loss magnitude, then recompute them.</Trans>;
const WORTH_NOTHING = <Trans>This move does not lower the simulated annual loss of this scenario.</Trans>;

const fixFailingRow = (levers: MeasuredLevers, failed: number): LeverRow => {
  const { lever } = levers;
  const label = plural(lever.state === 'amount' || lever.state === 'zero' ? lever.failingAssets : failed, {
    one: 'Fix the failing asset',
    other: 'Fix every failing asset (#)',
  });
  switch (lever.state) {
    case 'amount': return { id: 'fix-failing', label, gain: lever, reason: null };
    case 'zero': return { id: 'fix-failing', label, gain: null, reason: WORTH_NOTHING };
    case 'none-failing': return { id: 'fix-failing', label, gain: null, reason: <Trans>The latest simulation of this scenario counted no failing asset for this control. Recompute the scenario's control levers to price this fix.</Trans> };
    case 'no-ale': return { id: 'fix-failing', label, gain: null, reason: NO_ALE };
    case 'not-computed': return { id: 'fix-failing', label, gain: null, reason: NOT_COMPUTED };
  }
};

const topRungRow = (levers: MeasuredLevers, strengthRung: StrengthRung): LeverRow => {
  const { topRung } = levers;
  const titleOf = (rung: StrengthRung): string => {
    const label = levers.rungLabels.find((row) => row.rung === rung)?.label;
    return label === undefined ? strengthLabel(rung) : rungTitle(label);
  };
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

interface MeasuredControlLeversProps {
  levers: MeasuredLevers,
  /** The failing assets the control counts today, named while no run priced the fix. */
  failed: number,
  strengthRung: StrengthRung,
}

/** The two levers only a measured control has, each with the annual loss it removes and the one it leaves. */
export const MeasuredControlLevers: FunctionComponent<MeasuredControlLeversProps> = ({ levers, failed, strengthRung }) => {
  const rows = [
    ...(failed > 0 || levers.lever.state === 'amount' || levers.lever.state === 'zero' ? [fixFailingRow(levers, failed)] : []),
    topRungRow(levers, strengthRung),
  ];
  const { aleMean } = levers;
  const columns: Array<ColumnDefWithOptionsHeader<LeverRow, unknown>> = [
    {
      id: 'lever',
      header: t({ message: 'Move', context: 'a lever of a measured control' }),
      size: 280,
      cell: ({ row }): ReactElement => <span className="font-medium">{row.original.label}</span>,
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
        <Trans>Each move is priced alone on the run's own worlds. The risk left is the scenario's annual loss exposure once the move is made.</Trans>
      </Text>
      <DataPageLayout data={rows} columns={columns} isLoading={false} storageKey="riskScenarioMeasuredControlLevers" enableSorting={false} hideToolbar />
    </div>
  );
};
