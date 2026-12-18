import type { ExpectationType } from '@app/module';
import type { InjectExpectationOutput, InjectExpectationResult, InjectResponse } from './legacy/openaev-legacy-types';
import type { AttackObservation } from './openaev-types';
import { mapWithConcurrency } from '../../utils';
import { mapExpectationType } from './openaev-mapping-utils';

/** The precise way an inject played its technique: OpenAEV's injector contract, prefixed by the tool. */
export interface Procedure {
  id: string,
  name: string,
}

/** What the procedures of an observation's attacks need to know of one inject. */
export interface InjectProcedure {
  techniques: ReadonlyArray<string>,
  procedure: Procedure | null,
}

export interface PlatformVerdict {
  securityPlatformType: string,
  isExposed: boolean,
}

/** The verdicts of one procedure of an observation, every inject that played it folded in. */
export interface ProcedureVerdicts {
  procedure: Procedure | null,
  verdicts: Array<PlatformVerdict>,
}

const UNKNOWN_PLATFORM = 'unknown';

/** A contract's name in English, else in any language it has one, else its id. */
const contractName = (labels: Readonly<Record<string, string | null | undefined>> | null | undefined, id: string): string => {
  const named = labels?.en?.trim() || Object.values(labels ?? {}).find((label) => label?.trim())?.trim();
  return named || id;
};

export const injectProcedureOf = (inject: InjectResponse): InjectProcedure => {
  const contract = inject.inject_injector_contract;
  const contractId = contract?.injector_contract_id ?? null;
  return {
    techniques: inject.inject_attack_patterns.map((pattern) => pattern.attack_pattern_external_id),
    procedure: contractId === null ? null : { id: `openaev:${contractId}`, name: contractName(contract?.injector_contract_labels, contractId) },
  };
};

/**
 * For each security platform type, its best result against the expected score: held when one result
 * reaches it. Keys are trimmed so they line up with the family keys the messages are built on.
 */
export const aggregateByPlatformType = (
  results: ReadonlyArray<InjectExpectationResult>,
  expectedScore: number,
): Map<string, { isExposed: boolean }> => {
  const byPlatform = new Map<string, number>();
  for (const result of results) {
    const platform = result.sourcePlatform?.trim();
    if (!platform) {
      continue;
    }
    const score = result.score ?? 0;
    if (score > (byPlatform.get(platform) ?? -Infinity)) {
      byPlatform.set(platform, score);
    }
  }
  return new Map([...byPlatform].map(([platform, best]) => [platform, { isExposed: best < expectedScore }]));
};

/** Exposed on `FAILED`, held on `SUCCESS`, and no verdict at all while the expectation is pending. */
export const expectationExposureFromStatus = (status: string | null | undefined): boolean | null => {
  const normalized = status?.toUpperCase();
  if (normalized === 'SUCCESS') {
    return false;
  }
  return normalized === 'FAILED' ? true : null;
};

/**
 * One expectation's verdict per platform type that reported on it, each against the expected score;
 * none reporting gives one `unknown` verdict from the expectation's status. Null while it is pending.
 */
export const expectationVerdicts = (expectation: InjectExpectationOutput): Array<PlatformVerdict> | null => {
  const statusExposure = expectationExposureFromStatus(expectation.inject_expectation_status);
  if (statusExposure === null) {
    return null;
  }
  const expectedScore = expectation.inject_expectation_expected_score;
  const byPlatform = expectedScore == null ? new Map<string, { isExposed: boolean }>() : aggregateByPlatformType(expectation.inject_expectation_results, expectedScore);
  const platforms = [...new Set(expectation.inject_expectation_results.map((result) => result.sourcePlatform?.trim()).filter((platform): platform is string => !!platform))];
  return platforms.length === 0
    ? [{ securityPlatformType: UNKNOWN_PLATFORM, isExposed: statusExposure }]
    : platforms.map((platform) => ({ securityPlatformType: platform, isExposed: byPlatform.get(platform)?.isExposed ?? statusExposure }));
};

/**
 * The verdicts of an observation split by the procedure each inject played, OpenAEV folding every
 * inject of its asset, technique, expectation type and simulation into one result: an inject's
 * procedure is its injector contract, and a platform type failed by any inject of a procedure fails
 * it. Null when no expectation of the simulation matches the observation, so it is read whole.
 */
