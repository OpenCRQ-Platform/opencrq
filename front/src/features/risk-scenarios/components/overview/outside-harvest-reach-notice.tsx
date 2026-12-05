import { Alert } from '@filigran/design-system';
import { plural } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { useTRPC } from '../../../../lib';

/**
 * Why a harvest now, decrypt later scenario taken outside the perimeter prices nothing: none of the
 * assets carrying its data is internet-facing. Nothing for a scenario that reaches one, or of another outcome.
 */
export const OutsideHarvestReachNotice: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.crqIndicators.getScenarioOutsideHarvestReach.queryOptions({ riskScenarioId }));
  if (!data?.reachesNoCarrier) {
    return null;
  }
  const unknown = data.unknownExposureCarriers > 0
    ? plural(data.unknownExposureCarriers, {
      one: '# asset carrying the data has an unknown exposure, which counts as your CRQ settings say.',
      other: '# assets carrying the data have an unknown exposure, which counts as your CRQ settings say.',
    })
    : null;
  return (
    <Alert
      severity="warning"
      title={<Trans>No internet-facing asset carries this scenario's data</Trans>}
      description={(
        <span className="flex flex-col gap-1">
          <span><Trans>Outside the perimeter, a harvest records the traffic of internet-facing assets only, so every attack is blocked and the loss reads zero.</Trans></span>
          {unknown !== null && <span>{unknown}</span>}
          <Link from="/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId" to="controls" className="underline">
            <Trans>Set the exposure of the assets carrying the data</Trans>
          </Link>
        </span>
      )}
    />
  );
};
