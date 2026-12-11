import type { EventOrigin } from '@app/module';
import { controlCapabilities } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CheckRunInput } from '../../helpers/check-runs';
import { recordCheckRuns } from '../../helpers/check-runs';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { DEFAULT_TENANT_ID, signInAsFirstAdmin } from '../../helpers/sign-in';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';

const services = createTestServices(db);

const daysAgo = (days: number): Date => new Date(Date.now() - days * 86_400_000);

const ALL_STATES = ['applicable', 'passed', 'resolved', 'set_aside'];

/**
 * A control's Findings tab: the findings a measurement rule counts against the control or one of its
 * layers, from every source and whatever produced them, each with what it counts against.
 */
describe('Control findings (HTTP/tRPC)', () => {
  let client: ReturnType<typeof createTrpcTestClient>;
  let adminId: string;
  let adminOrigin: EventOrigin;
  let ditId: string;
  let layerId: string;
  let portal: string;
  let gateway: string;

  const scoped = () => services.withOrigin(adminOrigin);

  const createAsset = async (name: string): Promise<string> => {
    const id = uuidv7();
    await scoped().supportingAssets.createSupportingAsset({ id, name, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'web_application' });
    return id;
  };

  const run = (supportingAssetId: string, verdict: CheckRunInput['verdict'], openaevScenarioId: string | null, port = 443): CheckRunInput => ({
    supportingAssetId,
    openaevAssetId: `oaev-${supportingAssetId}`,
    checkName: 'tls-pqc',
    injectId: uuidv7(),
    simulationId: openaevScenarioId === null ? null : uuidv7(),
    openaevScenarioId,
    verdict,
    checkedAt: daysAgo(2),
    misconfigurationKinds: verdict === 'failed' ? ['legacy_protocol'] : [],
    port,
  });

  const list = (input: Record<string, unknown>, tenantId = DEFAULT_TENANT_ID) =>
    client.query('findingScore.listControlFindings', { capabilityId: ditId, states: ALL_STATES, page: 1, limit: 50, ...input }, { tenantId });

  const unique = (input: Record<string, unknown>, tenantId = DEFAULT_TENANT_ID) =>
    client.query('findingScore.listControlUniqueFindings', { capabilityId: ditId, states: ALL_STATES, ...input }, { tenantId });

  beforeEach(async () => {
    await truncateAllTables(db);
    client = createTrpcTestClient(await getTestServer());
    adminId = uuidv7();
    await signInAsFirstAdmin(client, { id: adminId, email: 'admin@test.com' });
    adminOrigin = { type: 'client', userId: adminId, tenantId: DEFAULT_TENANT_ID };
    const capabilities = await db.select({ id: controlCapabilities.id, externalId: controlCapabilities.externalId }).from(controlCapabilities);
    ditId = capabilities.find((row) => row.externalId === 'DIT')!.id;
    layerId = capabilities.find((row) => row.externalId === 'DIT-PQC')!.id;
    const serviceAccountId = uuidv7();
    await scoped().serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped().integrationSettings.configureIntegration('openaev', serviceAccountId);
    const connectorId = (await scoped().integrationSettings.getConnectorId('openaev'))!;
    portal = await createAsset('portal');
    gateway = await createAsset('gateway');
    // Neither scenario is attached to the control: what produced a finding does not decide whether it counts.
    await recordCheckRuns(services.withOrigin({ type: 'connector', serviceAccountId, tenantId: DEFAULT_TENANT_ID }), {
      connectorId,
      verdicts: [run(portal, 'failed', 'scenario-a'), run(portal, 'passed', 'scenario-a', 8443), run(gateway, 'passed', null)],
    });
  });

  it('should list every finding a rule counts against the control or its layers, each with what it counts against', async () => {
    const res = await list({});

    expect(res.status).toBe(200);
    const rows = res.json.result.data.items.map((item: { supportingAssetId: string, misconfigurationKind: string, misconfigurationPort: number, listState: string, countsAgainst: Array<string> }) =>
      [item.supportingAssetId === portal ? 'portal' : 'gateway', item.misconfigurationKind, item.misconfigurationPort, item.listState, item.countsAgainst]);
    expect(rows.sort()).toEqual([
      ['gateway', 'no_hybrid_key_exchange', 443, 'passed', [layerId]],
      ['portal', 'legacy_protocol', 443, 'applicable', [ditId]],
      ['portal', 'no_hybrid_key_exchange', 443, 'applicable', [layerId]],
      ['portal', 'no_hybrid_key_exchange', 8443, 'passed', [layerId]],
    ]);
    expect(res.json.result.data.stateCounts).toEqual({ applicable: 2, passed: 2, resolved: 0, set_aside: 0 });
  });

  it('should narrow to one layer and to the states checked', async () => {
    const res = await list({ countsAgainst: layerId, states: ['applicable'] });

    expect(res.json.result.data.items.map((item: { misconfigurationKind: string }) => item.misconfigurationKind)).toEqual(['no_hybrid_key_exchange']);
    expect(res.json.result.data.total).toBe(1);
  });

  it('should list nothing once the rule counting a kind is disabled', async () => {
    const rules = await scoped().controlPoints.listMeasurementRules();
    const legacy = rules.find((rule) => rule.misconfigurationKind === 'legacy_protocol')!;
    await scoped().controlPoints.setMeasurementRuleEnabled(legacy.id, false);

    const res = await list({ countsAgainst: ditId });

    expect(res.json.result.data.items).toEqual([]);
  });

  it('should group the findings by check whatever the port, counting the assets it applies to and those it passed on', async () => {
    const res = await unique({});

    expect(res.status).toBe(200);
    expect(res.json.result.data.map((row: { kind: string, affectedAssetCount: number, passedAssetCount: number, sources: Array<string>, countsAgainst: Array<string> }) =>
      [row.kind, row.affectedAssetCount, row.passedAssetCount, row.sources, row.countsAgainst])).toEqual([
      ['legacy_protocol', 1, 0, ['openaev'], [ditId]],
      ['no_hybrid_key_exchange', 1, 1, ['openaev'], [layerId]],
    ]);
  });

  it('should keep a group only when one of its findings stands in a state checked', async () => {
    const res = await unique({ states: ['passed'] });

    expect(res.json.result.data.map((row: { kind: string }) => row.kind)).toEqual(['no_hybrid_key_exchange']);
  });

  it('should surface NOT_FOUND for a control the catalogue does not hold', async () => {
    const res = await list({ capabilityId: uuidv7() });

    expect(res.json.error.data.code).toBe('NOT_FOUND');
  });

  it('should show another tenant none of these findings', async () => {
    const otherTenant = uuidv7();
    await services.withOrigin({ type: 'platform', userId: adminId }).tenants.createTenant({ id: otherTenant, name: 'Other' }, adminId);

    const [all, groups] = await Promise.all([list({}, otherTenant), unique({}, otherTenant)]);

    expect(all.json.result.data.items).toEqual([]);
    expect(groups.json.result.data).toEqual([]);
  });
});
