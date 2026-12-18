import type { EventOrigin } from '@app/module';
import { controlCapabilities, findingDefinitions } from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CheckRunInput } from '../../helpers/check-runs';
import { recordCheckRuns } from '../../helpers/check-runs';
import { cveMessage, fileObservations, tlsPqcKindOfCheckName } from '../../helpers/finding-messages';
import { findingScoreFixtures } from '../../helpers/finding-score-fixtures';
import { ruleInput } from '../../helpers/mapping-rules';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { DEFAULT_TENANT_ID, signInAsFirstAdmin } from '../../helpers/sign-in';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';

const services = createTestServices(db);

const daysAgo = (days: number): Date => new Date(Date.now() - days * 86_400_000);

/** The kind a finding row reads as: a `tls-pqc` check is identified by its folded name. */
const kindOf = (row: { misconfigurationKind?: string | null, kind?: string | null, checkName: string | null }): string | null =>
  row.misconfigurationKind ?? row.kind ?? tlsPqcKindOfCheckName(row.checkName);

const ALL_STATES = ['applicable', 'passed', 'resolved', 'set_aside'];

/**
 * A control's Findings tab: the findings the mapping of their definition counts against the control or
 * one of its layers, from every source and whatever produced them, each with what it counts against.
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

  let identity: string;
  let connectorOrigin: EventOrigin;
  let connectorId: string;

  const createAsset = async (name: string, categoryId: 'web_application' | 'identity' = 'web_application'): Promise<string> => {
    const id = uuidv7();
    await scoped().supportingAssets.createSupportingAsset({ id, name, description: null, ownerId: null, exposure: 'internet_facing', categoryId });
    return id;
  };

  const run = (supportingAssetId: string, verdict: CheckRunInput['verdict'], simulationId: string | null, port = 443): CheckRunInput => ({
    supportingAssetId,
    openaevAssetId: `oaev-${supportingAssetId}`,
    checkName: 'tls-pqc',
    injectId: uuidv7(),
    simulationId,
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
    connectorId = (await scoped().integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId: DEFAULT_TENANT_ID };
    portal = await createAsset('portal');
    gateway = await createAsset('gateway');
    // An identity is no family data in transit encryption protects: the engine never applies the control there.
    identity = await createAsset('directory', 'identity');
    await recordCheckRuns(services.withOrigin(connectorOrigin), {
      connectorId,
      verdicts: [run(portal, 'failed', 'simulation-a'), run(portal, 'passed', 'simulation-a', 8443), run(gateway, 'passed', null), run(identity, 'failed', null)],
    });
  });

  it('should list every finding the mapping counts against the control or its layers, each with what it counts against', async () => {
    const res = await list({});

    expect(res.status).toBe(200);
    const assetNames = new Map([[portal, 'portal'], [gateway, 'gateway'], [identity, 'directory']]);
    const rows = res.json.result.data.items.map((item: { supportingAssetId: string, misconfigurationKind: string | null, checkName: string | null, listState: string, countsAgainst: Array<string> }) =>
      [assetNames.get(item.supportingAssetId), kindOf(item), item.listState, item.countsAgainst.toSorted()]);
    expect(rows.sort()).toEqual([
      // An identity is no family the control protects: its finding is listed and counts against nothing.
      ['directory', 'legacy_protocol', 'applicable', []],
      ['directory', 'no_hybrid_key_exchange', 'applicable', []],
      ['gateway', 'no_hybrid_key_exchange', 'passed', [layerId]],
      ['portal', 'legacy_protocol', 'applicable', [ditId, layerId].toSorted()],
      ['portal', 'no_hybrid_key_exchange', 'applicable', [layerId]],
    ]);
    expect(res.json.result.data.stateCounts).toEqual({ applicable: 4, undetermined: 0, passed: 1, resolved: 0, set_aside: 0 });
  });

  it('should narrow to one layer and to the states checked', async () => {
    const res = await list({ countsAgainst: layerId, states: ['applicable'] });

    expect(res.json.result.data.items.map(kindOf).toSorted()).toEqual(['legacy_protocol', 'legacy_protocol', 'no_hybrid_key_exchange', 'no_hybrid_key_exchange']);
    expect(res.json.result.data.total).toBe(4);
  });

  it('should list nothing against the control once a person removes it from the mapping of the kind', async () => {
    const [legacy] = await db.select({ id: findingDefinitions.id }).from(findingDefinitions)
      .where(and(eq(findingDefinitions.tenantId, DEFAULT_TENANT_ID), eq(findingDefinitions.identifier, 'legacy protocols refused')));
    await scoped().controlPoints.removeMappingValue({ definitionId: legacy.id, capabilityId: ditId, techniqueExternalId: null });

    const res = await list({ countsAgainst: ditId });

    expect(res.json.result.data.items).toEqual([]);
  });

  it('should group the findings by check whatever the port, counting the assets it applies to and those it passed on', async () => {
    const res = await unique({});

    expect(res.status).toBe(200);
    expect(res.json.result.data.map((row: { kind: string | null, checkName: string | null, affectedAssetCount: number, passedAssetCount: number, sources: Array<string>, countsAgainst: Array<string> }) =>
      [kindOf(row), row.affectedAssetCount, row.passedAssetCount, row.sources, row.countsAgainst.toSorted()])).toEqual([
      ['no_hybrid_key_exchange', 1, 1, ['openaev'], [layerId]],
      ['legacy_protocol', 1, 0, ['openaev'], [ditId, layerId].toSorted()],
    ]);
  });

  it('should keep a group only when one of its findings stands in a state checked', async () => {
    const res = await unique({ states: ['passed'] });

    expect(res.json.result.data.map(kindOf)).toEqual(['no_hybrid_key_exchange']);
  });

  it('should mark an expectation tested before the tenant\'s validity as stale and no longer counting, as the engine then reads it', async () => {
    const stale = async () => (await list({})).json.result.data.items.map((item: { staleTest: unknown }) => item.staleTest);
    expect(await stale()).toEqual([null, null, null, null, null]);
    expect(await scoped().crqIndicators.getMeasuredControlTests('DIT-PQC')).toMatchObject({ tested: 2, passed: 1, failed: 1 });

    await scoped().crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 1 });

    expect(await stale()).toEqual(Array.from({ length: 5 }, () => expect.objectContaining({ days: 2, afterDays: 1, counts: false })));
    expect(await scoped().crqIndicators.getMeasuredControlTests('DIT-PQC')).toMatchObject({ tested: 0, passed: 0, failed: 0, inScope: 2 });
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

  it('should list the findings of an asset of a family the control does not protect, counting against nothing and in no group figure', async () => {
    const [all, groups] = await Promise.all([list({}), unique({})]);

    const offFamily = all.json.result.data.items.filter((item: { supportingAssetId: string }) => item.supportingAssetId === identity);
    expect(offFamily.map((item: { countsAgainst: Array<string> }) => item.countsAgainst)).toEqual([[], []]);
    expect(groups.json.result.data.map((row: { kind: string | null, checkName: string | null, affectedAssetCount: number, countsAgainst: Array<string> }) => [kindOf(row), row.affectedAssetCount, row.countsAgainst.length > 0])).toEqual([
      ['no_hybrid_key_exchange', 1, true],
      ['legacy_protocol', 1, true],
    ]);
  });

  const reportCve = async (cve: string, assetIds: Array<string>) => {
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, assetIds.map((assetId) => cveMessage({ id: `${cve}-${assetId}`, assetId, observedAt: daysAgo(1), cve })));
    await scoped().findingScore.recomputeFindingScores();
  };

  it('should group a vulnerability by its CVE beside the misconfigurations, reading only the assets of the families the control protects', async () => {
    const fixtures = findingScoreFixtures(services, db, () => ({ origin: adminOrigin, tenantId: DEFAULT_TENANT_ID, userId: adminId }));
    await fixtures.insertCve('CVE-2024-3400');
    await scoped().controlPoints.createMappingRule(ruleInput('Every vulnerability', ditId, { kind: 'vulnerability' }));
    await reportCve('CVE-2024-3400', [portal, identity]);

    const [groups, all] = await Promise.all([unique({ states: ['applicable'] }), list({ states: ['applicable'] })]);

    const group = groups.json.result.data.find((row: { cveId: string | null }) => row.cveId === 'CVE-2024-3400');
    expect(group).toMatchObject({ type: 'vulnerability', check: null, kind: null, affectedAssetCount: 1, passedAssetCount: 0 });
    expect(group.countsAgainst).toEqual([ditId]);
    const cveRows = all.json.result.data.items.filter((item: { cveId: string | null }) => item.cveId === 'CVE-2024-3400');
    expect(cveRows.map((item: { supportingAssetId: string, countsAgainst: Array<string> }) => [item.supportingAssetId === identity, item.countsAgainst]).sort())
      .toEqual([[false, [ditId]], [true, []]]);
  });

  it('should say a group counts against nothing when every asset it is on is of a family the control does not protect', async () => {
    const fixtures = findingScoreFixtures(services, db, () => ({ origin: adminOrigin, tenantId: DEFAULT_TENANT_ID, userId: adminId }));
    await fixtures.insertCve('CVE-2024-9999');
    await scoped().controlPoints.createMappingRule(ruleInput('Every vulnerability', ditId, { kind: 'vulnerability' }));
    await reportCve('CVE-2024-9999', [identity]);

    const groups = await unique({ states: ['applicable'] });

    const group = groups.json.result.data.find((row: { cveId: string | null }) => row.cveId === 'CVE-2024-9999');
    expect(group).toMatchObject({ affectedAssetCount: 1, countsAgainst: [] });
  });

  it('should open, from a unique finding, exactly the assets its counts name', async () => {
    const assetsOf = (input: Record<string, unknown>) => client.query('findingScore.listUniqueMisconfigurationAssets', {
      checkName: 'hybrid key exchange', protectedBy: ['DIT-PQC'], ...input,
    }, { tenantId: DEFAULT_TENANT_ID });
    const [applicable, passed, everyFamily] = await Promise.all([
      assetsOf({ states: ['applicable'] }),
      assetsOf({ states: ['passed'] }),
      assetsOf({ states: ['applicable'], protectedBy: null }),
    ]);

    expect(applicable.json.result.data.items.map((row: { supportingAssetId: string }) => row.supportingAssetId)).toEqual([portal]);
    expect(passed.json.result.data.items.map((row: { supportingAssetId: string }) => row.supportingAssetId)).toEqual([gateway]);
    expect(everyFamily.json.result.data.items.map((row: { supportingAssetId: string }) => row.supportingAssetId).sort()).toEqual([identity, portal].sort());
  });

  it('should count and open as passed the assets every port of which passed, not those a person set aside', async () => {
    const applicable = (await list({ states: ['applicable'], countsAgainst: layerId })).json.result.data.items
      .find((item: { misconfigurationKind: string | null, checkName: string | null }) => kindOf(item) === 'no_hybrid_key_exchange');
    await scoped().supportingAssets.dismissEvidence({
      evidenceId: applicable.evidenceId, dismissalType: 'risk_accepted', reasonCode: 'wont_fix', reason: 'Accepted', changedByUserId: adminId,
    });

    const [groups, passed] = await Promise.all([
      unique({ countsAgainst: layerId }),
      client.query('findingScore.listUniqueMisconfigurationAssets', {
        checkName: 'hybrid key exchange', protectedBy: ['DIT-PQC'], states: ['passed'],
      }, { tenantId: DEFAULT_TENANT_ID }),
    ]);

    expect(groups.json.result.data.map((row: { kind: string | null, checkName: string | null, affectedAssetCount: number, passedAssetCount: number }) => [kindOf(row), row.affectedAssetCount, row.passedAssetCount])).toEqual([
      ['no_hybrid_key_exchange', 0, 1],
      ['legacy_protocol', 1, 0],
    ]);
    expect(passed.json.result.data.items.map((row: { supportingAssetId: string }) => row.supportingAssetId)).toEqual([gateway]);
  });
});
