import type { EventOrigin } from '@app/module';
import { assetEvidenceSources, findingSourceCalls, findingSourceUnappliedMessages, serviceAccountTokens } from '@app/module';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import { fastify } from 'fastify';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createObservationsRouteDeps } from '@app/back/src/features/observations-api/observations-deps';
import { OBSERVATIONS_PATH, registerObservationsRoutes } from '@app/back/src/features/observations-api/observations-routes';
import { createTenantWithAdmin } from '../../helpers/factories';
import { cveMessage } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const CVE_ID = 'CVE-2026-79911';

describe('What a pushed source sent, kept for its page (HTTP)', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let assetId: string;
  let server: ReturnType<typeof fastify>;

  const admin = () => services.withOrigin(adminOrigin).findingSources;

  const post = (token: string, body: unknown) => server.inject({
    method: 'POST',
    url: OBSERVATIONS_PATH,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    payload: JSON.stringify(body),
  });

  const cve = (id: string, overrides: { assetId?: string, cve?: string } = {}) =>
    cveMessage({ id, assetId: overrides.assetId ?? assetId, observedAt: new Date(), cve: overrides.cve ?? CVE_ID });

  const pushed = async (sourceType: string) => (await admin().listPushedSources(new Date())).find((source) => source.sourceType === sourceType);

  beforeEach(async () => {
    await truncateAllTables(db);
    ({ origin: adminOrigin, tenantId } = await createTenantWithAdmin(services));
    assetId = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({ id: assetId, name: 'pay-gw-01', exposure: 'unknown', categoryId: 'host' });
    server = fastify();
    registerObservationsRoutes(server, createObservationsRouteDeps(db, () => undefined));
  });

  it('records a call with its counts and only the messages not applied, then a call refused whole, which fails the source', async () => {
    const { id, plainToken } = await admin().registerOutsideSource({ sourceType: 'acme', closesItself: true, description: 'Nightly scan' });
    expect((await pushed('acme'))?.state).toBe('never_received');

    await post(plainToken, { messages: [cve('m-1'), cve('m-2', { cve: 'TLS-1' }), cve('m-3', { assetId: uuidv7() })] });

    expect(await pushed('acme')).toMatchObject({
      description: 'Nightly scan', state: 'healthy', objects: 1, observations: 1, acceptedInRetention: 1, assetUnknownInRetention: 1, refusedInRetention: 1,
    });
    expect((await admin().listUnappliedMessages(id, null, new Date())).map(({ messageId, outcome, reason }) => ({ messageId, outcome, reason }))).toEqual(expect.arrayContaining([
      { messageId: 'm-2', outcome: 'refused', reason: 'subject_not_cve' },
      { messageId: 'm-3', outcome: 'asset_unknown', reason: null },
    ]));

    await post(plainToken, { messages: Array.from({ length: 201 }, () => cve('m-4')) });

    expect(await pushed('acme')).toMatchObject({ state: 'failing', refusedInRetention: 2 });
    const [newest] = await admin().listUnappliedMessages(id, 'refused', new Date());
    expect(newest).toMatchObject({ messageId: null, outcome: 'call_refused', reason: 'too_many_messages' });
    expect(await admin().listUnappliedMessages(id, 'asset_unknown', new Date())).toHaveLength(1);
  });

  it('records the XTM One push like any pushed source', async () => {
    await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([
      { source: 'tenable', externalId: 'f-1', asset: { supportingAssetId: assetId }, cveId: CVE_ID, status: 'open', observedAt: new Date() },
      { source: 'tenable', externalId: 'f-2', asset: { supportingAssetId: uuidv7() }, cveId: CVE_ID, status: 'open', observedAt: new Date() },
    ]);

    const xtmOne = await pushed('xtm_one');
    expect(xtmOne).toMatchObject({ pushIdentity: 'xtm_one', state: 'healthy', objects: 1, acceptedInRetention: 1, assetUnknownInRetention: 1 });
    expect(await admin().listUnappliedMessages(xtmOne!.id, null, new Date())).toEqual([expect.objectContaining({ outcome: 'asset_unknown' })]);
  });

  it('rotates a token that keeps the observations scope, revokes it, saves the description and closings, and deletes the source leaving its observations', async () => {
    const { id, plainToken, serviceAccountId } = await admin().registerOutsideSource({ sourceType: 'acme', closesItself: true });
    await post(plainToken, { messages: [cve('m-1')] });

    const rotated = await admin().rotateOutsideSourceToken(id);

    expect((await post(plainToken, { messages: [] })).statusCode).toBe(401);
    expect((await post(rotated.plainToken, { messages: [] })).statusCode).toBe(200);
    const live = await db.select({ scope: serviceAccountTokens.scope, expiresAt: serviceAccountTokens.expiresAt }).from(serviceAccountTokens)
      .where(and(eq(serviceAccountTokens.serviceAccountId, serviceAccountId), isNull(serviceAccountTokens.revokedAt)));
    expect(live).toEqual([{ scope: 'observations', expiresAt: null }]);

    await admin().revokeOutsideSourceToken(id);
    expect((await post(rotated.plainToken, { messages: [] })).statusCode).toBe(401);

    await admin().updateOutsideSource(id, { description: 'Weekly scan', closesItself: false });
    expect(await pushed('acme')).toMatchObject({ description: 'Weekly scan', closesItself: false, sourceType: 'acme' });

    await admin().deleteOutsideSource(id);
    expect(await pushed('acme')).toBeUndefined();
    const kept = await db.select({ total: count() }).from(assetEvidenceSources).where(eq(assetEvidenceSources.source, 'acme'));
    expect(kept[0].total).toBe(1);
  });

  it('purges what is older than 7 days, and keeps the rest', async () => {
    const { id, plainToken } = await admin().registerOutsideSource({ sourceType: 'acme', closesItself: true });
    await post(plainToken, { messages: [cve('m-1', { assetId: uuidv7() })] });
    await post(plainToken, { messages: [cve('m-2', { assetId: uuidv7() })] });
    const [first] = await db.select({ id: findingSourceCalls.id }).from(findingSourceCalls).orderBy(findingSourceCalls.receivedAt).limit(1);
    await db.update(findingSourceCalls).set({ receivedAt: sql`now() - interval '8 days'` }).where(eq(findingSourceCalls.id, first.id));
    await db.update(findingSourceUnappliedMessages).set({ receivedAt: sql`now() - interval '8 days'` }).where(eq(findingSourceUnappliedMessages.messageId, 'm-1'));

    await services.withOrigin({ type: 'job', tenantId, jobKind: 'jobs-retention', interactive: false }).findingSources.purgeExpiredActivity(new Date());

    expect((await db.select({ total: count() }).from(findingSourceCalls).where(eq(findingSourceCalls.registrationId, id)))[0].total).toBe(1);
    expect((await admin().listUnappliedMessages(id, null, new Date())).map(({ messageId }) => messageId)).toEqual(['m-2']);
  });
});
