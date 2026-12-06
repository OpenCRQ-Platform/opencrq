import type { OpenaevScenarioInject } from '@app/back/src/features/openaev-sync/openaev-control-points';
import type { ControlPointsClient } from '@app/back/src/features/openaev-sync/openaev-control-points-phase';
import { OpenaevNotFoundError } from '@app/back/src/features/openaev-sync/openaev-api-client';

export interface FakeScenario {
  id: string,
  name: string,
  tags?: Array<string>,
  injectorTypes?: Array<string>,
}

/**
 * The scenario reads of an OpenAEV tenant: each simulation launched from the scenario
 * `scenarioBySimulation` names, ending at `endedAt`, and `scenarios` the ones OpenAEV still has, a
 * tag being served by its name as its id.
 */
export const fakeOpenaevScenarios = (
  scenarioBySimulation: Record<string, string | null> = {},
  scenarios: ReadonlyArray<FakeScenario> = [],
  endedAt: Date = new Date(),
): ControlPointsClient => {
  const scenarioOf = (scenarioId: string): FakeScenario => {
    const scenario = scenarios.find(({ id }) => id === scenarioId);
    if (scenario === undefined) {
      throw new OpenaevNotFoundError(`No scenario ${scenarioId}`);
    }
    return scenario;
  };
  return {
    getSimulation: (_tenantId, simulationId) => Promise.resolve({
      exercise_id: simulationId, exercise_scenario: scenarioBySimulation[simulationId] ?? null, exercise_end_date: endedAt.toISOString(),
    }),
    getScenario: (_tenantId, scenarioId) => Promise.resolve().then(() => {
      const scenario = scenarioOf(scenarioId);
      return { scenario_id: scenario.id, scenario_name: scenario.name, scenario_tags: scenario.tags ?? [], scenario_recurrence: null };
    }),
    listScenarioInjects: (_tenantId, scenarioId) => Promise.resolve().then(() => (scenarioOf(scenarioId).injectorTypes ?? [])
      .map((injectorType, index): OpenaevScenarioInject => ({ inject_id: `${scenarioId}-${index}`, inject_type: injectorType }))),
    listTags: () => Promise.resolve([...new Set(scenarios.flatMap((scenario) => scenario.tags ?? []))].map((tag) => ({ tag_id: tag, tag_name: tag }))),
  };
};
