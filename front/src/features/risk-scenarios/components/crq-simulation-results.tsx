import { Button, Paper, Text } from '@filigran/design-system';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useOpenScopeDrawer } from '../../organizations';
import { useTRPC } from '../../../lib';
import { isRansomwareEngineRun } from '../ransomware-engine-utils';
import { CrqEntryTechniqueCard } from './crq-entry-technique-card';
import { CrqActorsCard, CrqFrequencyCard, CrqLossCard, CrqOutcomeCard, CrqProvenanceCard, CrqReachCard } from './crq-run-cards';
import { CrqTechniqueBreakdown } from './crq-technique-breakdown';

interface CrqSimulationResultsProps {
  riskScenarioId: string,
  organizationId: string,
}

export const CrqSimulationResults: FunctionComponent<CrqSimulationResultsProps> = ({ riskScenarioId, organizationId }) => {
  const trpc = useTRPC();
  const openScopeDrawer = useOpenScopeDrawer();
  const { data: latestRun } = useQuery(trpc.crqIndicators.getLatestRun.queryOptions({ riskScenarioId }));
  const { data: scope } = useQuery(trpc.organizations.getOrganization.queryOptions({ id: organizationId }));
  const { data: detail } = useQuery(trpc.crqIndicators.getRunWithScores.queryOptions(
    { runId: latestRun?.id ?? '' },
    { enabled: latestRun != null },
  ));

  const { data: skipReason } = useQuery(trpc.crqIndicators.getRunSkipReason.queryOptions({ riskScenarioId }));
  const declaredEstateNotice = skipReason === 'no-declared-estate' && (
    <Paper className="flex flex-col items-center gap-3 p-[32px_24px] text-center">
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>Not priced: no declared estate. The ransomware engine prices the estate the risk scope declares, and this scope declares none, so the last run attempt was skipped. Answer the declared estate questionnaire to price this scenario.</Trans>
      </Text>
      <Button priority="secondary" onClick={() => openScopeDrawer(organizationId, 'declare-estate')}>
        <Trans>Declare the estate</Trans>
      </Button>
    </Paper>
  );

  // A closed scope holding nothing retires whatever figure is on file: the estate it was priced
  // over is gone, and the next run waits on assets being mapped or the estate being declared.
  if (scope?.noMappedAsset === true) {
    return (
      <Paper className="flex flex-col items-center gap-3 p-[32px_24px] text-center">
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>Not priced: no mapped asset. This risk scope is measured over the assets mapped into it, maps none and declares no estate. Map assets into it, or declare its estate.</Trans>
        </Text>
        <div className="flex gap-2">
          <Button priority="secondary" onClick={() => openScopeDrawer(organizationId, 'manage-assets')}>
            <Trans>Manage assets</Trans>
          </Button>
          <Button priority="secondary" onClick={() => openScopeDrawer(organizationId, 'declare-estate')}>
            <Trans>Declare the estate</Trans>
          </Button>
        </div>
      </Paper>
    );
  }

  if (latestRun == null) {
    if (declaredEstateNotice) {
      return declaredEstateNotice;
    }
    return (
      <Paper className="text-center p-[32px_24px]">
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No simulation has been run yet. Click "Run Simulation" to compute CRQ indicators.</Trans>
        </Text>
      </Paper>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {declaredEstateNotice}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <CrqOutcomeCard run={latestRun} />
        <CrqFrequencyCard run={latestRun} />
        <CrqLossCard run={latestRun} />
        <CrqProvenanceCard run={latestRun} />
      </div>
      {isRansomwareEngineRun(latestRun) && <CrqEntryTechniqueCard runId={latestRun.id} />}
      {detail != null && !isRansomwareEngineRun(latestRun) && (
        <>
          <CrqActorsCard detail={detail} />
          <CrqReachCard detail={detail} />
          <CrqTechniqueBreakdown riskScenarioId={riskScenarioId} techniques={detail.techniqueWhatIfResults} />
        </>
      )}
    </div>
  );
};
