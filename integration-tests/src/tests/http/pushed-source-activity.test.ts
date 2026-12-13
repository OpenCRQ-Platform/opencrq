import type { EventOrigin } from '@app/module';
import {
  assetEvidenceSources,
  findingSourceCalls,
  FindingSourceNotFoundError,
  findingSourceRegistrations,
  findingSourceUnappliedMessages,
  serviceAccountTokens,
  UNAPPLIED_MESSAGES_KEPT_PER_CALL,
} from '@app/module';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import { fastify } from 'fastify';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createObservationsRouteDeps } from '@app/back/src/features/observations-api/observations-deps';
import { OBSERVATIONS_PATH, registerObservationsRoutes } from '@app/back/src/features/observations-api/observations-routes';
import { createTenantWithAdmin } from '../../helpers/factories';
import { cveMessage } from '../../helpers/finding-messages';
import { db, pool } from '../../setup/db';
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
    expect((await admin().listUnappliedMessages(id, null, new Date())).rows.map(({ messageId, outcome, reason }) => ({ messageId, outcome, reason }))).toEqual(expect.arrayContaining([
      { messageId: 'm-2', outcome: 'refused', reason: 'subject_not_cve' },
      { messageId: 'm-3', outcome: 'asset_unknown', reason: null },
    ]));

    await post(plainToken, { messages: Array.from({ length: 201 }, () => cve('m-4')) });

    expect(await pushed('acme')).toMatchObject({ state: 'failing', refusedInRetention: 2 });
    const [newest] = (await admin().listUnappliedMessages(id, 'refused', new Date())).rows;
    expect(newest).toMatchObject({ messageId: null, outcome: 'call_refused', reason: 'too_many_messages' });
    expect((await admin().listUnappliedMessages(id, 'asset_unknown', new Date())).rows).toHaveLength(1);
  });

  it('records the XTM One push like any pushed source', async () => {
    await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([
      { source: 'tenable', externalId: 'f-1', asset: { supportingAssetId: assetId }, cveId: CVE_ID, status: 'open', observedAt: new Date() },
      { source: 'tenable', externalId: 'f-2', asset: { supportingAssetId: uuidv7() }, cveId: CVE_ID, status: 'open', observedAt: new Date() },
    ]);

    const xtmOne = await pushed('xtm_one');
    expect(xtmOne).toMatchObject({ pushIdentity: 'xtm_one', state: 'healthy', objects: 1, acceptedInRetention: 1, assetUnknownInRetention: 1 });
    expect(await admin().listUnappliedMessages(xtmOne!.id, null, new Date())).toEqual({ rows: [expect.objectContaining({ outcome: 'asset_unknown' })], cut: false });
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
    expect((await admin().listUnappliedMessages(id, null, new Date())).rows.map(({ messageId }) => messageId)).toEqual(['m-2']);
  });

  it('keeps the first messages not applied of a call, while its counts number them all', async () => {
    const { id, plainToken } = await admin().registerOutsideSource({ sourceType: 'acme', closesItself: true });
    const over = UNAPPLIED_MESSAGES_KEPT_PER_CALL + 5;

    await post(plainToken, { messages: Array.from({ length: over }, (_, index) => cve(`m-${index}`, { cve: 'TLS-1' })) });
    await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence(Array.from({ length: over }, (_, index) => ({
      source: 'tenable', externalId: `f-${index}`, asset: { supportingAssetId: uuidv7() }, cveId: CVE_ID, status: 'open' as const, observedAt: new Date(),
    })));

    expect(await pushed('acme')).toMatchObject({ refusedInRetention: over });
    const acme = await admin().listUnappliedMessages(id, null, new Date());
    expect(acme.rows).toHaveLength(UNAPPLIED_MESSAGES_KEPT_PER_CALL);
    expect(acme.cut).toBe(true);
    const xtmOne = (await pushed('xtm_one'))!;
    expect(xtmOne.assetUnknownInRetention).toBe(over);
    expect(await admin().listUnappliedMessages(xtmOne.id, null, new Date())).toMatchObject({ rows: { length: UNAPPLIED_MESSAGES_KEPT_PER_CALL }, cut: true });
  });

  it('runs two rotations at once one after the other, leaving live only the token of the last', async () => {
    const { id, serviceAccountId } = await admin().registerOutsideSource({ sourceType: 'acme', closesItself: true });

    // Both rotations start while the registration is held, so neither can have revoked before the other reads.
    const blocker = await pool.connect();
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM finding_source_registrations WHERE id = $1 FOR UPDATE', [id]);
    const returned: Array<string> = [];
    const rotations = Promise.all([0, 1].map(() => admin().rotateOutsideSourceToken(id).then(({ plainToken }) => returned.push(plainToken))));
    try {
      await vi.waitFor(async () => {
        const waiting = await db.execute<{ count: string }>(sql`SELECT count(*) AS count FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`);
        expect(Number(waiting.rows[0].count)).toBe(2);
      }, { timeout: 10_000 });
    } finally {
      await blocker.query('COMMIT');
      blocker.release();
    }
    await rotations;

    const live = await db.select({ id: serviceAccountTokens.id }).from(serviceAccountTokens)
      .where(and(eq(serviceAccountTokens.serviceAccountId, serviceAccountId), isNull(serviceAccountTokens.revokedAt)));
    expect(live).toHaveLength(1);
    expect((await post(returned[0], { messages: [] })).statusCode).toBe(401);
    expect((await post(returned[1], { messages: [] })).statusCode).toBe(200);
  });

  it('refuses another tenant\'s source to a member of this one, and the token changes of a source it does not register', async () => {
    const { id } = await admin().registerOutsideSource({ sourceType: 'acme', closesItself: true });
    const other = services.withOrigin((await createTenantWithAdmin(services)).origin).findingSources;

    await expect(other.rotateOutsideSourceToken(id)).rejects.toThrow(FindingSourceNotFoundError);
    await expect(other.revokeOutsideSourceToken(id)).rejects.toThrow(FindingSourceNotFoundError);
    await expect(other.updateOutsideSource(id, { description: 'Taken', closesItself: false })).rejects.toThrow(FindingSourceNotFoundError);
    expect((await other.listPushedSources(new Date())).find((source) => source.sourceType === 'acme')).toBeUndefined();
    expect(await other.listUnappliedMessages(id, null, new Date())).toEqual({ rows: [], cut: false });
    expect(await pushed('acme')).toMatchObject({ description: null, closesItself: true });

    await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([
      { source: 'tenable', externalId: 'f-1', asset: { supportingAssetId: assetId }, cveId: CVE_ID, status: 'open', observedAt: new Date() },
    ]);
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    const connectorId = (await services.withOrigin({ type: 'connector', serviceAccountId, tenantId }).integrationSettings.getConnectorId('openaev'))!;
    await db.insert(findingSourceRegistrations).values({ id: uuidv7(), tenantId, connectorId, source: 'openaev', closesItself: true }).onConflictDoNothing();
    const [builtIn] = await db.select({ id: findingSourceRegistrations.id }).from(findingSourceRegistrations).where(eq(findingSourceRegistrations.connectorId, connectorId));
    for (const registrationId of [(await pushed('xtm_one'))!.id, builtIn.id]) {
      await expect(admin().rotateOutsideSourceToken(registrationId)).rejects.toThrow(FindingSourceNotFoundError);
      await expect(admin().revokeOutsideSourceToken(registrationId)).rejects.toThrow(FindingSourceNotFoundError);
    }
  });

  it('writes no call for a request without a token, with an unknown one or with a revoked one', async () => {
    const { id, plainToken } = await admin().registerOutsideSource({ sourceType: 'acme', closesItself: true });
    await admin().revokeOutsideSourceToken(id);
    const unauthenticated = await server.inject({ method: 'POST', url: OBSERVATIONS_PATH, headers: { 'content-type': 'application/json' }, payload: '{"messages":[]}' });

    expect(unauthenticated.statusCode).toBe(401);
    expect((await post('ocrq_unknown', { messages: [cve('m-1')] })).statusCode).toBe(401);
    expect((await post(plainToken, { messages: [cve('m-1')] })).statusCode).toBe(401);
    expect(await db.select({ id: findingSourceCalls.id }).from(findingSourceCalls)).toEqual([]);
  });
});
