import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { PeriodWindowId } from '../../../../components/shared';
import type { ScenarioFramingScenario } from '../use-scenario-framing';
import { DEFAULT_PERIOD_WINDOW, periodWindowDays } from '../../../../components/shared';
import { useTRPC } from '../../../../lib';
import { useRelevantThreatCounts } from '../../use-relevant-threat-counts';
import { useScenarioControlRows } from '../../use-scenario-control-rows';
import { ScenarioConfigurationAccordion } from '../scenario-configuration-accordion';
import { useMissingDataItems } from '../use-missing-data-items';
import { AleDecompositionCard } from './ale-decomposition-card';
import { breakDownLossDrivers } from './ale-decomposition-utils';
import { HarvestLossOddsCard } from './harvest-loss-odds-card';
import { HarvestLossYear } from './harvest-loss-year';
import { OutsideHarvestReachNotice } from './outside-harvest-reach-notice';
import { ScenarioCard } from './scenario-card';
import { ScenarioLossExceedanceCard } from './scenario-loss-exceedance-card';

interface RiskScenarioOverviewProps {
  riskScenario: ScenarioFramingScenario & {
    id: string,
    organizationId: string,
    description: string | null,
    primaryAssets: Array<{ id: string, name: string }>,
    attackOutcome: { id: string, name: string } | null,
    owner: { id: string, name: string | null } | null,
  },
}

export const RiskScenarioOverview: FunctionComponent<RiskScenarioOverviewProps> = ({ riskScenario }) => {
  const trpc = useTRPC();
  const { isWhatIfStale } = useScenarioControlRows({
    riskScenarioId: riskScenario.id,
    organizationId: riskScenario.organizationId,
    attackOutcomeId: riskScenario.attackOutcome?.id ?? '',
  });

  const { data: scope } = useQuery(trpc.organizations.getOrganization.queryOptions({ id: riskScenario.organizationId }));
  // Read from the scope as it stands, never from the run: a scope that maps nothing holds figures
  // priced over assets it no longer contains, and no new run can replace them while it is empty.
  const noMappedAsset = scope?.noMappedAsset ?? false;

  const missingDataItems = useMissingDataItems({
    riskScenarioId: riskScenario.id,
    whatIfStale: isWhatIfStale,
    noMappedAssetScopeId: noMappedAsset ? riskScenario.organizationId : undefined,
  });

  const threats = useRelevantThreatCounts(riskScenario.id);
  const { data: lossEstimates, isError: lossEstimatesFailed } = useQuery(trpc.scenarioLossEstimates.getScenarioLossEstimates.queryOptions(
    { riskScenarioId: riskScenario.id },
  ));
  const lossDrivers = lossEstimates === undefined
    ? (lossEstimatesFailed ? null : undefined)
    : breakDownLossDrivers(lossEstimates);

  const [windowId, setWindowId] = useState<PeriodWindowId>(DEFAULT_PERIOD_WINDOW);
  const { data: timeline, isPlaceholderData } = useQuery(trpc.crqIndicators.getRunTimeline.queryOptions(
    { riskScenarioId: riskScenario.id, windowDays: periodWindowDays(windowId) },
    { placeholderData: keepPreviousData },
  ));

  return (
    <div className="flex flex-col gap-4">
      <ScenarioConfigurationAccordion items={missingDataItems} />
      <div className="@container">
        <div className="flex flex-col gap-4 @4xl:flex-row @4xl:items-start">
          <aside className="@4xl:w-[22.5rem] @4xl:shrink-0">
            <ScenarioCard scenario={riskScenario} riskScopeName={scope?.name} />
          </aside>
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <AleDecompositionCard
              timeline={timeline}
              compositions={{ threats, lossDrivers }}
              unavailable={noMappedAsset || timeline?.latest.length === 0}
              pending={isPlaceholderData}
              windowId={windowId}
              onWindowChange={setWindowId}
              notice={noMappedAsset ? undefined : (
                <>
                  <HarvestLossYear riskScenarioId={riskScenario.id} />
                  <OutsideHarvestReachNotice riskScenarioId={riskScenario.id} />
                </>
              )}
            />
            {!noMappedAsset && <HarvestLossOddsCard riskScenarioId={riskScenario.id} />}
            {!noMappedAsset && <ScenarioLossExceedanceCard riskScenarioId={riskScenario.id} />}
          </div>
        </div>
      </div>
    </div>
  );
};
