import type { EventOrigin } from '@app/module';
import { assetEvidence, controlCapabilities, crqIndicatorsRepository, findingDefinitions, findingScores, TLS_PQC_CHECK_KINDS } from '@app/module';
import type { OpenaevInjectDetail, OpenaevInjectFinding } from '@app/back/src/features/openaev-sync/openaev-tls-pqc';
import type { OpenaevTlsPqcClient } from '@app/back/src/features/openaev-sync/openaev-tls-pqc-client';
import { openaevLinker } from '@app/back/src/features/openaev-sync/openaev-mapping-utils';
import { syncTlsPqcChecks } from '@app/back/src/features/openaev-sync/openaev-tls-pqc-phase';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { tlsPqcCheckRef } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const page = <T>(content: Array<T>) => ({ content, last: true, totalElements: content.length, totalPages: 1, number: 0, size: 100 });

/** One OpenAEV tenant holding finished `tls-pqc` atomic testings, each with its findings. */
const fakeOpenaev = (checks: Array<{ inject: OpenaevInjectDetail, findings: Array<OpenaevInjectFinding> }>): OpenaevTlsPqcClient => ({
  searchAtomicTestings: () => Promise.resolve(page(checks.map(({ inject }) => ({ inject_id: inject.inject_id, inject_type: 'openaev_tls_pqc', inject_updated_at: new Date().toISOString() })))),
  searchFinishedSimulations: () => Promise.resolve(page([])),
  searchSimulationInjects: () => Promise.resolve(page([])),
  getSimulation: (_tenantId: string, simulationId: string) => Promise.resolve({ exercise_id: simulationId, exercise_name: null }),
  getInject: (_tenantId: string, injectId: string) => Promise.resolve(checks.find(({ inject }) => inject.inject_id === injectId)!.inject),
  injectExists: (_tenantId: string, injectId: string) => Promise.resolve(checks.some(({ inject }) => inject.inject_id === injectId)),
  searchInjectFindings: (_tenantId: string, injectId: string) => Promise.resolve(page(checks.find(({ inject }) => inject.inject_id === injectId)!.findings)),
  getAssetExecutionTraces: () => Promise.resolve([]),
  getInjectStatusAllTraces: () => Promise.resolve({}),
  listAssetGroups: () => Promise.resolve([]),
});

const check = (injectId: string, finishedAt: Date, assetIds: Array<string>, findings: Array<OpenaevInjectFinding>) => ({
  inject: {
    inject_id: injectId,
    inject_exercise: null,
    inject_injector_contract: { injector_contract_injector_type: 'openaev_tls_pqc' },
    inject_status: { status_name: 'SUCCESS', tracking_end_date: finishedAt.toISOString() },
    inject_assets: assetIds,
    inject_asset_groups: [],
  },
  findings,
});

const finding = (value: string, assetIds: Array<string>): OpenaevInjectFinding => ({
  finding_id: uuidv7(),
  finding_type: 'vulnerability',
  finding_value: value,
  finding_assets: assetIds.map((assetId) => ({ asset_id: assetId })),
});

const NO_TLS13 = 'portal.example:443: TLS 1.3 not supported [no TLS 1.3]';
const WEAK_CERTIFICATE = 'portal.example:443: certificate \'CN=portal\' is weak: signed with sha1WithRSAEncryption';
const CA_ON_P256 = 'portal.example:443: CA certificate \'WE2\' uses an ECDSA P-256 key, distrusted by Chrome from 2027-03-15 [CA on P-256]';
const SHORT_KEY = 'portal.example:443: certificate \'CN=portal\' key RSA 2048 bits is below the RSA 3072 transition floor';
const REWORDED = 'portal.example:443: hybrid key agreement missing';
const NO_HYBRID = 'portal.example:443: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group x25519): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]';

/** The kind a finding reads as: a check by its folded name, a line no check names by its kind. */
const kindOf = (item: { misconfigurationKind: string | null, checkName: string | null }): string | null => item.misconfigurationKind
  ?? TLS_PQC_CHECK_KINDS.find((kind) => JSON.stringify(tlsPqcCheckRef(kind)) === JSON.stringify({ checkName: item.checkName }))
  ?? null;

