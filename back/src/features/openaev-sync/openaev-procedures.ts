import type { AttackObservation } from './openaev-types';
import { mapWithConcurrency } from '../../utils';

/** The precise way an inject played its technique: OpenAEV's injector contract, prefixed by the tool. */
export interface Procedure {
  id: string,
  name: string,
}

type Labels = Readonly<Record<string, string | null | undefined>> | null | undefined;

/** A contract's name in English, else in any language it has one, else its id. */
export const contractName = (labels: Labels, contractId: string): string => {
  const named = labels?.en?.trim() || Object.values(labels ?? {}).find((label) => label?.trim())?.trim();
  return named || contractId;
};

export const procedureOfContract = (contractId: string, labels: Labels): Procedure => ({ id: `openaev:${contractId}`, name: contractName(labels, contractId) });

/** What the reader asks OpenAEV for, each answer read once per run. */
export interface ProcedureClient {
  /** One page of a simulation's injects, with each inject's injector contract. */
  searchSimulationInjects: (tenantId: string, simulationId: string, page: number) => Promise<{
    content: ReadonlyArray<{ inject_injector_contract?: { injector_contract_id?: string | null, injector_contract_labels?: Labels } | null }>,
    last: boolean,
  }>,
  /** A contract's attack patterns, by OpenAEV's own ids. */
  getInjectorContractAttackPatterns: (tenantId: string, contractId: string) => Promise<ReadonlyArray<string>>,
  /** An attack pattern's ATT&CK id. */
  getAttackPatternExternalId: (tenantId: string, attackPatternId: string) => Promise<string>,
}

const MAX_INJECT_PAGES = 1_000;
const FETCH_CONCURRENCY = 8;

interface SimulationContract {
  procedure: Procedure,
  techniques: ReadonlySet<string> | null,
}

/**
 * Names the procedure of each attack observation only when it is the one procedure that can have
 * produced its result. OpenAEV folds every inject of a simulation playing the observation's technique
 * into one verdict and names none of their contracts, so the procedure is set when the simulation's
 * injects playing that technique all share one injector contract, and left empty otherwise, or when
 * any of it cannot be read. The verdict stays OpenAEV's.
 *
 * Reads a simulation's injects through their paged search once per run, and each contract's
 * techniques once per run: never one call per inject.
 */
export const createProcedureReader = (client: ProcedureClient, openaevTenantId: string, signal: AbortSignal) => {
  const contractsBySimulation = new Map<string, Array<SimulationContract> | null>();
  const techniquesByContract = new Map<string, ReadonlySet<string> | null>();
  const externalIdByAttackPattern = new Map<string, Promise<string | null>>();

  const externalIdOf = (attackPatternId: string): Promise<string | null> => {
    const held = externalIdByAttackPattern.get(attackPatternId);
    if (held !== undefined) {
      return held;
    }
    const read = client.getAttackPatternExternalId(openaevTenantId, attackPatternId).catch(() => null);
    externalIdByAttackPattern.set(attackPatternId, read);
    return read;
  };

  const readSimulationContracts = async (simulationId: string): Promise<Map<string, Procedure> | null> => {
    const contracts = new Map<string, Procedure>();
    for (let page = 0; page < MAX_INJECT_PAGES && !signal.aborted; page++) {
      const result = await client.searchSimulationInjects(openaevTenantId, simulationId, page);
      for (const inject of result.content) {
        const contractId = inject.inject_injector_contract?.injector_contract_id;
        if (contractId) {
          contracts.set(contractId, procedureOfContract(contractId, inject.inject_injector_contract?.injector_contract_labels));
        }
      }
      if (result.last || result.content.length === 0) {
        return contracts;
      }
    }
    return null;
  };

  const readContractTechniques = async (contractId: string): Promise<ReadonlySet<string> | null> => {
    const attackPatternIds = await client.getInjectorContractAttackPatterns(openaevTenantId, contractId);
    const externalIds = await Promise.all(attackPatternIds.map(externalIdOf));
    return externalIds.includes(null) ? null : new Set(externalIds.filter((id): id is string => id !== null));
  };

  const contractsOf = async (simulationIds: ReadonlyArray<string>): Promise<void> => {
    const unread = [...new Set(simulationIds)].filter((id) => !contractsBySimulation.has(id));
    await mapWithConcurrency(unread, FETCH_CONCURRENCY, async (simulationId) => {
      const procedures = await readSimulationContracts(simulationId).catch(() => null);
      if (procedures === null) {
        contractsBySimulation.set(simulationId, null);
        return;
      }
      const missing = [...procedures.keys()].filter((contractId) => !techniquesByContract.has(contractId));
      await mapWithConcurrency(missing, FETCH_CONCURRENCY, async (contractId) => {
        techniquesByContract.set(contractId, await readContractTechniques(contractId).catch(() => null));
      }, signal);
      contractsBySimulation.set(simulationId, [...procedures].map(([contractId, procedure]) => ({ procedure, techniques: techniquesByContract.get(contractId) ?? null })));
    }, signal);
  };

  return async (observations: ReadonlyArray<AttackObservation>): Promise<Map<string, Procedure | null>> => {
    await contractsOf(observations.flatMap((observation) => (observation.last_simulation_id === null ? [] : [observation.last_simulation_id])));
    return new Map(observations.map((observation) => {
      const contracts = observation.last_simulation_id === null ? null : contractsBySimulation.get(observation.last_simulation_id) ?? null;
      if (contracts === null || contracts.some((contract) => contract.techniques === null)) {
        return [observation.id, null];
      }
      const [only, ...others] = contracts.filter((contract) => contract.techniques?.has(observation.attack_pattern_external_id));
      return [observation.id, only !== undefined && others.length === 0 ? only.procedure : null];
    }));
  };
};
