import type { ControlPointInput } from '@app/module';
import type { OpenaevSimulationDetail } from './openaev-control-points';
import type { OpenaevTlsPqcClient } from './openaev-tls-pqc-client';
import { mapWithConcurrency } from '../../utils';
import { createLogger } from '../../utils/logger';
import { OpenaevNotFoundError } from './openaev-api-client';
import { latestRunPerScenario, toControlPointInput } from './openaev-control-points';

const { logTrace, logWarn } = createLogger({ feature: 'openaev-sync' });

const FETCH_CONCURRENCY = 8;

export type ControlPointsClient = Pick<OpenaevTlsPqcClient, 'getSimulation' | 'getScenario' | 'listScenarioInjects' | 'listTags'>;

/** The service methods the phase calls, as plain functions so a test can hand them over as `vi.fn()`. */
export interface ControlPointsPhaseServices {
  controlPoints: {
    listLiveControlPointScenarios: (input: { connectorId: string, openaevTenantId: string }) => Promise<Array<string>>,
    recordControlPoints: (input: {
      connectorId: string,
      openaevTenantId: string,
      controlPoints: ReadonlyArray<ControlPointInput>,
      goneScenarioIds: ReadonlyArray<string>,
    }) => Promise<unknown>,
  },
}

/** `null` on a 404 only. */
const unlessGone = async <T>(read: () => Promise<T>): Promise<T | null> => {
  try {
    return await read();
  } catch (err) {
    if (err instanceof OpenaevNotFoundError) {
      return null;
    }
    throw err;
  }
};

/**
 * Records as control points the OpenAEV scenarios the finished simulations were launched from, and
 * reads again those already recorded, marking gone the ones OpenAEV no longer has. Returns the
 * control point scenario of each simulation read: null for one launched from no scenario, or from
 * one this reading could not record, whose verdicts then count as one-off tests rather than through
 * a control point that does not exist. A simulation deleted since it was listed is left out. A
 * reading cut short records nothing.
 */
export const syncControlPoints = async (params: {
  client: ControlPointsClient,
  svc: ControlPointsPhaseServices,
  connectorId: string,
  openaevTenantId: string,
  simulationIds: ReadonlyArray<string>,
  signal: AbortSignal,
}): Promise<Map<string, string | null>> => {
  const { client, svc, connectorId, openaevTenantId, simulationIds, signal } = params;
  const simulations: Array<OpenaevSimulationDetail> = [];
  await mapWithConcurrency([...new Set(simulationIds)], FETCH_CONCURRENCY, async (simulationId) => {
    const simulation = await unlessGone(() => client.getSimulation(openaevTenantId, simulationId));
    if (simulation !== null) {
      simulations.push(simulation);
    }
  }, signal);
  const latestRuns = latestRunPerScenario(simulations);
  const known = await svc.controlPoints.listLiveControlPointScenarios({ connectorId, openaevTenantId });
  const scenarioIds = [...new Set([...latestRuns.keys(), ...known])];
  const recordedScenarioOf = (recorded: ReadonlySet<string>) => new Map(simulations.map((simulation) => {
    const scenarioId = simulation.exercise_scenario ?? null;
    return [simulation.exercise_id, scenarioId !== null && recorded.has(scenarioId) ? scenarioId : null];
  }));
  if (signal.aborted || scenarioIds.length === 0) {
    return recordedScenarioOf(new Set());
  }

  const tagNames = new Map((await client.listTags(openaevTenantId)).map((tag) => [tag.tag_id, tag.tag_name ?? tag.tag_id]));
  const controlPoints: Array<ControlPointInput> = [];
  const gone: Array<string> = [];
  let unanswered = 0;
  await mapWithConcurrency(scenarioIds, FETCH_CONCURRENCY, async (scenarioId) => {
    try {
      const scenario = await unlessGone(() => client.getScenario(openaevTenantId, scenarioId));
      const injects = scenario === null ? null : await unlessGone(() => client.listScenarioInjects(openaevTenantId, scenarioId));
      if (scenario === null || injects === null) {
        gone.push(scenarioId);
        return;
      }
      controlPoints.push(toControlPointInput(scenario, injects, tagNames, latestRuns.get(scenarioId)));
    } catch {
      unanswered++;
    }
  }, signal);
  if (unanswered > 0) {
    logWarn('OpenAEV did not answer for some scenarios, they are read again at the next sync', { openaevTenantId, scenarios: unanswered });
  }
  if (signal.aborted) {
    return recordedScenarioOf(new Set());
  }
  await svc.controlPoints.recordControlPoints({ connectorId, openaevTenantId, controlPoints, goneScenarioIds: gone });
  logTrace('OpenAEV control points', { openaevTenantId, simulations: simulations.length, controlPoints: controlPoints.length, gone: gone.length });
  return recordedScenarioOf(new Set([...known, ...controlPoints.map((point) => point.openaevScenarioId)]));
};
