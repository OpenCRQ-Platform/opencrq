import { z } from 'zod';
import type { ControlPointInput } from '@app/module';

/** `GET /exercises/{id}`, the parts a control point needs: the scenario it was launched from and when it ended. */
export const openaevSimulationDetailSchema = z.looseObject({
  exercise_id: z.string(),
  exercise_scenario: z.string().nullable().optional(),
  exercise_end_date: z.string().nullable().optional(),
  exercise_updated_at: z.string().nullable().optional(),
});
export type OpenaevSimulationDetail = z.infer<typeof openaevSimulationDetailSchema>;

/** `GET /scenarios/{id}` (`ScenarioOutput`), its tags being tag ids. */
export const openaevScenarioSchema = z.looseObject({
  scenario_id: z.string(),
  scenario_name: z.string().nullable().optional(),
  scenario_tags: z.array(z.string()).nullable().optional(),
  scenario_recurrence: z.string().nullable().optional(),
  scenario_recurrence_start: z.string().nullable().optional(),
  scenario_recurrence_end: z.string().nullable().optional(),
});
export type OpenaevScenario = z.infer<typeof openaevScenarioSchema>;

/** One inject of `GET /scenarios/{id}/injects/simple` (`InjectOutput`): its injector is its type, or its contract's. */
export const openaevScenarioInjectSchema = z.looseObject({
  inject_id: z.string(),
  inject_type: z.string().nullable().optional(),
  inject_injector_contract: z.looseObject({
    injector_contract_injector_type: z.string().nullable().optional(),
  }).nullable().optional(),
});
export type OpenaevScenarioInject = z.infer<typeof openaevScenarioInjectSchema>;

export const openaevTagSchema = z.looseObject({
  tag_id: z.string(),
  tag_name: z.string().nullable().optional(),
});
export type OpenaevTag = z.infer<typeof openaevTagSchema>;

const dateOf = (value: string | null | undefined): Date | null => {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export interface ScenarioRun {
  simulationId: string,
  endedAt: Date | null,
}

/**
 * The latest run of each OpenAEV scenario among finished simulations, by end date, its last update
 * standing in for a simulation OpenAEV gives no end; a simulation with no scenario is in none.
 */
export const latestRunPerScenario = (simulations: ReadonlyArray<OpenaevSimulationDetail>): Map<string, ScenarioRun> => {
  const latest = new Map<string, ScenarioRun>();
  for (const simulation of simulations) {
    const scenarioId = simulation.exercise_scenario;
    if (!scenarioId) {
      continue;
    }
    const run = { simulationId: simulation.exercise_id, endedAt: dateOf(simulation.exercise_end_date) ?? dateOf(simulation.exercise_updated_at) };
    const current = latest.get(scenarioId);
    if (current === undefined || (run.endedAt?.getTime() ?? -Infinity) > (current.endedAt?.getTime() ?? -Infinity)) {
      latest.set(scenarioId, run);
    }
  }
  return latest;
};

/** A scenario as a control point records it: its tags by name, an unknown tag left out, and each injector once. */
export const toControlPointInput = (
  scenario: OpenaevScenario,
  injects: ReadonlyArray<OpenaevScenarioInject>,
  tagNames: ReadonlyMap<string, string>,
  run: ScenarioRun | undefined,
): ControlPointInput => ({
  openaevScenarioId: scenario.scenario_id,
  name: scenario.scenario_name ?? scenario.scenario_id,
  tags: [...new Set((scenario.scenario_tags ?? []).flatMap((tagId) => tagNames.get(tagId) ?? []))].sort(),
  injectorTypes: [...new Set(injects.flatMap((inject) => inject.inject_type ?? inject.inject_injector_contract?.injector_contract_injector_type ?? []))].sort(),
  recurrence: scenario.scenario_recurrence ?? null,
  recurrenceStart: dateOf(scenario.scenario_recurrence_start),
  recurrenceEnd: dateOf(scenario.scenario_recurrence_end),
  lastSimulationId: run?.simulationId ?? null,
  lastRunAt: run?.endedAt ?? null,
});
