import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { RiskScenarioTargets } from '../../../../../../features/risk-scenarios';
import {
  RISK_SCENARIO_TARGETS_LIST_SEARCH_DEFAULTS,
  riskScenarioTargetsListSearchSchema,
} from '../../../../../../features/risk-scenarios/risk-scenario-targets-list-search';
import { Route as RiskScenarioRoute } from '../$riskScenarioId';

const RiskScenarioTargetsPage = () => {
  const { riskScenario } = RiskScenarioRoute.useLoaderData();
  return <RiskScenarioTargets riskScenarioId={riskScenario.id} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/targets')({
  validateSearch: riskScenarioTargetsListSearchSchema,
  search: { middlewares: [stripSearchParams(RISK_SCENARIO_TARGETS_LIST_SEARCH_DEFAULTS)] },
  loader: () => ({ crumb: t`Targets` }),
  component: RiskScenarioTargetsPage,
});
