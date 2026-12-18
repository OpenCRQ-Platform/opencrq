import { describe, expect, it, vi } from 'vitest';
import type { ProcedureClient } from './openaev-procedures';
import type { AttackObservation } from './openaev-types';
import { contractName, createProcedureReader } from './openaev-procedures';

const TENANT = 'oa-tenant-1';

const observation = (overrides: Partial<AttackObservation> = {}): AttackObservation => ({
  id: 'obs-1',
  updated_at: '2026-10-05T10:00:00.000Z',
  asset_id: 'asset-1',
  scenario_id: 'scenario-1',
  scenario_name: 'Credential Harvesting',
  last_simulation_id: 'sim-1',
  last_simulation_name: 'Run 1',
  last_simulation_start_date: '2026-10-05T09:00:00.000Z',
  last_simulation_status: 'FINISHED',
  last_inject_id: 'inject-1',
  attack_pattern_external_id: 'T1110.001',
  expectation_type: 'DETECTION',
  expectation_status: 'FAILED',
  platform_types_reporting: ['SIEM'],
  platform_types_succeeded: [],
  last_verified_at: '2026-10-05T10:00:00.000Z',
  ...overrides,
});

const inject = (contractId: string | null, labels: Record<string, string | null> = { en: `Label ${contractId}` }) => ({
  inject_injector_contract: { injector_contract_id: contractId, injector_contract_labels: labels },
});

interface World {
  /** Pages of injects per simulation. */
  simulations?: Record<string, Array<Array<ReturnType<typeof inject>>>>,
  /** OpenAEV attack pattern ids per contract. */
  contracts?: Record<string, Array<string>>,
  /** ATT&CK id per OpenAEV attack pattern id. */
  attackPatterns?: Record<string, string>,
}

const makeClient = (world: World) => {
  const client = {
    searchSimulationInjects: vi.fn<ProcedureClient['searchSimulationInjects']>().mockImplementation((_tenant, simulationId, page) => {
      const pages = world.simulations?.[simulationId];
      if (!pages) {
        return Promise.reject(new Error(`no simulation ${simulationId}`));
      }
      return Promise.resolve({ content: pages[page] ?? [], last: page >= pages.length - 1 });
    }),
    getInjectorContractAttackPatterns: vi.fn<ProcedureClient['getInjectorContractAttackPatterns']>().mockImplementation((_tenant, contractId) => {
      const ids = world.contracts?.[contractId];
      return ids ? Promise.resolve(ids) : Promise.reject(new Error(`no contract ${contractId}`));
    }),
    getAttackPatternExternalId: vi.fn<ProcedureClient['getAttackPatternExternalId']>().mockImplementation((_tenant, id) => {
      const externalId = world.attackPatterns?.[id];
      return externalId ? Promise.resolve(externalId) : Promise.reject(new Error(`no attack pattern ${id}`));
    }),
  };
  return client;
};

const read = (client: ProcedureClient, observations: Array<AttackObservation>) =>
  createProcedureReader(client, TENANT, new AbortController().signal)(observations);

describe('contractName', () => {
  it('prefers the English label', () => {
    expect(contractName({ fr: 'Force brute', en: 'Brute force' }, 'c-1')).toBe('Brute force');
  });

  it('falls back to any other label when there is no English one', () => {
    expect(contractName({ fr: 'Force brute' }, 'c-1')).toBe('Force brute');
  });

  it('skips blank labels', () => {
    expect(contractName({ en: '   ', fr: null, de: ' Brute Force ' }, 'c-1')).toBe('Brute Force');
  });

  it.each([null, undefined, {}, { en: ' ', fr: null }])('gives the contract id when %j holds no label', (labels) => {
    expect(contractName(labels, 'c-1')).toBe('c-1');
  });
});

