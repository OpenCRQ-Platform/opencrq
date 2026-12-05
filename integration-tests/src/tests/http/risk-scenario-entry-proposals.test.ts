import { AttackOutcome_HarvestNowDecryptLater, AttackOutcome_Ransomware, deriveSeedId } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';
import { signInAsFirstAdmin } from '../../helpers/sign-in';

describe('Risk scenario entry path and framing (HTTP/tRPC)', () => {
  const services = createTestServices(db);
  let client: ReturnType<typeof createTrpcTestClient>;
  let tenantId: string;
  let organizationId: string;
  let adminId: string;

  const hndlOutcomeId = () => deriveSeedId(tenantId, AttackOutcome_HarvestNowDecryptLater);
  const ransomwareOutcomeId = () => deriveSeedId(tenantId, AttackOutcome_Ransomware);
  const create = (attackOutcomeId: string, entry: Record<string, unknown>) => {
    const id = uuidv7();
    return client.mutation('riskScenarios.createRiskScenario', {
      id, organizationId, name: `Scenario ${id}`, description: null, attackOutcomeId, primaryAssetIds: [], ...entry,
    }, { tenantId }).then((res) => ({ id, res }));
  };
  const read = async (id: string) => (await client.query('riskScenarios.getRiskScenario', { id }, { tenantId })).json.result.data;

  beforeEach(async () => {
    await truncateAllTables(db);
    client = createTrpcTestClient(await getTestServer());
    adminId = uuidv7();
    await signInAsFirstAdmin(client, { id: adminId, email: 'admin@test.com' });
    tenantId = uuidv7();
    await services.withOrigin({ type: 'platform', userId: adminId }).tenants.createTenant({ id: tenantId, name: 'Tenant' }, adminId);
    organizationId = uuidv7();
    await services.withOrigin({ type: 'client', userId: adminId, tenantId }).organizations.createOrganizations([{ id: organizationId, name: 'Org' }]);
  });

  it('should tell which outcomes propose an entry path and a framing', async () => {
    const outcomes: Array<{ id: string, scenarioProposals: Array<string> }> = (await client.query('attackOutcomes.getAttackOutcomes', undefined, { tenantId })).json.result.data;

    expect(outcomes.find((outcome) => outcome.id === hndlOutcomeId())?.scenarioProposals).toEqual(['entry_path', 'framing']);
    expect(outcomes.filter((outcome) => outcome.id !== hndlOutcomeId()).every((outcome) => outcome.scenarioProposals.length === 0)).toBe(true);
  });

  it('should save the framing and the entry path, and set the frequency by hand when the access is assumed', async () => {
    const { id, res } = await create(hndlOutcomeId(), { framing: 'access_assumed', entryPath: 'outside_perimeter' });

    expect(res.json.error).toBeUndefined();
    expect(await read(id)).toMatchObject({
      framing: 'access_assumed',
      entryPath: 'outside_perimeter',
      initialAccessTechniqueExternalId: null,
      scenarioProposals: ['entry_path', 'framing'],
    });
    const tefMode = (await client.query('crqIndicators.getTefMode', { riskScenarioId: id }, { tenantId })).json.result.data;
    expect(tefMode).toBe('manual');
  });

  it('should keep the defaults and the estimated frequency for a scenario that chooses nothing', async () => {
    const { id } = await create(hndlOutcomeId(), {});

    expect(await read(id)).toMatchObject({ framing: 'full_chain', entryPath: 'any_initial_access', initialAccessTechniqueExternalId: null });
    expect((await client.query('crqIndicators.getTefMode', { riskScenarioId: id }, { tenantId })).json.result.data).toBe('auto');
  });

  it('should refuse a chosen initial access naming no technique, or a technique the door does not play', async () => {
    expect((await create(hndlOutcomeId(), { entryPath: 'chosen_initial_access' })).res.json.error.data.code).toBe('BAD_REQUEST');
    expect((await create(hndlOutcomeId(), { entryPath: 'chosen_initial_access', initialAccessTechniqueExternalId: 'T1195' })).res.json.error.data.code).toBe('BAD_REQUEST');
    expect((await create(hndlOutcomeId(), { entryPath: 'already_inside', initialAccessTechniqueExternalId: 'T1566' })).res.json.error.data.code).toBe('BAD_REQUEST');
  });

  it('should refuse a choice the outcome does not propose, and accept its defaults', async () => {
    expect((await create(ransomwareOutcomeId(), { entryPath: 'already_inside' })).res.json.error.data.code).toBe('BAD_REQUEST');
    expect((await create(ransomwareOutcomeId(), { framing: 'access_assumed' })).res.json.error.data.code).toBe('BAD_REQUEST');

    const { id, res } = await create(ransomwareOutcomeId(), { framing: 'full_chain', entryPath: 'any_initial_access' });
    expect(res.json.error).toBeUndefined();
    expect((await read(id)).scenarioProposals).toEqual([]);

    const update = await client.mutation('riskScenarios.updateRiskScenario', { id, framing: 'access_assumed' }, { tenantId });
    expect(update.json.error.data.code).toBe('BAD_REQUEST');
  });

  it('should change the entry of an existing scenario, clearing a technique the new entry path does not choose', async () => {
    const { id } = await create(hndlOutcomeId(), {});

    const chosen = await client.mutation('riskScenarios.updateRiskScenario', {
      id, entryPath: 'chosen_initial_access', initialAccessTechniqueExternalId: 'T1566',
    }, { tenantId });
    expect(chosen.json.error).toBeUndefined();
    expect(await read(id)).toMatchObject({ entryPath: 'chosen_initial_access', initialAccessTechniqueExternalId: 'T1566' });

    await client.mutation('riskScenarios.updateRiskScenario', { id, entryPath: 'already_inside', initialAccessTechniqueExternalId: null }, { tenantId });
    expect(await read(id)).toMatchObject({ entryPath: 'already_inside', initialAccessTechniqueExternalId: null });

    await client.mutation('riskScenarios.updateRiskScenario', { id, framing: 'access_assumed' }, { tenantId });
    expect((await read(id)).framing).toBe('access_assumed');
    expect((await client.query('crqIndicators.getTefMode', { riskScenarioId: id }, { tenantId })).json.result.data).toBe('manual');
  });

  it('should list the initial access techniques a scenario can enter through', async () => {
    const techniques: Array<{ externalId: string }> = (await client.query('riskScenarios.getEntryInitialAccessTechniques', undefined, { tenantId })).json.result.data;

    expect(techniques.map((technique) => technique.externalId).sort()).toEqual(['T1078', 'T1133', 'T1189', 'T1190', 'T1566']);
  });
});
