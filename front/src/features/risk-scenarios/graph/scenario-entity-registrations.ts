import { plural, t } from '@lingui/core/macro';
import { ArrowUpRight, TriangleAlert } from 'lucide-react';
import type { GraphRiskScenario } from './scenario-graph-utils';
import { registerGraphEntityType } from '../../../components/shared/graph-entity-types';
import { registerGraphLinkType } from '../../../components/shared/graph-link-types';
import { registerGraphBadgeProvider } from '../../../components/shared/graph-badges';
import { registerGraphNodeAction } from '../../../components/shared/graph-node-actions';
import { criterionInitial } from '../../asset-dependencies/requirement-layer-labels';
import { reachedCriteriaText, scenarioCardFacts } from './scenario-graph-labels';
import { SCENARIO_GLYPH, SCENARIO_INK_PROPERTY } from './scenario-graph-paint';
import { RISK_SCENARIO_TYPE, SCENARIO_BREAK_LINK, SCENARIO_TARGET_LINK } from './scenario-entity-type';

export const registerScenarioGraphTypes = (): void => {
  registerGraphEntityType<GraphRiskScenario>({
    key: RISK_SCENARIO_TYPE,
    label: () => t`Risk scenario`,
    countLabel: (count) => plural(count, { one: '# risk scenario', other: '# risk scenarios' }),
    look: { shape: 'diamond', icon: TriangleAlert, glyph: SCENARIO_GLYPH, color: { property: SCENARIO_INK_PROPERTY, fallback: '#e51e10' } },
    text: (scenario) => ({ name: scenario.name }),
    facts: scenarioCardFacts,
    facets: [{
      id: 'simulated',
      label: () => t`Simulation`,
      valueOf: (scenario) => (scenario.annualLoss === null ? 'not_simulated' : 'simulated'),
      options: () => [{ value: 'simulated', label: t`Simulated` }, { value: 'not_simulated', label: t`Not simulated yet` }],
    }],
  });
  registerGraphBadgeProvider({
    id: 'reached-criteria',
    order: 10,
    appliesTo: [RISK_SCENARIO_TYPE],
    badgesFor: (node) => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- registered for risk scenarios alone, whose nodes carry one as their data.
      const scenario = node.data as GraphRiskScenario;
      if (scenario.reachedCriteria.length === 0) {
        return [];
      }
      const reached = reachedCriteriaText(scenario);
      return [{
        key: 'criteria',
        tone: 'accent',
        value: scenario.reachedCriteria.map(criterionInitial).join(' '),
        label: t`Reaches ${reached}`,
        legendLabel: t`Criteria reached`,
      }];
    },
  });
  registerGraphLinkType({ key: SCENARIO_TARGET_LINK, label: () => t`risk scenario targets`, text: () => t`targets`, reads: (asset, scenario) => t`${scenario} targets ${asset}` });
  registerGraphLinkType({ key: SCENARIO_BREAK_LINK, label: () => t`breaks`, text: () => t`breaks`, reads: (requirement, scenario) => t`${scenario} breaks ${requirement}` });
  registerGraphNodeAction({
    id: 'open-risk-scenario',
    order: 10,
    icon: ArrowUpRight,
    label: () => t`Open the risk scenario`,
    appliesTo: [RISK_SCENARIO_TYPE],
    isAvailable: (_node, context) => context.organizationId !== undefined,
    onSelect: (node, { tenantId, organizationId, openRoute }) => openRoute({
      to: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId',
      params: { tenantId, organizationId, riskScenarioId: node.id },
    }, false),
  });
};
