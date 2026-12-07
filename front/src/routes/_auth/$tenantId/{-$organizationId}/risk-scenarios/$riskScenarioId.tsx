import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound, Outlet, redirect, useMatch } from '@tanstack/react-router';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RiskScenarioEditFocus } from '../../../../../features/risk-scenarios';
import { riskScopeHref } from '../../../../../features/organizations/scope-path-utils';
import { canRunScenario } from '../../../../../features/risk-scenarios/risk-scenario-utils';
import { RiskScenarioSimulateAction } from '../../../../../features/risk-scenarios/components/risk-scenario-simulate-action';
import { useCrqSimulationOrchestrator } from '../../../../../features/risk-scenarios/use-crq-simulation-orchestrator';
import { EntityUnavailable } from '../../../../../components/layout';
import { RouteTabs } from '../../../../../components/shared';
import {
  inputsChangedSinceRun,
  RiskScenarioActions,
  RiskScenarioEditContext,
  RiskScenarioHero,
  RunCrqButton,
  useMissingDataItems,
  useScenarioControlRows,
} from '../../../../../features/risk-scenarios';
import { readByAddress, trpcClient, useTRPC } from '../../../../../lib';

const RiskScenarioNotFound = () => (
  <EntityUnavailable
    title={t`Risk scenario unavailable`}
    description={t`This risk scenario has been deleted or is no longer accessible.`}
    listLabel={t`See all risk scenarios`}
    listLink={linkOptions({ from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', to: '..' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId')({
  loader: async ({ params, location }) => {
    const riskScenario = await readByAddress(trpcClient.riskScenarios.getRiskScenario.query({ id: params.riskScenarioId }));
    if (!riskScenario) {
      throw notFound();
    }
    // A scenario belongs to one risk scope, so the detail opens inside it whatever scope, or none, the
    // address named.
    if (params.organizationId !== riskScenario.organizationId) {
      throw redirect({ href: riskScopeHref(location, params.tenantId, params.organizationId, riskScenario.organizationId) });
    }
    return { riskScenario, crumb: riskScenario.name };
  },
  notFoundComponent: RiskScenarioNotFound,
  component: function RiskScenarioLayout() {
    const trpc = useTRPC();
    const { riskScenario: initialData } = Route.useLoaderData();
    const { data: scenario } = useQuery(trpc.riskScenarios.getRiskScenario.queryOptions(
      { id: initialData.id },
      { initialData },
    ));
    if (!scenario) {
      throw notFound();
    }

    const [edit, setEdit] = useState<RiskScenarioEditFocus | null>(null);
    // The comparison of two runs is a page of its own under the scenario, not one of its tabs.
    const isRunChangesPage = useMatch({ from: '/_auth/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/changes', shouldThrow: false }) !== undefined;

    const { data: scope } = useQuery(trpc.organizations.getOrganization.queryOptions({ id: scenario.organizationId }));
    const noMappedAsset = scope?.noMappedAsset ?? false;
    const { isWhatIfStale, isMixturePending, isLoading: isLoadingControlRows } = useScenarioControlRows({
      riskScenarioId: scenario.id,
      organizationId: scenario.organizationId,
      attackOutcomeId: scenario.attackOutcome?.id ?? '',
    });
    const canRun = canRunScenario({ hasScope: scope != null, noMappedAsset, isLoadingMixture: isLoadingControlRows, isMixturePending });
    const { isRunning, isDisabled, onRun } = useCrqSimulationOrchestrator(scenario.id, { autoEnqueue: canRun });

    const staleItems = useMissingDataItems({ riskScenarioId: scenario.id, whatIfStale: isWhatIfStale, noMappedAssetScopeId: noMappedAsset ? scenario.organizationId : undefined });

    // Keyed on the tab an item belongs to, not on whether it carries a link: an input edited after
    // the last run has no link to offer and still leaves that tab's figures out of date.
    const warningOnThreatTab = staleItems.some((i) => i.labelKey === 'tef');
    const warningOnFinancialImpactTab = staleItems.some((i) => i.labelKey === 'loss-drivers');

    const tabs = [
      {
        key: 'overview',
        linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', to: 'overview' }),
        label: t`Overview`,
      },
      {
        key: 'targets',
        linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', to: 'targets' }),
        label: t`Targets`,
      },
      {
        key: 'findings',
        linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', to: 'findings' }),
        label: t`Findings`,
      },
      {
        key: 'ttp',
        linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', to: 'ttp' }),
        label: t`TTP`,
      },
      {
        key: 'threat',
        linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', to: 'threat' }),
        label: t`Threat`,
        warning: warningOnThreatTab,
      },
      {
        key: 'financial-impact',
        linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', to: 'financial-impact' }),
        label: t`Financial Impact`,
        warning: warningOnFinancialImpactTab,
      },
      {
        key: 'controls',
        linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', to: 'controls' }),
        label: t`Controls`,
      },
      {
        key: 'crq',
        linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', to: 'crq' }),
        label: t`CRQ`,
      },
    ];

    if (isRunChangesPage) {
      return <Outlet />;
    }

    return (
      <div className="flex flex-col gap-6">
        <RiskScenarioHero
          riskScenario={scenario}
          isRunning={isRunning}
          inputsChanged={inputsChangedSinceRun(staleItems)}
          actions={(
            <>
              <RiskScenarioSimulateAction riskScenarioId={scenario.id} />
              <RiskScenarioActions riskScenario={scenario} edit={edit} onEditChange={setEdit} />
              <RunCrqButton
                isRunning={isRunning}
                isDisabled={isDisabled || !canRun}
                onRun={onRun}
              />
            </>
          )}
        />
        <RouteTabs tabs={tabs} />
        <RiskScenarioEditContext value={setEdit}>
          <Outlet />
        </RiskScenarioEditContext>
      </div>
    );
  },
});