export const verdictsByProcedure = (
  observation: { assetId: string, technique: string, expectationType: ExpectationType },
  expectations: ReadonlyArray<InjectExpectationOutput>,
  injects: ReadonlyMap<string, InjectProcedure>,
): Array<ProcedureVerdicts> | null => {
  const byProcedure = new Map<string, ProcedureVerdicts>();
  for (const expectation of expectations) {
    const inject = injects.get(expectation.inject_expectation_inject ?? '');
    if (inject === undefined
      || expectation.inject_expectation_asset !== observation.assetId
      || mapExpectationType(expectation.inject_expectation_type) !== observation.expectationType
      || !inject.techniques.includes(observation.technique)) {
      continue;
    }
    const verdicts = expectationVerdicts(expectation);
    if (verdicts === null) {
      continue;
    }
    const key = inject.procedure?.id ?? '';
    const held = byProcedure.get(key) ?? { procedure: inject.procedure, verdicts: [] };
    byProcedure.set(key, held);
    for (const verdict of verdicts) {
      const same = held.verdicts.find((known) => known.securityPlatformType === verdict.securityPlatformType);
      if (same === undefined) {
        held.verdicts.push({ ...verdict });
      } else {
        same.isExposed ||= verdict.isExposed;
      }
    }
  }
  return byProcedure.size === 0 ? null : [...byProcedure.values()];
};

const FETCH_CONCURRENCY = 8;

interface ProcedureClient {
  getSimulationExpectations: (tenantId: string, simulationId: string) => Promise<Array<InjectExpectationOutput>>,
  getInject: (tenantId: string, injectId: string) => Promise<InjectResponse>,
}

/**
 * Reads, once per simulation and inject over a run, what tells an observation's procedures apart: a
 * second call OpenAEV's attack observation needs while it carries no injector contract. A simulation
 * or an inject the call cannot read leaves its observations read whole, with no procedure.
 */
export const createProcedureReader = (client: ProcedureClient, openaevTenantId: string, signal: AbortSignal) => {
  const expectationsOf = new Map<string, Promise<Array<InjectExpectationOutput> | null>>();
  const injectsById = new Map<string, InjectProcedure | null>();

  const readExpectations = (simulationId: string): Promise<Array<InjectExpectationOutput> | null> => {
    const held = expectationsOf.get(simulationId);
    if (held !== undefined) {
      return held;
    }
    const read = client.getSimulationExpectations(openaevTenantId, simulationId).catch(() => null);
    expectationsOf.set(simulationId, read);
    return read;
  };

  return async (observations: ReadonlyArray<AttackObservation>): Promise<Map<string, Array<ProcedureVerdicts> | null>> => {
    const read = new Map<string, { observation: AttackObservation, expectations: Array<InjectExpectationOutput> }>();
    for (const observation of observations) {
      if (observation.last_simulation_id === null || signal.aborted) {
        continue;
      }
      const expectations = await readExpectations(observation.last_simulation_id);
      if (expectations !== null) {
        read.set(observation.id, { observation, expectations });
      }
    }
    const missing = [...new Set([...read.values()].flatMap(({ observation, expectations }) => expectations
      .filter((expectation) => expectation.inject_expectation_asset === observation.asset_id)
      .flatMap((expectation) => (expectation.inject_expectation_inject ? [expectation.inject_expectation_inject] : []))))]
      .filter((injectId) => !injectsById.has(injectId));
    await mapWithConcurrency(missing, FETCH_CONCURRENCY, async (injectId) => {
      injectsById.set(injectId, await client.getInject(openaevTenantId, injectId).then(injectProcedureOf, () => null));
    }, signal);
    const injects = new Map([...injectsById].flatMap(([id, inject]) => (inject === null ? [] : [[id, inject] as const])));
    return new Map([...read.values()].map(({ observation, expectations }) => {
      const expectationType = mapExpectationType(observation.expectation_type);
      return [observation.id, expectationType === null
        ? null
        : verdictsByProcedure({ assetId: observation.asset_id, technique: observation.attack_pattern_external_id, expectationType }, expectations, injects)];
    }));
  };
};
