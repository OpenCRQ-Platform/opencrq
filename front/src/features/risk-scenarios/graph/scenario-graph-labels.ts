import { t } from '@lingui/core/macro';
import type { GraphRiskScenario } from './scenario-graph-utils';
import { formatDollar } from '../../../utils/format-currency';
import { criteriaText } from '../../asset-dependencies/requirement-layer-labels';

export const reachedCriteriaText = (scenario: Pick<GraphRiskScenario, 'reachedCriteria'>): string =>
  (scenario.reachedCriteria.length === 0 ? t`No criterion` : criteriaText(scenario.reachedCriteria));

export const annualLossText = (scenario: Pick<GraphRiskScenario, 'annualLoss'>): string =>
  (scenario.annualLoss === null ? t`Not simulated yet` : formatDollar(scenario.annualLoss));

/** What a scenario's hover card says: the outcome, the criteria it reaches and the annual loss when simulated. */
export const scenarioCardFacts = (scenario: GraphRiskScenario): Array<{ label: string, value: string }> => [
  { label: t`Attack outcome`, value: scenario.attackOutcome.name },
  { label: t`Reaches`, value: reachedCriteriaText(scenario) },
  { label: t`Annual loss`, value: annualLossText(scenario) },
];
