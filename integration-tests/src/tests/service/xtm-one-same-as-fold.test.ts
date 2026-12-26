import type { ConnectorAssetInput, EventOrigin, PushedAssetInput, PushedEvidenceInput } from '@app/module';
import { assetEvidence, assetEvidenceSources, cve, supportingAssetMachineProperties, supportingAssetManualValues, supportingAssets, supportingAssetSources } from '@app/module';
import { and, eq, inArray } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const CVE_ID = 'CVE-2026-71302';
const MACS = ['02:00:00:00:01:01', '02:00:00:00:01:02'];

type HostProperties = Partial<Extract<NonNullable<ConnectorAssetInput['properties']>, { family: 'machine' }>>;

/** opencrq #1065: a push whose `sameAs` names records of several assets folds those assets into one. */
describe('XTM One push folding the assets its sameAs names', () => {
  let adminOrigin: EventOrigin;
  let openaevOrigin: EventOrigin;
  let openaevId: string;
  let tenantId: string;
  let userId: string;

  /** A host OpenAEV reports, enrolled under a machine id of its own. */
  const host = (sourceAssetId: string, extra: HostProperties = {}): ConnectorAssetInput => ({
    sourceAssetId,
    categoryId: 'host',
    connectorId: openaevId,
    source: 'openaev',
    name: `name-of-${sourceAssetId}`,
    properties: {
      family: 'machine',
      hostname: `name-of-${sourceAssetId}`,
      macAddresses: MACS,
      agentExternalReference: `machine-id-of-${sourceAssetId}`,
      agentExecutorType: 'openaev_mde_executor',
      ...extra,
    },
  });

  const sync = async (asset: ConnectorAssetInput): Promise<string> =>
    (await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([asset])).get(asset.sourceAssetId)!;

  const pushed = (sourceAssetId: string, records: Array<string>, properties: PushedAssetInput['properties'] = {}): PushedAssetInput => ({
    sourceAssetId,
    categoryId: 'host',
    name: sourceAssetId,
    criticality: 'high',
    properties: { hostname: sourceAssetId, ...properties },
    sameAs: records.map((record) => ({ source: 'openaev', sourceAssetId: record })),
  });

  const pushWithFolds = async (assets: Array<PushedAssetInput>) => {
    const result = await services.withOrigin(adminOrigin).supportingAssets.upsertPushedAssets(assets);
    expect(result.failedFolds).toEqual([]);
    return result;
  };
  const push = async (assets: Array<PushedAssetInput>) => (await pushWithFolds(assets)).items;
  const refusalsOf = async (assets: Array<PushedAssetInput>) => (await pushWithFolds(assets)).refusedFolds.map((r) => r.reason);

  const assetIds = async () => (await db.select({ id: supportingAssets.id }).from(supportingAssets).where(eq(supportingAssets.tenantId, tenantId)))
    .map((row) => row.id).sort();

  const recordsOf = async (assetId: string) => (await db.select({ record: supportingAssetSources.sourceAssetId }).from(supportingAssetSources)
    .where(eq(supportingAssetSources.supportingAssetId, assetId))).map((row) => row.record).sort();

  const storeHardwareUuid = async (assetId: string, hardwareUuid: string) => {
    const sources = await db.select({ id: supportingAssetSources.id }).from(supportingAssetSources).where(eq(supportingAssetSources.supportingAssetId, assetId));
    await db.update(supportingAssetMachineProperties).set({ hardwareUuid })
      .where(inArray(supportingAssetMachineProperties.supportingAssetSourceId, sources.map((source) => source.id)));
  };

  const finding = (overrides: Partial<PushedEvidenceInput> = {}): PushedEvidenceInput => ({
    source: 'defender', externalId: 'f-1', asset: { sourceAssetId: 'xtm-1' }, cveId: CVE_ID, status: 'open', observedAt: new Date(), ...overrides,
  });
  const pushFinding = (value: PushedEvidenceInput) => services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([value]);
  const withdrawFinding = () => services.withOrigin(adminOrigin).supportingAssets.withdrawPushedEvidence([{ source: 'defender', externalId: 'f-1' }]);

  const findings = () => db.select({ id: assetEvidence.id, assetId: assetEvidence.supportingAssetId, state: assetEvidence.currentState })
    .from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId));

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    userId = setup.userId;
    const serviceAccountId = uuidv7();
    const scoped = services.withOrigin(adminOrigin);
    await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
    openaevId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
    openaevOrigin = { type: 'connector', serviceAccountId, tenantId };
  });

  it('folds two hosts enrolled under two machine ids into the oldest, on the first push that names both', async () => {
    const older = await sync(host('ep-1'));
    const newer = await sync(host('ep-2'));
    expect(newer).not.toBe(older);

    const { items, folds, refusedFolds } = await pushWithFolds([pushed('xtm-1', ['ep-2', 'ep-1'])]);

    expect(refusedFolds).toEqual([]);
    expect(folds).toEqual([expect.objectContaining({
      survivorId: older,
      foldedIds: [newer],
      group: expect.objectContaining({ pushedId: 'xtm_one:xtm-1', recordKeys: ['openaev::ep-2', 'openaev::ep-1'] }),
    })]);
    expect(items).toEqual([{ sourceAssetId: 'xtm-1', supportingAssetId: older, outcome: 'matched' }]);
    expect(await assetIds()).toEqual([older]);
    expect(await recordsOf(older)).toEqual(['ep-1', 'ep-2', 'xtm_one:xtm-1']);
    expect(await services.withOrigin(adminOrigin).supportingAssets.resolvePushedAssets(['xtm-1']))
      .toEqual([{ sourceAssetId: 'xtm-1', supportingAssetId: older }]);
  });

  it('folds the second host into an asset pushed before it appeared, and a replay or a later sync changes nothing', async () => {
    const older = await sync(host('ep-1'));
    await push([pushed('xtm-1', ['ep-1'])]);
    await sync(host('ep-2'));
    expect(await assetIds()).toHaveLength(2);

    expect(await push([pushed('xtm-1', ['ep-1', 'ep-2'])])).toEqual([{ sourceAssetId: 'xtm-1', supportingAssetId: older, outcome: 'updated' }]);
    expect(await assetIds()).toEqual([older]);

    expect(await push([pushed('xtm-1', ['ep-1', 'ep-2'])])).toEqual([{ sourceAssetId: 'xtm-1', supportingAssetId: older, outcome: 'updated' }]);
    expect(await sync(host('ep-1'))).toBe(older);
    expect(await sync(host('ep-2'))).toBe(older);
    expect(await assetIds()).toEqual([older]);
    expect(await recordsOf(older)).toEqual(['ep-1', 'ep-2', 'xtm_one:xtm-1']);
  });

  it('keeps two hosts sharing their network cards apart when no push names both', async () => {
    await sync(host('ep-1'));
    await sync(host('ep-2'));

    await push([pushed('xtm-1', ['ep-1']), pushed('xtm-2', ['ep-2'])]);

    expect(await assetIds()).toHaveLength(2);
  });

  it.each([
    ['hardware UUIDs', 'different_hardware_uuid', { hardwareUuid: '4C4C4544-0051-3510-8052-B4C04F4A5931' }, { hardwareUuid: '4C4C4544-0051-3510-8052-B4C04F4A5932' }],
    ['cloud resource ids', 'different_cloud_resource_id', { cloudResourceId: '/vm/one' }, { cloudResourceId: '/vm/two' }],
  ])('refuses two hosts carrying different %s', async (_, reason, first, second) => {
    await sync(host('ep-1', first));
    await sync(host('ep-2', second));
    const before = await assetIds();

    expect(await refusalsOf([pushed('xtm-1', ['ep-1', 'ep-2'])])).toEqual([reason]);

    expect(await assetIds()).toEqual(before);
    expect(before).toHaveLength(2);
  });

  it('refuses two assets of different families', async () => {
    await sync(host('ep-1'));
    await sync({ sourceAssetId: 'web-1', categoryId: 'web_application', connectorId: openaevId, source: 'openaev', name: 'portal.corp.example' });

    expect(await refusalsOf([pushed('xtm-1', ['ep-1', 'web-1'])])).toEqual(['different_family']);

    expect(await assetIds()).toHaveLength(2);
  });

  it.each([
    ['on one side', 'Default string', '4C4C4544-0051-3510-8052-B4C04F4A5931'],
    ['on both', 'Defaultstring', 'To be filled by O.E.M.'],
  ])('ignores a placeholder serial %s', async (_, first, second) => {
    const older = await sync(host('ep-1'));
    const newer = await sync(host('ep-2'));
    // Stored as reported, before placeholders were dropped on the way in.
    await storeHardwareUuid(older, first);
    await storeHardwareUuid(newer, second);

    await push([pushed('xtm-1', ['ep-1', 'ep-2'])]);

    expect(await assetIds()).toEqual([older]);
  });

  it.each([['in one order', false], ['in the other', true]])('refuses to fold when two pushed assets name one record, %s', async (_, reversed) => {
    await sync(host('ep-1'));
    await sync(host('ep-2'));
    await sync(host('ep-3'));
    const batch = [pushed('xtm-1', ['ep-1', 'ep-2']), pushed('xtm-2', ['ep-2', 'ep-3'])];

    expect(await refusalsOf(reversed ? batch.reverse() : batch)).toEqual(['named_by_another_push', 'named_by_another_push']);

    expect(await assetIds()).toHaveLength(3);
  });

  it('refuses a late push naming a record that belongs to another pushed asset since', async () => {
    const first = await sync(host('ep-1'));
    const second = await sync(host('ep-2'));
    await push([pushed('xtm-1', ['ep-1']), pushed('xtm-2', ['ep-2'])]);

    expect(await refusalsOf([pushed('xtm-1', ['ep-1', 'ep-2'])])).toEqual(['holds_another_pushed_asset']);

    expect(await assetIds()).toEqual([first, second].sort());
    expect(await recordsOf(second)).toEqual(['ep-2', 'xtm_one:xtm-2']);
  });

  it('moves the findings of the folded asset with their sources, and a later withdrawal closes them', async () => {
    const older = await sync(host('ep-1'));
    const newer = await sync(host('ep-2'));
    await push([pushed('xtm-1', ['ep-2'])]);
    await pushFinding(finding());
    const [before] = await findings();
    expect(before).toMatchObject({ assetId: newer, state: 'applicable' });

    await push([pushed('xtm-1', ['ep-1', 'ep-2'])]);

    expect(await findings()).toEqual([{ id: before.id, assetId: older, state: 'applicable' }]);
    expect(await withdrawFinding()).toEqual({ withdrawn: 1, closed: 1 });
    expect(await findings()).toEqual([{ id: before.id, assetId: older, state: 'dismissed' }]);
  });

  it('keeps a finding withdrawn before the fold closed', async () => {
    const older = await sync(host('ep-1'));
    await sync(host('ep-2'));
    await push([pushed('xtm-1', ['ep-2'])]);
    await pushFinding(finding());
    expect(await withdrawFinding()).toEqual({ withdrawn: 1, closed: 1 });

    await push([pushed('xtm-1', ['ep-1', 'ep-2'])]);

    expect(await findings()).toEqual([expect.objectContaining({ assetId: older, state: 'dismissed' })]);
    expect(await withdrawFinding()).toEqual({ withdrawn: 0, closed: 0 });
  });

  it('keeps a CVE open when the survivor held it fixed and the folded asset open', async () => {
    const older = await sync(host('ep-1'));
    const newer = await sync(host('ep-2'));
    await push([pushed('xtm-1', ['ep-1'])]);
    await pushFinding(finding({ status: 'fixed' }));
    const [cveRow] = await db.select({ id: cve.id }).from(cve).where(and(eq(cve.tenantId, tenantId), eq(cve.cveId, CVE_ID)));
    await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertEvidence([{
      id: uuidv7(), evaluatedAt: new Date(), supportingAssetId: newer, cveId: cveRow.id, mitreTechniqueId: null, expectationType: null,
      isExposed: true, connectorId: openaevId, sourceFindingId: `ep-2:${CVE_ID}`, scope: 'ep-2',
    }]);
    expect((await findings()).map(({ assetId, state }) => ({ assetId, state })).sort((a, b) => a.state.localeCompare(b.state)))
      .toEqual([{ assetId: newer, state: 'applicable' }, { assetId: older, state: 'dismissed' }]);

    await push([pushed('xtm-1', ['ep-1', 'ep-2'])]);

    const after = await findings();
    expect(after).toEqual([expect.objectContaining({ assetId: older, state: 'applicable' })]);
    expect(await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources).where(eq(assetEvidenceSources.assetEvidenceId, after[0].id))).toHaveLength(2);
  });

  it('keeps what a person set on the folded asset when the survivor has none, and the survivor\'s own value otherwise', async () => {
    const older = await sync(host('ep-1'));
    const newer = await sync(host('ep-2'));
    const admin = services.withOrigin(adminOrigin).supportingAssets;
    await admin.updateSupportingAsset(older, { criticality: 'medium' });
    await admin.updateSupportingAsset(newer, { criticality: 'low', description: 'Kept by hand', ownerId: userId });

    await push([pushed('xtm-1', ['ep-1', 'ep-2'])]);

    const [asset] = await db.select({
      id: supportingAssets.id, criticality: supportingAssets.criticality, description: supportingAssets.description,
      ownerId: supportingAssets.ownerId, ownerSource: supportingAssets.ownerSource,
    }).from(supportingAssets).where(eq(supportingAssets.tenantId, tenantId));
    expect(asset).toEqual({ id: older, criticality: 'medium', description: 'Kept by hand', ownerId: userId, ownerSource: 'manual' });
  });

  it('folds three assets of which two hold the same hand-set attribute', async () => {
    const older = await sync(host('ep-1'));
    const second = await sync(host('ep-2'));
    const third = await sync(host('ep-3'));
    const admin = services.withOrigin(adminOrigin).supportingAssets;
    await admin.updateSupportingAsset(second, { description: 'From the second' });
    await admin.updateSupportingAsset(third, { description: 'From the third' });

    await push([pushed('xtm-1', ['ep-1', 'ep-2', 'ep-3'])]);

    expect(await assetIds()).toEqual([older]);
    expect(await db.select({ value: supportingAssetManualValues.value }).from(supportingAssetManualValues)
      .where(eq(supportingAssetManualValues.supportingAssetId, older))).toEqual([{ value: 'From the second' }]);
  });
});
