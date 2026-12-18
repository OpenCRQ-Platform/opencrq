import type { ConnectorAssetInput, EventOrigin, ObservationMessage } from '@app/module';
import { assetEvidence, assetEvidenceSources, findingSourceAssetPairings, OBSERVATION_MESSAGE_VERSION, schema, supportingAssetSources } from '@app/module';
import { asc, count, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { fastify } from 'fastify';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createObservationsRouteDeps } from '@app/back/src/features/observations-api/observations-deps';
import { OBSERVATIONS_PATH, registerObservationsRoutes } from '@app/back/src/features/observations-api/observations-routes';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db, pool } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const CVE_ID = 'CVE-2026-79911';

const answersSchema = z.object({ answers: z.array(z.record(z.string(), z.unknown())) });

type Asset = ObservationMessage['asset'];

describe('An external connector naming an asset by what it knows (HTTP)', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let server: ReturnType<typeof fastify>;
  let queries = 0;

  const admin = () => services.withOrigin(adminOrigin);

  const connectorIds = new Map<string, string>();
  const sync = async (source: 'openaev' | 'microsoft_graph', assets: Array<Omit<ConnectorAssetInput, 'connectorId' | 'source'>>, origin: { adminOrigin: EventOrigin, tenantId: string } = { adminOrigin, tenantId }) => {
    const key = `${origin.tenantId}:${source}`;
    let connectorId = connectorIds.get(key);
    const serviceAccountId = uuidv7();
    if (connectorId === undefined) {
      await services.withOrigin(origin.adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: `${source} bot` });
      await services.withOrigin(origin.adminOrigin).integrationSettings.configureIntegration(source, serviceAccountId);
      connectorId = (await services.withOrigin(origin.adminOrigin).integrationSettings.getConnectorId(source))!;
      connectorIds.set(key, connectorId);
    }
    return services.withOrigin({ type: 'connector', serviceAccountId, tenantId: origin.tenantId })
      .supportingAssets.bulkUpsertAssets(assets.map((asset) => ({ ...asset, connectorId: connectorId, source })));
  };

  const host = (sourceAssetId: string, properties: Partial<Extract<NonNullable<ConnectorAssetInput['properties']>, { family: 'machine' }>>, markingRefs?: Array<string>) => ({
    sourceAssetId, categoryId: 'host' as const, name: sourceAssetId, properties: { family: 'machine' as const, ...properties }, ...(markingRefs ? { markingRefs } : {}),
  });

  const register = (sourceType: string, closesItself = true) => admin().findingSources.registerOutsideSource({ sourceType, closesItself });

  const post = async (token: string, body: unknown) => {
    const res = await server.inject({
      method: 'POST',
      url: OBSERVATIONS_PATH,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      payload: JSON.stringify(body),
    });
    return answersSchema.parse(res.json()).answers;
  };

  const message = (id: string, asset: Asset, overrides: Partial<ObservationMessage> = {}): ObservationMessage => ({
    version: OBSERVATION_MESSAGE_VERSION, id, observedAt: new Date(), asset, kind: 'vulnerability', subject: { code: CVE_ID }, ...overrides,
  });

  const findingsOn = (assetId: string) => db
    .select({ source: assetEvidenceSources.source, sourceFindingId: assetEvidenceSources.sourceFindingId, status: assetEvidenceSources.status })
    .from(assetEvidenceSources)
    .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceSources.assetEvidenceId))
    .where(eq(assetEvidence.supportingAssetId, assetId))
    .orderBy(asc(assetEvidenceSources.source), asc(assetEvidenceSources.sourceFindingId));

  const findingCount = async () => (await db.select({ value: count() }).from(assetEvidence))[0].value;

  beforeEach(async () => {
    await truncateAllTables(db);
    connectorIds.clear();
    ({ origin: adminOrigin, tenantId } = await createTenantWithAdmin(services));
    server = fastify();
    const counted = drizzle(pool, { schema, logger: { logQuery: () => {
      queries++; 
    } } });
    registerObservationsRoutes(server, createObservationsRouteDeps(counted, () => undefined));
  });

  it('lands a message on the one asset its hints match, then a later message with the same id and no hint on the same asset', async () => {
    const ids = await sync('openaev', [host('oaev-1', { hostname: 'dmz-web-01.corp.example' }), host('oaev-2', { hostname: 'dmz-db-01.corp.example' })]);
    const { id: registrationId, plainToken } = await register('acme');

    const first = await post(plainToken, { messages: [message('m-1', { sourceAssetId: 'scan-17', hints: { fqdn: 'dmz-web-01.corp.example' } })] });
    const later = await post(plainToken, { messages: [message('m-2', { sourceAssetId: 'scan-17' }, { subject: { code: 'CVE-2026-79912' } })] });

    expect([first, later]).toEqual([[{ id: 'm-1', outcome: 'accepted' }], [{ id: 'm-2', outcome: 'accepted' }]]);
    expect(await findingsOn(ids.get('oaev-1')!)).toEqual([
      { source: 'acme', sourceFindingId: 'acme:m-1', status: 'open' },
      { source: 'acme', sourceFindingId: 'acme:m-2', status: 'open' },
    ]);
    expect(await db.select({ registrationId: findingSourceAssetPairings.registrationId, sourceAssetId: findingSourceAssetPairings.sourceAssetId, assetId: findingSourceAssetPairings.supportingAssetId })
      .from(findingSourceAssetPairings)).toEqual([{ registrationId, sourceAssetId: 'scan-17', assetId: ids.get('oaev-1') }]);
  });

  it('resolves a fully qualified host name, an FQDN or a cloud id alone, case and a trailing dot ignored', async () => {
    const ids = await sync('openaev', [
      host('oaev-1', { hostname: 'web-01.corp.example' }),
      host('oaev-2', { hostname: 'pay.corp.example.' }),
      host('oaev-3', { hostname: 'vm-host', cloudVmId: 'i-0abc123', cloudResourceId: '/subscriptions/1/vm' }),
      host('oaev-4', { hostname: 'arm-host', cloudResourceId: '/subscriptions/2/vm' }),
    ]);
    const { plainToken } = await register('acme');

    const answers = await post(plainToken, { messages: [
      message('m-1', { sourceAssetId: 'a', hints: { hostname: 'WEB-01.corp.example.' } }),
      message('m-2', { sourceAssetId: 'b', hints: { fqdn: 'PAY.corp.example' } }),
      message('m-3', { sourceAssetId: 'c', hints: { cloudId: 'i-0abc123' } }),
      message('m-4', { sourceAssetId: 'd', hints: { cloudId: '/subscriptions/2/vm' } }),
    ] });

    expect(answers.map((answer) => answer.outcome)).toEqual(['accepted', 'accepted', 'accepted', 'accepted']);
    for (const [source, assetKey] of [['m-1', 'oaev-1'], ['m-2', 'oaev-2'], ['m-3', 'oaev-3'], ['m-4', 'oaev-4']]) {
      expect((await findingsOn(ids.get(assetKey)!)).map((row) => row.sourceFindingId)).toEqual([`acme:${source}`]);
    }
  });

  it('resolves every other identifier the matcher reads off a connector', async () => {
    const machines = await sync('openaev', [
      host('oaev-hw', { hardwareUuid: 'hw-1' }),
      host('oaev-dev', { directoryDeviceId: 'dev-1' }),
      host('oaev-mac', { macAddresses: ['aa:bb:cc:dd:ee:01'] }),
      host('oaev-mde', { agentExternalReference: 'mde-1', agentExecutorType: 'openaev_mde' }),
      { sourceAssetId: 'oaev-llm', categoryId: 'ai_target', name: 'llm', properties: { family: 'ai_target', endpointUrl: 'https://llm.corp.example/v1' } },
    ]);
    const identities = await sync('microsoft_graph', [
      { sourceAssetId: 'obj-1', categoryId: 'identity', name: 'alice', properties: { family: 'identity', directoryObjectId: 'obj-1' } },
      { sourceAssetId: 'obj-2', categoryId: 'identity', name: 'bob', properties: { family: 'identity', directoryObjectId: 'obj-2', onPremSid: 'S-1-5-21-1-2-3-1001' } },
    ]);
    const { plainToken } = await register('acme');

    const answers = await post(plainToken, { messages: [
      message('m-hw', { sourceAssetId: 'hw', hints: { hardwareUuid: 'hw-1' } }),
      message('m-dev', { sourceAssetId: 'dev', hints: { directoryDeviceId: 'dev-1' } }),
      message('m-mac', { sourceAssetId: 'mac', hints: { macAddresses: ['AA-BB-CC-DD-EE-01'] } }),
      message('m-mde', { sourceAssetId: 'mde', hints: { defenderMachineId: 'mde-1' } }),
      message('m-llm', { sourceAssetId: 'llm', hints: { endpointUrl: 'https://LLM.corp.example/v1/' } }),
      message('m-obj', { sourceAssetId: 'obj', hints: { directoryObjectId: 'obj-1' } }),
      message('m-sid', { sourceAssetId: 'sid', hints: { sid: 's-1-5-21-1-2-3-1001' } }),
    ] });

    expect(answers.map((answer) => `${String(answer.id)}:${String(answer.outcome)}`)).toEqual(['m-hw', 'm-dev', 'm-mac', 'm-mde', 'm-llm', 'm-obj', 'm-sid'].map((id) => `${id}:accepted`));
    const landed = async (assetId: string | undefined) => (await findingsOn(assetId!)).map((row) => row.sourceFindingId);
    expect(await landed(machines.get('oaev-hw'))).toEqual(['acme:m-hw']);
    expect(await landed(machines.get('oaev-dev'))).toEqual(['acme:m-dev']);
    expect(await landed(machines.get('oaev-mac'))).toEqual(['acme:m-mac']);
    expect(await landed(machines.get('oaev-mde'))).toEqual(['acme:m-mde']);
    expect(await landed(machines.get('oaev-llm'))).toEqual(['acme:m-llm']);
    expect(await landed(identities.get('obj-1'))).toEqual(['acme:m-obj']);
    expect(await landed(identities.get('obj-2'))).toEqual(['acme:m-sid']);
  });

  it('writes nothing when the hints match several assets, none, or are too weak to name one, and keeps what was sent for the connector\'s page', async () => {
    await sync('openaev', [host('oaev-1', { hostname: 'web.corp.example', hardwareUuid: 'hw-a' }), host('oaev-2', { hostname: 'web.corp.example', hardwareUuid: 'hw-b' }), host('oaev-3', { hostname: 'ubuntu' })]);
    const { id, plainToken } = await register('acme');

    const answers = await post(plainToken, { messages: [
      message('m-1', { sourceAssetId: 'scan-1', hints: { fqdn: 'web.corp.example' } }),
      message('m-2', { sourceAssetId: 'scan-2', hints: { hostname: 'db', macAddresses: ['aa:bb:cc:dd:ee:09'] } }),
      message('m-3', { sourceAssetId: 'scan-3' }),
      message('m-4', { sourceAssetId: 'scan-4', hints: { hostname: 'ubuntu' } }),
    ] });

    expect(answers).toEqual([
      { id: 'm-1', outcome: 'asset_unknown', detail: 'several_assets_match' },
      { id: 'm-2', outcome: 'asset_unknown' },
      { id: 'm-3', outcome: 'asset_unknown' },
      { id: 'm-4', outcome: 'asset_unknown', detail: 'hints_too_weak' },
    ]);
    expect(await findingCount()).toBe(0);
    expect(await db.select().from(findingSourceAssetPairings)).toEqual([]);
    const rows = (await admin().findingSources.listUnappliedMessages(id, 'asset_unknown', new Date())).rows
      .map(({ messageId, reason, sourceAssetId, hints }) => ({ messageId, reason, sourceAssetId, hints }));
    expect(rows).toEqual(expect.arrayContaining([
      { messageId: 'm-1', reason: 'several_assets_match', sourceAssetId: 'scan-1', hints: 'fqdn=web.corp.example' },
      { messageId: 'm-4', reason: 'hints_too_weak', sourceAssetId: 'scan-4', hints: 'hostname=ubuntu' },
      { messageId: 'm-2', reason: null, sourceAssetId: 'scan-2', hints: 'hostname=db, macAddresses=aa:bb:cc:dd:ee:09' },
      { messageId: 'm-3', reason: null, sourceAssetId: 'scan-3', hints: null },
    ]));
  });

  it('answers several when two hints name two assets, never the asset the stronger names', async () => {
    await sync('openaev', [host('oaev-1', { hostname: 'web.corp.example' }), host('oaev-2', { hostname: 'db.corp.example', hardwareUuid: 'hw-2' })]);
    const { plainToken } = await register('acme');

    const answers = await post(plainToken, { messages: [message('m-1', { sourceAssetId: 'scan-1', hints: { fqdn: 'web.corp.example', hardwareUuid: 'hw-2' } })] });

    expect(answers).toEqual([{ id: 'm-1', outcome: 'asset_unknown', detail: 'several_assets_match' }]);
    expect(await db.select().from(findingSourceAssetPairings)).toEqual([]);
  });

  it('pairs nothing for a message whose asset matched but whose subject the tenant cannot file, and tells it apart on the connector\'s page', async () => {
    await sync('openaev', [host('oaev-1', { hostname: 'web.corp.example' })]);
    const { id, plainToken } = await register('acme');

    const answers = await post(plainToken, { messages: [message('m-1', { sourceAssetId: 'scan-1', hints: { fqdn: 'web.corp.example' } }, {
      kind: 'attack_simulation', result: 'fail', subject: { code: 'T9999' }, test: { function: 'prevent', technique: 'T9999' },
    })] });

    expect(answers).toEqual([{ id: 'm-1', outcome: 'asset_unknown' }]);
    expect(await db.select().from(findingSourceAssetPairings)).toEqual([]);
    const rows = (await admin().findingSources.listUnappliedMessages(id, 'asset_unknown', new Date())).rows.map(({ messageId, reason }) => ({ messageId, reason }));
    expect(rows).toEqual([{ messageId: 'm-1', reason: 'subject_unknown' }]);
  });

  it('refuses a source asset id longer than its pairing can key, counted in bytes', async () => {
    await sync('openaev', [host('oaev-1', { hostname: 'web.corp.example' })]);
    const { plainToken } = await register('acme');

    const answers = await post(plainToken, { messages: [
      message('m-1', { sourceAssetId: 'é'.repeat(1024), hints: { fqdn: 'web.corp.example' } }),
      message('m-2', { sourceAssetId: 'é'.repeat(1025), hints: { fqdn: 'web.corp.example' } }),
    ] });

    expect(answers).toEqual([{ id: 'm-1', outcome: 'accepted' }, { id: 'm-2', outcome: 'refused', reason: 'invalid_message' }]);
  });

  it('answers two calls pairing one id with two assets at once with the asset that won, and two calls pairing ids in opposite orders', async () => {
    const ids = await sync('openaev', [host('oaev-1', { hostname: 'first.corp.example' }), host('oaev-2', { hostname: 'second.corp.example' })]);
    const { plainToken } = await register('acme');

    const raced = await Promise.all([
      post(plainToken, { messages: [message('m-1', { sourceAssetId: 'scan-1', hints: { fqdn: 'first.corp.example' } })] }),
      post(plainToken, { messages: [message('m-2', { sourceAssetId: 'scan-1', hints: { fqdn: 'second.corp.example' } })] }),
    ]);
    const crossed = await Promise.all([
      post(plainToken, { messages: [message('m-3', { sourceAssetId: 'a', hints: { fqdn: 'first.corp.example' } }), message('m-4', { sourceAssetId: 'b', hints: { fqdn: 'second.corp.example' } })] }),
      post(plainToken, { messages: [message('m-5', { sourceAssetId: 'b', hints: { fqdn: 'second.corp.example' } }), message('m-6', { sourceAssetId: 'a', hints: { fqdn: 'first.corp.example' } })] }),
    ]);

    expect([...raced, ...crossed].flat().map((answer) => answer.outcome)).toEqual(['accepted', 'accepted', 'accepted', 'accepted', 'accepted', 'accepted']);
    const [winner] = await db.select({ assetId: findingSourceAssetPairings.supportingAssetId }).from(findingSourceAssetPairings).where(eq(findingSourceAssetPairings.sourceAssetId, 'scan-1'));
    expect((await findingsOn(winner.assetId)).map((row) => row.sourceFindingId)).toEqual(expect.arrayContaining(['acme:m-1', 'acme:m-2']));
    expect((await findingsOn(ids.get('oaev-1')!)).map((row) => row.sourceFindingId)).toEqual(expect.arrayContaining(['acme:m-3', 'acme:m-6']));
    expect((await findingsOn(ids.get('oaev-2')!)).map((row) => row.sourceFindingId)).toEqual(expect.arrayContaining(['acme:m-4', 'acme:m-5']));
  });

  it('keeps a pairing on the survivor of a merge, and forgets it with its asset', async () => {
    const ids = await sync('openaev', [
      { sourceAssetId: 'oaev-web', categoryId: 'web_application', name: 'kibana.corp.example' },
      host('oaev-2', { hostname: 'files.corp.example' }),
    ]);
    const duplicateId = uuidv7();
    await admin().supportingAssets.createSupportingAsset({ id: duplicateId, name: 'kibana.corp.example', categoryId: 'web_application', exposure: 'unknown' });
    await db.insert(supportingAssetSources).values({
      id: uuidv7(), supportingAssetId: duplicateId, tenantId, connectorId: null, origin: 'xtm_one', sourceAssetId: 'xtm_one:web-1',
      reportedName: 'kibana.corp.example', reportedCategoryId: 'web_application', reportedExposure: 'unknown', reportedCriticality: 'unknown',
    });
    const { id: registrationId, plainToken } = await register('acme');
    await db.insert(findingSourceAssetPairings).values([
      { id: uuidv7(), tenantId, registrationId, sourceAssetId: 'kibana', supportingAssetId: duplicateId },
      { id: uuidv7(), tenantId, registrationId, sourceAssetId: 'files', supportingAssetId: ids.get('oaev-2')! },
    ]);

    expect((await admin().supportingAssets.dedupeTenantAssets({ dryRun: false })).assetsMerged).toBe(1);
    await admin().supportingAssets.deleteSupportingAssets([ids.get('oaev-2')!]);
    const answers = await post(plainToken, { messages: [message('m-1', { sourceAssetId: 'kibana' }), message('m-2', { sourceAssetId: 'files' })] });

    expect(answers).toEqual([{ id: 'm-1', outcome: 'accepted' }, { id: 'm-2', outcome: 'asset_unknown' }]);
    expect(await db.select({ sourceAssetId: findingSourceAssetPairings.sourceAssetId, assetId: findingSourceAssetPairings.supportingAssetId }).from(findingSourceAssetPairings))
      .toEqual([{ sourceAssetId: 'kibana', assetId: ids.get('oaev-web') }]);
  });

  it('names an asset by its OpenCRQ id as before', async () => {
    const ids = await sync('openaev', [host('oaev-1', { hostname: 'web-01' })]);
    const { plainToken } = await register('acme');

    const answers = await post(plainToken, { messages: [message('m-1', { assetId: ids.get('oaev-1')! }), message('m-2', { assetId: uuidv7() })] });

    expect(answers).toEqual([{ id: 'm-1', outcome: 'accepted' }, { id: 'm-2', outcome: 'asset_unknown' }]);
    expect(await db.select().from(findingSourceAssetPairings)).toEqual([]);
  });

  it('never matches another tenant\'s asset, and answers it as it answers no match at all', async () => {
    const other = await createTenantWithAdmin(services);
    const otherIds = await sync('openaev', [host('oaev-1', { hostname: 'shared.corp.example' }), host('oaev-2', { hostname: 'shared.corp.example' }), host('oaev-3', { hostname: 'theirs.corp.example' })], { adminOrigin: other.origin, tenantId: other.tenantId });
    const { plainToken } = await register('acme');

    const answers = await post(plainToken, { messages: [
      message('m-1', { sourceAssetId: 'a', hints: { fqdn: 'shared.corp.example' } }),
      message('m-2', { sourceAssetId: 'b', hints: { fqdn: 'theirs.corp.example' } }),
      message('m-3', { assetId: otherIds.get('oaev-3')! }),
    ] });

    expect(answers).toEqual([
      { id: 'm-1', outcome: 'asset_unknown' },
      { id: 'm-2', outcome: 'asset_unknown' },
      { id: 'm-3', outcome: 'asset_unknown' },
    ]);
    expect(await findingCount()).toBe(0);
  });

  it('matches an asset whatever its markings, as the connectors OpenCRQ ships read them', async () => {
    const red = (await admin().markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === 'TLP:RED')!.stixId;
    const ids = await sync('openaev', [host('oaev-1', { hostname: 'vault.corp.example' }, [red])]);
    const { plainToken } = await register('acme');

    const answers = await post(plainToken, { messages: [message('m-1', { sourceAssetId: 'a', hints: { fqdn: 'vault.corp.example' } })] });

    expect(answers).toEqual([{ id: 'm-1', outcome: 'accepted' }]);
    expect((await findingsOn(ids.get('oaev-1')!)).map((row) => row.sourceFindingId)).toEqual(['acme:m-1']);
  });

  it('keeps a paired id on its asset when later hints match another, lists the connector on the asset, and forgets the pairing with the connector', async () => {
    const ids = await sync('openaev', [host('oaev-1', { hostname: 'first.corp.example' }), host('oaev-2', { hostname: 'second.corp.example' })]);
    const { id, plainToken } = await register('acme');
    const other = await register('beta');
    await post(plainToken, { messages: [message('m-1', { sourceAssetId: 'scan-1', hints: { fqdn: 'first.corp.example' } })] });
    await post(other.plainToken, { messages: [message('m-1', { sourceAssetId: 'scan-1', hints: { fqdn: 'second.corp.example' } })] });

    const moved = await post(plainToken, { messages: [message('m-2', { sourceAssetId: 'scan-1', hints: { fqdn: 'second.corp.example' } })] });

    expect(moved).toEqual([{ id: 'm-2', outcome: 'accepted' }]);
    expect((await findingsOn(ids.get('oaev-1')!)).map((row) => row.sourceFindingId)).toEqual(['acme:m-1', 'acme:m-2']);
    expect((await findingsOn(ids.get('oaev-2')!)).map((row) => row.sourceFindingId)).toEqual(['beta:m-1']);
    const asset = await admin().supportingAssets.getSupportingAsset(ids.get('oaev-1')!);
    expect(asset?.outsideSources.map(({ sourceType, sourceAssetId }) => ({ sourceType, sourceAssetId }))).toEqual([{ sourceType: 'acme', sourceAssetId: 'scan-1' }]);
    expect(asset?.sources.map((source) => source.source)).toEqual(['openaev']);

    await admin().findingSources.deleteOutsideSource(id);

    expect((await admin().supportingAssets.getSupportingAsset(ids.get('oaev-1')!))?.outsideSources).toEqual([]);
    expect((await findingsOn(ids.get('oaev-1')!)).map((row) => row.sourceFindingId)).toEqual(['acme:m-1', 'acme:m-2']);
  });

  it('files a misconfiguration by its code, else its name, one unique finding for the same code from two connectors', async () => {
    const ids = await sync('openaev', [host('oaev-1', { hostname: 'files.corp.example' })]);
    const assetId = ids.get('oaev-1')!;
    const acme = await register('acme');
    const beta = await register('beta');
    const smb = (id: string, name: string): ObservationMessage => message(id, { assetId }, { kind: 'misconfiguration', subject: { code: 'SMB-SIGNING-OFF', name } });

    const answers = [
      ...await post(acme.plainToken, { messages: [smb('m-1', 'SMB signing not required'), message('m-2', { assetId }, { kind: 'misconfiguration', subject: { name: 'Guest account enabled' } })] }),
      ...await post(beta.plainToken, { messages: [smb('m-1', 'SMB signing is off')] }),
    ];

    expect(answers.map((answer) => answer.outcome)).toEqual(['accepted', 'accepted', 'accepted']);
    const findings = await db.select({ check: assetEvidence.misconfigurationCheck, kind: assetEvidence.misconfigurationKind, detail: assetEvidence.misconfigurationDetail })
      .from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId)).orderBy(asc(assetEvidence.misconfigurationDetail));
    expect(findings).toEqual([
      { check: 'reported-weakness', kind: 'reported_weakness', detail: 'Guest account enabled' },
      { check: 'reported-weakness', kind: 'reported_weakness', detail: 'SMB-SIGNING-OFF' },
    ]);
    expect((await findingsOn(assetId)).map((row) => row.sourceFindingId)).toEqual(['acme:m-1', 'acme:m-2', 'beta:m-1']);
    const unique = await admin().findingScore.getUniqueMisconfigurationFinding({ check: 'reported-weakness', kind: 'reported_weakness', detail: 'SMB-SIGNING-OFF', mappedToOrganizationId: null });
    expect(unique?.sources).toEqual(['acme', 'beta']);
  });

  it('closes a misconfiguration by its status and by a closing statement naming the asset by the connector\'s id', async () => {
    const ids = await sync('openaev', [host('oaev-1', { hostname: 'files.corp.example' })]);
    const assetId = ids.get('oaev-1')!;
    const own = await register('acme');
    const scoped = await register('scanner', false);
    const asset = { sourceAssetId: 'files', hints: { fqdn: 'files.corp.example' } };
    const weakness = (id: string, overrides: Partial<ObservationMessage> = {}) => message(id, asset, { kind: 'misconfiguration', subject: { code: id.toUpperCase() }, ...overrides });
    await post(own.plainToken, { messages: [weakness('w-1')] });
    await post(scoped.plainToken, { messages: [weakness('w-2', { scope: 'smb' })] });

    const fixed = await post(own.plainToken, { messages: [weakness('w-1', { status: 'fixed', observedAt: new Date(Date.now() + 1000) })] });
    const closed = await post(scoped.plainToken, { messages: [{ asset: { sourceAssetId: 'files' }, scope: 'smb', asOf: new Date(Date.now() + 1000).toISOString() }] });
    const unknown = await post(scoped.plainToken, { messages: [{ asset: { sourceAssetId: 'nowhere' }, scope: 'smb', asOf: new Date().toISOString() }] });
    const byHint = await post(scoped.plainToken, { messages: [{ asset: { sourceAssetId: 'loose', hints: { fqdn: 'files.corp.example' } }, scope: 'other', asOf: new Date().toISOString() }] });

    expect([fixed, closed, unknown, byHint]).toEqual([
      [{ id: 'w-1', outcome: 'accepted' }],
      [{ id: null, outcome: 'accepted' }],
      [{ id: null, outcome: 'asset_unknown' }],
      [{ id: null, outcome: 'accepted' }],
    ]);
    expect((await db.select({ sourceAssetId: findingSourceAssetPairings.sourceAssetId }).from(findingSourceAssetPairings)).map((row) => row.sourceAssetId).sort()).toEqual(['files', 'files']);
    expect(await findingsOn(assetId)).toEqual([
      { source: 'acme', sourceFindingId: 'acme:w-1', status: 'fixed' },
      { source: 'scanner', sourceFindingId: 'scanner:w-2', status: 'not_reported' },
    ]);
  });

  it('writes the effects of an external misconfiguration on its unique finding\'s mapping, the connector as origin', async () => {
    const ids = await sync('openaev', [host('oaev-1', { hostname: 'files.corp.example' })]);
    const { plainToken } = await register('acme');

    const answers = await post(plainToken, { messages: [message('m-1', { assetId: ids.get('oaev-1')! }, {
      kind: 'misconfiguration',
      subject: { code: 'SMB-SIGNING-OFF' },
      effects: { degrades: [{ control: 'OSH', function: 'prevent', technique: 'T1021.002' }, { control: 'OSH', function: 'prevent', technique: 'T9999' }, { control: 'NOT-A-CONTROL' }] },
    })] });

    expect(answers).toEqual([{ id: 'm-1', outcome: 'accepted', ignoredEffects: { controls: ['NOT-A-CONTROL'], techniques: ['T9999'] } }]);
    const mapping = await admin().controlPoints.getFindingMapping({ type: 'misconfiguration', check: 'reported-weakness', kind: 'reported_weakness', detail: 'SMB-SIGNING-OFF' });
    expect(mapping.controls.map((control) => [control.externalId, control.origins])).toEqual([
      ['OSH', [{ kind: 'source', ruleId: null, ruleName: null, ruleMode: null, source: 'acme' }]],
    ]);
    expect(mapping.techniques.map((technique) => [technique.throughExternalId, technique.techniqueExternalId, technique.function, technique.origins])).toEqual([
      ['OSH', 'T1021.002', 'prevent', [{ kind: 'source', ruleId: null, ruleName: null, ruleMode: null, source: 'acme' }]],
    ]);
  });

  it('resolves a call naming as many assets by hint as it holds messages in a number of reads that does not grow with them', async () => {
    const names = Array.from({ length: 210 }, (_, index) => `host-${index}.corp.example`);
    await sync('openaev', names.map((name, index) => host(`oaev-${index}`, { hostname: name })));
    const { plainToken } = await register('acme');
    const callOf = (from: number, size: number) => ({ messages: names.slice(from, from + size).map((name) => message(name, { sourceAssetId: name, hints: { fqdn: name } })) });

    queries = 0;
    const small = await post(plainToken, callOf(0, 10));
    const smallQueries = queries;
    queries = 0;
    const large = await post(plainToken, callOf(10, 200));
    const largeQueries = queries;

    expect(small.every((answer) => answer.outcome === 'accepted')).toBe(true);
    expect(large.every((answer) => answer.outcome === 'accepted')).toBe(true);
    expect(await findingCount()).toBe(210);
    expect(largeQueries).toBeLessThanOrEqual(smallQueries + 5);
  });
});
