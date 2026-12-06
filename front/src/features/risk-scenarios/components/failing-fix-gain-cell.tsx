import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import { InfoTooltip } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatDollar } from '../../../utils';
import { OlderThanAleChip } from '../../treatment-plans/ui/plan-chips';
import { AleReductionFigure } from './ale-reduction-figure';

type ScenarioFix = inferRouterOutputs<TRPCRouter>['riskScenarios']['listFixesForRiskScenario']['items'][number];
type FailingFixLever = Extract<ScenarioFix, { kind: 'misconfiguration' }>['gain'];

const notPriced = (lever: FailingFixLever): ReactElement | null => {
  switch (lever.state) {
    case 'amount':
      return null;
    case 'zero':
      return <Trans>Fixing every failing asset of this control does not lower the simulated annual loss of this scenario.</Trans>;
    case 'none-failing':
      return <Trans>The latest simulation of this scenario counted no failing asset for this control. Recompute the scenario's control levers to price this fix.</Trans>;
    case 'no-ale':
      return <Trans>The control levers were computed while this scenario had no annual loss exposure. Give the scenario a threat event frequency and a loss magnitude, then recompute them.</Trans>;
    case 'not-computed':
      return <Trans>No simulation has priced the control levers of this scenario yet. Run a CRQ simulation.</Trans>;
  }
};

/** What fixing every failing asset of a control removes from the annual loss, or why it has no figure. */
export const FailingFixGainCell: FunctionComponent<{ lever: FailingFixLever, baselineAle: number | null, olderThanHeadline: boolean }> = ({
  lever, baselineAle, olderThanHeadline,
}) => {
  if (lever.state === 'amount') {
    return (
      <div className="flex flex-col items-start gap-1">
        <AleReductionFigure mean={lever.mean} p10={lever.p10} p90={lever.p90} baselineAle={baselineAle} />
        {olderThanHeadline && <OlderThanAleChip />}
      </div>
    );
  }
  const reason = notPriced(lever);
  return (
    <div className="flex items-center gap-1">
      {lever.state === 'zero' ? <span>{formatDollar(0)}</span> : <EmptyValue />}
      {reason !== null && <InfoTooltip label={t`Why this gain has no figure`}>{reason}</InfoTooltip>}
    </div>
  );
};
