import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { CardField, MetricInfo, SectionCard } from '../../../../components/shared';
import { useTRPC } from '../../../../lib';
import { formatNumber } from '../../../../utils/format-number';
import { coveragePercent } from '../../measured-controls-utils';

/**
 * Why the loss of a harvest now, decrypt later scenario is all or nothing: the share of the simulated
 * worlds that decrypt the data while it is still sensitive. Nothing for a scenario of another outcome.
 */
export const HarvestLossOddsCard: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.crqIndicators.getScenarioRetentionWhatIf.queryOptions({ riskScenarioId }));
  if (!data) {
    return null;
  }
  const share = data.decryptedWhileSensitiveShare;
  const percent = share === null ? null : coveragePercent(share);
  const years = data.lifetimeYears === null ? null : formatNumber(data.lifetimeYears);
  return (
    <SectionCard
      title={(
        <span className="flex items-center gap-1.5">
          {t`Decrypted while still sensitive`}
          <MetricInfo
            title={t`Decrypted while still sensitive`}
            what={t`The probability, over the simulated worlds, that a quantum computer able to decrypt the harvested data arrives before the end of its sensitivity lifetime.`}
            how={t`Each world draws the year such a computer arrives from public expert surveys, never in some worlds. A world whose arrival comes before the harvest year plus the lifetime counts.`}
          />
        </span>
      )}
      contentClassName="flex flex-col gap-3"
    >
      <div className="grid grid-cols-2 gap-4">
        <CardField title={t`Probability`}>
          <Text as="span" variant="content-compact-bold" className="tabular-nums">
            {percent === null ? t`Not computed yet` : t`${percent}% of the worlds`}
          </Text>
        </CardField>
        <CardField title={t`Sensitivity lifetime`}>
          <Text as="span" variant="content-compact">
            {years === null ? <Trans>Forever</Trans> : <Trans>{years} years</Trans>}
          </Text>
        </CardField>
      </div>
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>The loss counts in the worlds where that computer arrives in time, discounted to today at 8 % a year over the years until it does, and not at all in the others: the annual loss exposure is the average over all of them. The post-quantum control lowers the likelihood that a harvest is decrypted, not this amount.</Trans>
      </Text>
      {percent === null && (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>Run a CRQ simulation to compute this probability.</Trans>
        </Text>
      )}
    </SectionCard>
  );
};