describe('createProcedureReader', () => {
  const oneContract: World = {
    simulations: { 'sim-1': [[inject('c-1', { en: 'Brute force' })]] },
    contracts: { 'c-1': ['ap-1'] },
    attackPatterns: { 'ap-1': 'T1110.001' },
  };

  it('names the procedure when exactly one contract of the simulation maps the technique', async () => {
    const procedures = await read(makeClient(oneContract), [observation()]);

    expect(procedures.get('obs-1')).toEqual({ id: 'openaev:c-1', name: 'Brute force' });
  });

  it('names no procedure when several contracts of the simulation map the technique', async () => {
    const client = makeClient({
      simulations: { 'sim-1': [[inject('c-1'), inject('c-2')]] },
      contracts: { 'c-1': ['ap-1'], 'c-2': ['ap-1'] },
      attackPatterns: { 'ap-1': 'T1110.001' },
    });

    expect((await read(client, [observation()])).get('obs-1')).toBeNull();
  });

  it('counts an inject sharing a contract with another once', async () => {
    const client = makeClient({ ...oneContract, simulations: { 'sim-1': [[inject('c-1'), inject('c-1')]] } });

    expect((await read(client, [observation()])).get('obs-1')).toEqual({ id: 'openaev:c-1', name: 'Label c-1' });
  });

  it('names no procedure when no contract of the simulation maps the technique', async () => {
    expect((await read(makeClient(oneContract), [observation({ attack_pattern_external_id: 'T1078' })])).get('obs-1')).toBeNull();
  });

  it('ignores a contract that maps another technique only', async () => {
    const client = makeClient({
      simulations: { 'sim-1': [[inject('c-1'), inject('c-2')]] },
      contracts: { 'c-1': ['ap-1'], 'c-2': ['ap-2'] },
      attackPatterns: { 'ap-1': 'T1110.001', 'ap-2': 'T1078' },
    });

    expect((await read(client, [observation()])).get('obs-1')).toEqual({ id: 'openaev:c-1', name: 'Label c-1' });
  });

  it('ignores an inject with no contract', async () => {
    const client = makeClient({ ...oneContract, simulations: { 'sim-1': [[inject(null), inject('c-1', { en: 'Brute force' })]] } });

    expect((await read(client, [observation()])).get('obs-1')).toEqual({ id: 'openaev:c-1', name: 'Brute force' });
  });

  it('reads the pages of injects until the last one', async () => {
    const client = makeClient({
      simulations: { 'sim-1': [[inject('c-2')], [inject('c-3')], [inject('c-1')]] },
      contracts: { 'c-1': ['ap-1'], 'c-2': ['ap-2'], 'c-3': ['ap-2'] },
      attackPatterns: { 'ap-1': 'T1110.001', 'ap-2': 'T1078' },
    });

    const procedures = await read(client, [observation()]);

    expect(client.searchSimulationInjects.mock.calls.map(([, , page]) => page)).toEqual([0, 1, 2]);
    expect(procedures.get('obs-1')).toEqual({ id: 'openaev:c-1', name: 'Label c-1' });
  });

  it('reads a simulation once and a contract once across two calls of the reader', async () => {
    const client = makeClient({
      ...oneContract,
      simulations: { 'sim-1': [[inject('c-1', { en: 'Brute force' })]], 'sim-2': [[inject('c-1', { en: 'Brute force' })]] },
    });
    const reader = createProcedureReader(client, TENANT, new AbortController().signal);

    await reader([observation({ id: 'obs-1' }), observation({ id: 'obs-2' })]);
    await reader([observation({ id: 'obs-3' }), observation({ id: 'obs-4', last_simulation_id: 'sim-2' })]);

    expect(client.searchSimulationInjects.mock.calls.map(([, simulationId]) => simulationId)).toEqual(['sim-1', 'sim-2']);
    expect(client.getInjectorContractAttackPatterns).toHaveBeenCalledTimes(1);
    expect(client.getAttackPatternExternalId).toHaveBeenCalledTimes(1);
  });

  it('reads an attack pattern once even when a later contract shares it', async () => {
    const client = makeClient({
      simulations: { 'sim-1': [[inject('c-1')]], 'sim-2': [[inject('c-2')]] },
      contracts: { 'c-1': ['ap-1'], 'c-2': ['ap-1', 'ap-2'] },
      attackPatterns: { 'ap-1': 'T1110.001', 'ap-2': 'T1078' },
    });
    const reader = createProcedureReader(client, TENANT, new AbortController().signal);

    await reader([observation({ id: 'obs-1' })]);
    await reader([observation({ id: 'obs-2', last_simulation_id: 'sim-2' })]);

    expect(client.getAttackPatternExternalId.mock.calls.map(([, id]) => id)).toEqual(['ap-1', 'ap-2']);
  });

  it('names no procedure for the observations of a simulation whose injects cannot be read', async () => {
    const client = makeClient({ ...oneContract, simulations: {} });

    expect((await read(client, [observation()])).get('obs-1')).toBeNull();
  });

  it('names no procedure for the observations of a simulation whose contract cannot be read', async () => {
    const client = makeClient({ ...oneContract, simulations: { 'sim-1': [[inject('c-1'), inject('c-2')]] } });

    expect((await read(client, [observation()])).get('obs-1')).toBeNull();
  });

  it('names no procedure for the observations of a simulation whose attack pattern cannot be read', async () => {
    const client = makeClient({ ...oneContract, attackPatterns: {} });

    expect((await read(client, [observation()])).get('obs-1')).toBeNull();
  });

  it('keeps a failed simulation from taking the others with it', async () => {
    const client = makeClient(oneContract);

    const procedures = await read(client, [observation({ id: 'obs-1' }), observation({ id: 'obs-2', last_simulation_id: 'sim-gone' })]);

    expect(procedures.get('obs-1')).toEqual({ id: 'openaev:c-1', name: 'Brute force' });
    expect(procedures.get('obs-2')).toBeNull();
  });

  it('names no procedure for an observation without a simulation and reads nothing for it', async () => {
    const client = makeClient(oneContract);

    const procedures = await read(client, [observation({ last_simulation_id: null })]);

    expect(procedures.get('obs-1')).toBeNull();
    expect(client.searchSimulationInjects).not.toHaveBeenCalled();
  });
});
