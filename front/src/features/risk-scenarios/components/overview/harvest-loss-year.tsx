import { Text } from '@filigran/design-system';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useTRPC } from '../../../../lib';

/**
 * When the loss of an encrypted data exfiltration scenario is expected to materialize: the year its
 * decrypting computer arrives, over the worlds that price the loss. Nothing for another outcome, or
 * when no world prices it.
 */
export const HarvestLossYear: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.crqIndicators.getScenarioRetentionWhatIf.queryOptions({ riskScenarioId }));
  const lossYear = data?.lossYear ?? null;
  if (lossYear === null) {
    return null;
  }
  // Years print without a thousands separator.
  const median = String(lossYear.p50);
  const low = String(lossYear.p10);
  const high = String(lossYear.p90);
  return (
    <Text variant="content-compact" className="text-default-secondary">
      <Trans>Loss expected around {median} ({low} to {high})</Trans>
    </Text>
  );
};