describe('OpenAEV tls-pqc misconfigurations', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let assetId: string;
  let tenantId: string;

  const sync = async (client: OpenaevTlsPqcClient, assetIdMap: Map<string, string> = new Map([['oaev-portal', assetId]])) =>
    syncTlsPqcChecks({
      client,
      svc: services.withOrigin(connectorOrigin),
      connectorId,
      openaevTenantId: 'oaev-tenant',
      linkTo: openaevLinker('https://openaev.test', 'oaev-tenant'),
      assetIdMap,
      ensureInventory: () => Promise.resolve(null),
      signal: new AbortController().signal,
      now: () => new Date(),
    });

  const list = async (params: { type?: 'misconfiguration' | 'vulnerability' | 'compliance_check' | null, state?: 'applicable' | 'dismissed' | null } = {}) =>
    services.withOrigin(adminOrigin).findingScore.listScoredFindings({
      page: 1, limit: 50, state: params.state === undefined ? null : params.state, source: null, type: params.type ?? null, search: null, mappedToOrganizationId: null, sortBy: 'name', sortDesc: false,
    });

  const assetFindings = async () => (await services.withOrigin(adminOrigin).findingScore.listAssetFindings({
    supportingAssetId: assetId, page: 1, limit: 50, state: null, mitreTechniqueExternalId: null, expectationType: null, search: null, sortBy: 'name', sortDesc: false,
  })).items;

  const misconfiguredAssetCounts = async () => crqIndicatorsRepository.findMisconfiguredAssetCounts(
    repositoryContextOf(db, adminOrigin),
    tenantId,
    { mode: 'open' },
    null,
  );

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await services.withOrigin(adminOrigin).integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
    assetId = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
      id: assetId, name: 'portal', description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host',
    });
  });

  it('imports a finding on a known asset as a misconfiguration with its defect, check and date, the port as metadata of its observation', async () => {
    const finishedAt = new Date(Date.now() - 3_600_000);
    await sync(fakeOpenaev([check('inject-1', finishedAt, ['oaev-portal'], [finding(NO_TLS13, ['oaev-portal'])])]));

    const { items } = await list();
    expect(items).toEqual([expect.objectContaining({
      supportingAssetId: assetId,
      currentState: 'applicable',
      cveId: null,
      mitreTechniqueExternalId: null,
      misconfigurationCheck: null,
      misconfigurationKind: null,
      checkName: 'tls 1.3 supported',
      score: null,
      sources: ['openaev'],
      lastEvaluatedAt: finishedAt,
    })]);
    const detail = await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(items[0].evidenceId);
    expect(detail).toMatchObject({ misconfigurationKind: null, misconfigurationCheck: null, checkName: 'tls 1.3 supported', assetCategoryId: 'host' });
    expect(detail!.sources[0].link).toContain('inject-1');
    expect(detail!.sources[0].reason).toBe('portal.example:443: TLS 1.3 not supported');
    const observed = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(items[0].evidenceId);
    expect(observed?.observations.map(({ metadata }) => metadata)).toEqual([[{ label: 'Port', value: '443', type: 'number' }]]);
  });

  it('skips a finding on an asset OpenCRQ does not know and one on a target with no asset', async () => {
    await sync(fakeOpenaev([check('inject-1', new Date(Date.now() - 3_600_000), ['oaev-unknown'], [
      finding(NO_TLS13, ['oaev-unknown']),
      finding(NO_TLS13, []),
    ])]));

    expect((await list()).total).toBe(0);
  });

  it('creates no duplicate when the same results are synced twice', async () => {
    const openaev = fakeOpenaev([check('inject-1', new Date(Date.now() - 3_600_000), ['oaev-portal'], [finding(NO_TLS13, ['oaev-portal']), finding(NO_HYBRID, ['oaev-portal'])])]);

    await sync(openaev);
    await sync(openaev);

    const { items } = await list();
    expect(items.map(kindOf).sort()).toEqual(['no_hybrid_key_exchange', 'no_tls13']);
    const detail = await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(items[0].evidenceId);
    expect(detail!.sources).toHaveLength(1);
  });

  it('closes a misconfiguration the latest finished check on its asset no longer reports', async () => {
    await sync(fakeOpenaev([check('inject-1', new Date(Date.now() - 7_200_000), ['oaev-portal'], [finding(NO_TLS13, ['oaev-portal']), finding(NO_HYBRID, ['oaev-portal'])])]));

    await sync(fakeOpenaev([check('inject-2', new Date(Date.now() - 3_600_000), ['oaev-portal'], [finding(NO_HYBRID, ['oaev-portal'])])]));

    const { items } = await list();
    expect(items.map((item) => [kindOf(item), item.currentState]).sort()).toEqual([
      ['no_hybrid_key_exchange', 'applicable'],
      ['no_tls13', 'dismissed'],
    ]);
    expect(items.find((item) => kindOf(item) === 'no_tls13')?.stateOrigin).toBe('no_longer_reported');
  });

  it('closes every misconfiguration of an asset whose latest check found nothing', async () => {
    await sync(fakeOpenaev([check('inject-1', new Date(Date.now() - 7_200_000), ['oaev-portal'], [finding(NO_TLS13, ['oaev-portal'])])]));

    await sync(fakeOpenaev([check('inject-2', new Date(Date.now() - 3_600_000), ['oaev-portal'], [])]));

    expect((await list({ state: 'applicable' })).total).toBe(0);
  });

  it('filters the findings list on the expectation type, which a tls-pqc check is', async () => {
    await sync(fakeOpenaev([check('inject-1', new Date(Date.now() - 3_600_000), ['oaev-portal'], [finding(NO_TLS13, ['oaev-portal'])])]));

    expect((await list({ type: 'compliance_check' })).total).toBe(1);
    expect((await list({ type: 'misconfiguration' })).total).toBe(0);
    expect((await list({ type: 'vulnerability' })).total).toBe(0);
  });

  it('counts a key below the transition floor against the layer every check measures, and a weak certificate against data in transit encryption too', async () => {
    const [{ id: ditId }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT'));
    const [{ id: layerId }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT-PQC'));
    await sync(fakeOpenaev([check('inject-1', new Date(Date.now() - 7_200_000), ['oaev-portal'], [finding(SHORT_KEY, ['oaev-portal']), finding(CA_ON_P256, ['oaev-portal'])])]));

    expect(await misconfiguredAssetCounts()).toEqual([{ capabilityId: layerId, categoryId: 'host', assets: 1 }]);
    expect(Object.fromEntries((await assetFindings()).map((item) => [kindOf(item), item.misconfigurationCounted])))
      .toEqual({ ca_on_p256: true, key_below_transition_floor: true });

    await sync(fakeOpenaev([check('inject-2', new Date(Date.now() - 3_600_000), ['oaev-portal'], [finding(WEAK_CERTIFICATE, ['oaev-portal'])])]));

    expect((await assetFindings()).filter((item) => item.currentState === 'applicable').map(kindOf)).toEqual(['weak_certificate']);
    expect(await misconfiguredAssetCounts()).toEqual(expect.arrayContaining([
      { capabilityId: ditId, categoryId: 'host', assets: 1 },
      { capabilityId: layerId, categoryId: 'host', assets: 1 },
    ]));
  });

  it('counts no TLS 1.3 against the post-quantum key exchange layer, never against data in transit encryption', async () => {
    const [{ id: layerId }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT-PQC'));
    await sync(fakeOpenaev([check('inject-1', new Date(Date.now() - 3_600_000), ['oaev-portal'], [finding(NO_TLS13, ['oaev-portal'])])]));

    expect(await misconfiguredAssetCounts()).toEqual([{ capabilityId: layerId, categoryId: 'host', assets: 1 }]);
  });

  it('lists a line it does not recognise in the asset\'s findings with its text and no effect on the engine', async () => {
    await sync(fakeOpenaev([check('inject-1', new Date(Date.now() - 7_200_000), ['oaev-portal'], [finding(REWORDED, ['oaev-portal']), finding(NO_TLS13, ['oaev-portal'])])]));

    const items = await assetFindings();
    expect(items.map((item) => ({
      misconfigurationKind: kindOf(item), misconfigurationCounted: item.misconfigurationCounted, misconfigurationLine: item.misconfigurationLine, currentState: item.currentState,
    }))).toEqual(expect.arrayContaining([
      { misconfigurationKind: 'unrecognised_line', misconfigurationCounted: false, misconfigurationLine: REWORDED, currentState: 'applicable' },
      { misconfigurationKind: 'no_tls13', misconfigurationCounted: true, misconfigurationLine: null, currentState: 'applicable' },
    ]));
    expect(items).toHaveLength(2);

    await sync(fakeOpenaev([check('inject-2', new Date(Date.now() - 3_600_000), ['oaev-portal'], [finding(NO_TLS13, ['oaev-portal'])])]));
    expect((await assetFindings()).find((item) => kindOf(item) === 'unrecognised_line')).toMatchObject({ currentState: 'dismissed', stateOrigin: 'no_longer_reported' });
  });

  it('says a check has no effect on the engine once a person removed every control the connector declares for it', async () => {
    await sync(fakeOpenaev([check('inject-1', new Date(Date.now() - 3_600_000), ['oaev-portal'], [
      finding(WEAK_CERTIFICATE, ['oaev-portal']),
      finding('portal.example:993: TLS handshake failed (no answer) [handshake failed]', ['oaev-portal']),
    ])]));
    const countedOf = async () => Object.fromEntries((await assetFindings()).map((item) => [kindOf(item), item.misconfigurationCounted]));
    expect(await countedOf()).toEqual({ weak_certificate: true });

    const [{ id: definitionId }] = await db.select({ id: findingDefinitions.id }).from(findingDefinitions)
      .where(and(eq(findingDefinitions.tenantId, tenantId), eq(findingDefinitions.identifier, 'certificate not weak')));
    const remove = async (externalId: string) => {
      const [{ id: capabilityId }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, externalId));
      await services.withOrigin(adminOrigin).controlPoints.removeMappingValue({ definitionId, capabilityId, techniqueExternalId: null });
    };
    await remove('DIT');
    expect(await countedOf()).toEqual({ weak_certificate: true });
    await remove('DIT-PQC');

    expect(await countedOf()).toEqual({ weak_certificate: false });
    expect(await misconfiguredAssetCounts()).toEqual([]);
  });

  it('gives a misconfiguration no finding score and leaves the asset posture alone', async () => {
    await sync(fakeOpenaev([check('inject-1', new Date(Date.now() - 3_600_000), ['oaev-portal'], [finding(NO_TLS13, ['oaev-portal'])])]));

    await services.withOrigin(adminOrigin).findingScore.recomputeFindingScores();

    const [evidence] = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId));
    expect(await db.select().from(findingScores).where(eq(findingScores.assetEvidenceId, evidence.id))).toEqual([]);
    expect(await services.withOrigin(adminOrigin).findingScore.getAssetPosture(assetId)).toBeNull();
  });
});
