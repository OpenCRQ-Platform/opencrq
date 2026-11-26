import { describe, expect, it } from 'vitest';
import type { GraphRiskScenario } from './scenario-graph-utils';
import { scenarioBreakLinkId, scenarioHitLinkId, scenariosToDraw } from './scenario-graph-utils';

const scenario = (id: string, primaryAssetIds: Array<string>, brokenRequirementIds: Array<string> = []): GraphRiskScenario => ({
  id,
  name: id,
  attackOutcome: { id: 'outcome', name: 'Service disruption' },
  reachedCriteria: ['availability'],
  primaryAssetIds,
  brokenRequirementIds,
  annualLoss: null,
});

const scenarios = [
  scenario('outage', ['portal', 'hosting'], ['uptime']),
  scenario('leak', ['crm'], ['privacy']),
  scenario('elsewhere', ['unseen'], ['uptime']),
];

describe('scenariosToDraw', () => {
  it('should keep the scenarios targeting a drawn asset and only the drawn ends of each', () => {
    const drawn = scenariosToDraw(scenarios, { assetIds: new Set(['portal', 'crm']), requirementIds: new Set(['uptime']) });

    expect(drawn.map((entry) => entry.scenario.id)).toEqual(['outage', 'leak']);
    expect(drawn[0].hitAssetIds).toEqual(['portal']);
    expect(drawn[0].brokenRequirementIds).toEqual(['uptime']);
    expect(drawn[1].brokenRequirementIds).toEqual([]);
  });

  it('should keep only the scenarios breaking a requirement when asked to', () => {
    const drawn = scenariosToDraw(scenarios, {
      assetIds: new Set(['portal', 'crm', 'unseen']),
      requirementIds: new Set(['uptime']),
      onlyBreaking: new Set(['uptime']),
    });

    expect(drawn.map((entry) => entry.scenario.id)).toEqual(['outage', 'elsewhere']);
  });

  it('should draw nothing for a scenario whose assets are all out of the drawing', () => {
    expect(scenariosToDraw(scenarios, { assetIds: new Set(['other']), requirementIds: new Set() })).toEqual([]);
  });
});

describe('link ids', () => {
  it('should tell a hit from a break of the same pair', () => {
    expect(scenarioHitLinkId('s', 'x')).not.toBe(scenarioBreakLinkId('s', 'x'));
  });
});
