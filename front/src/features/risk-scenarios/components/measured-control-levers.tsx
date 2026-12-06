import { Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { InfoTooltip } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatDollar } from '../../../utils';
import { formatNumber } from '../../../utils/format-number';
import { OlderThanAleChip } from '../../treatment-plans/ui/plan-chips';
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

interface MeasuredControlLeversProps {
  levers: MeasuredLevers,
  /** The tenant's own failing assets the control counts today, its third parties' endpoints left out, named while no run priced the fix. */
  ownFailed: number,
  /** The failing assets that are a third party's endpoint, priced under asking that third party. */
  thirdPartyFailed: number,
}

/**
 * The advice a measured control's failing assets give, each with the annual loss it removes and the
 * one it leaves: fixing the tenant's own failing assets, and asking each third party to fix its
 * failing endpoints. They are not posture moves, so a treatment plan never holds them.
 */
export const MeasuredControlLevers: FunctionComponent<MeasuredControlLeversProps> = ({ levers, ownFailed, thirdPartyFailed }) => {
  const rows = [
    ...(ownFailed > 0 || levers.lever.state === 'amount' || levers.lever.state === 'zero' ? [fixFailingRow(levers, ownFailed, thirdPartyFailed)] : []),
    ...levers.thirdPartyLevers.map(askThirdPartyRow),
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
        <Text as="h3" variant="title-xs"><Trans>Advice</Trans></Text>
        {levers.olderThanHeadline && <OlderThanAleChip />}
      </div>
      {rows.length === 0
        ? (
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>No asset carrying the data fails its test, so there is nothing to fix.</Trans>
          </Text>
        )
        : (
          <>
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>Each move is priced alone on the run's own worlds. The risk left is the scenario's annual loss exposure once the move is made. These moves make the declared level true on the assets carrying the data, so a treatment plan does not hold them: it holds the level and the coverage you commit to. A third party's endpoints are theirs to fix: asking the third party is a move of its own, out of fixing your failing assets.</Trans>
            </Text>
            <DataPageLayout data={rows} columns={columns} isLoading={false} storageKey="riskScenarioMeasuredControlLevers" enableSorting={false} hideToolbar />
          </>
        )}
    </div>
  );
};
