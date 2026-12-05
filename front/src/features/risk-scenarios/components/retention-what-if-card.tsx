import { Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import { CardField, MetricInfo, NullableNumberInput, SectionCard } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { formatDollar } from '../../../utils';
import { formatNumber } from '../../../utils/format-number';
import { retentionReading } from '../measured-controls-utils';
import { AleReductionFigure } from './ale-reduction-figure';

type RetentionWhatIf = NonNullable<inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioRetentionWhatIf']>;

const ReadingFigure: FunctionComponent<{ whatIf: RetentionWhatIf, enteredYears: number | null }> = ({ whatIf, enteredYears }): ReactElement => {
  const reading = retentionReading(whatIf, enteredYears);
  switch (reading.state) {
    case 'not-computed':
      return <Text variant="content-compact" className="text-default-secondary"><Trans>Run a CRQ simulation with a threat event frequency and a loss magnitude to price a shorter retention.</Trans></Text>;
    case 'empty':
      return <Text variant="content-compact" className="text-default-secondary"><Trans>Enter a shorter lifetime to see the risk it would leave.</Trans></Text>;
    case 'invalid':
      return <Text variant="content-compact" className="text-feedback-error-primary"><Trans>Enter a whole number of years, one or more.</Trans></Text>;
    case 'not-shorter':
      return <Text variant="content-compact" className="text-feedback-error-primary"><Trans>Enter a lifetime shorter than the one the data has today.</Trans></Text>;
    case 'amount':
      return (
        <div className="grid grid-cols-2 gap-4">
          <CardField title={t`Risk left`}>
            <Text as="span" variant="content-compact-bold">{formatDollar(reading.riskLeft)}</Text>
          </CardField>
          <CardField title={t`ALE Reduction`}>
            <AleReductionFigure mean={reading.mean} p10={reading.p10} p90={reading.p90} baselineAle={whatIf.aleMean} />
          </CardField>
        </div>
      );
  }
};

/**
 * What keeping a harvest now, decrypt later scenario's data sensitive for less time would leave of its
 * risk, the primary assets untouched. Nothing for a scenario of another outcome.
 */
export const RetentionWhatIfCard: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.crqIndicators.getScenarioRetentionWhatIf.queryOptions({ riskScenarioId }));
  const [enteredYears, setEnteredYears] = useState<number | null>(null);
  if (!data) {
    return null;
  }
  const current = data.lifetimeYears === null ? null : formatNumber(data.lifetimeYears);
  return (
    <SectionCard
      title={(
        <span className="flex items-center gap-1.5">
          {t`Shorter retention`}
          <MetricInfo
            title={t`Shorter retention`}
            what={t`The annual loss exposure this scenario would have if its data stayed sensitive for fewer years after a harvest.`}
            how={t`Each lifetime is priced on the latest run's own worlds: a world whose quantum computer arrives after the shorter lifetime ends no longer prices a loss.`}
            caveat={t`A what-if only: the lifetime of the primary assets does not change.`}
          />
        </span>
      )}
      contentClassName="flex flex-col gap-4"
    >
      <Text variant="content-compact" className="text-default-secondary">
        {current === null
          ? <Trans>The data of this scenario stays sensitive forever, since one of its primary assets sets no lifetime.</Trans>
          : <Trans>The data of this scenario stays sensitive for {current} years, the longest lifetime of its primary assets.</Trans>}
      </Text>
      <label className="flex max-w-xs flex-col gap-1">
        <Text as="span" variant="content-compact"><Trans>Shorter lifetime (years)</Trans></Text>
        <NullableNumberInput value={enteredYears} onChange={setEnteredYears} min={1} step={1} />
      </label>
      <ReadingFigure whatIf={data} enteredYears={enteredYears} />
    </SectionCard>
  );
};
