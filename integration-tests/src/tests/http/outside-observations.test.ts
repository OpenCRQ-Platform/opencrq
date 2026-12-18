import type { EventOrigin, ObservationMessage, PushedEvidenceInput } from '@app/module';
import {
  assetEvidence,
  assetEvidenceHistory,
  assetEvidenceSourceEffects,
  assetEvidenceSourceEvents,
  assetEvidenceSourceMetadata,
  assetEvidenceSources,
  assetEvidenceSourceSoftware,
  controlCapabilities,
  findingDefinitionMappingChanges,
  findingDefinitionMappings,
  findingSourceRegistrations,
  OBSERVATION_MESSAGE_VERSION,
  OutsideSourceTokenRefusedError,
  portMetadata,
} from '@app/module';
import { asc, count, eq } from 'drizzle-orm';
import { fastify } from 'fastify';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createObservationsRouteDeps } from '@app/back/src/features/observations-api/observations-deps';
import { OBSERVATIONS_PATH, registerObservationsRoutes } from '@app/back/src/features/observations-api/observations-routes';
import { createTenantWithAdmin } from '../../helpers/factories';
import { ruleInput } from '../../helpers/mapping-rules';
import { cveMessage, techniqueMessage, weaknessMessage } from '../../helpers/finding-messages';
import { expectMappingDerived } from '../../helpers/mapping-derivation';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';

const services = createTestServices(db);

const CVE_ID = 'CVE-2026-79901';
const TECHNIQUE = 'T1003';

afterEach(expectMappingDerived);

describe('Observations posted by an outside source (HTTP)', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let assetId: string;
  let server: ReturnType<typeof fastify>;

  const register = (sourceType: string, closesItself = true) =>
    services.withOrigin(adminOrigin).findingSources.registerOutsideSource({ sourceType, closesItself });

  const post = (token: string, body: unknown) => server.inject({
    method: 'POST',
    url: OBSERVATIONS_PATH,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    payload: JSON.stringify(body),
  });

  const cve = (id: string, overrides: { assetId?: string, scope?: string, cve?: string } = {}) => cveMessage({
    id, assetId: overrides.assetId ?? assetId, observedAt: new Date(), cve: overrides.cve ?? CVE_ID, ...(overrides.scope === undefined ? {} : { scope: overrides.scope }),
  });

  const observationsOfAsset = () => db
    .select({ source: assetEvidenceSources.source, sourceFindingId: assetEvidenceSources.sourceFindingId, status: assetEvidenceSources.status, origin: assetEvidenceSources.origin })
    .from(assetEvidenceSources)
    .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceSources.assetEvidenceId))
    .where(eq(assetEvidence.supportingAssetId, assetId))
    .orderBy(asc(assetEvidenceSources.source), asc(assetEvidenceSources.sourceFindingId));

  beforeEach(async () => {
    await truncateAllTables(db);
    ({ origin: adminOrigin, tenantId } = await createTenantWithAdmin(services));
    assetId = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({ id: assetId, name: 'pay-gw-01', exposure: 'unknown', categoryId: 'host' });
    server = fastify();
    registerObservationsRoutes(server, createObservationsRouteDeps(db, () => undefined));
  });

  it('applies each valid message under the registered source and answers each in order, refusing a message that names its source', async () => {
    const { plainToken } = await register('acme');

    const res = await post(plainToken, { messages: [cve('m-1'), { ...cve('m-2'), source: 'xtm_one' }, cve('m-3', { assetId: uuidv7() })] });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ answers: [
      { id: 'm-1', outcome: 'accepted' },
      { id: 'm-2', outcome: 'refused', reason: 'invalid_message' },
      { id: 'm-3', outcome: 'asset_unknown' },
    ] });
    expect(await observationsOfAsset()).toEqual([{ source: 'acme', sourceFindingId: 'acme:m-1', status: 'open', origin: 'connector' }]);
  });

  it('writes the effects of an accepted message on its definition\'s mapping with the source as origin, naming the ids it does not know', async () => {
    const { plainToken } = await register('acme');
    const mapping = async () => (await db
      .select({ origin: findingDefinitionMappings.origin, source: findingDefinitionMappings.source, control: controlCapabilities.externalId, technique: findingDefinitionMappings.techniqueExternalId })
      .from(findingDefinitionMappings)
      .innerJoin(controlCapabilities, eq(controlCapabilities.id, findingDefinitionMappings.capabilityId))
      .where(eq(findingDefinitionMappings.tenantId, tenantId)))
      .map((row) => `${row.origin}:${row.source}:${row.control}:${row.technique ?? ''}`).sort();

    const res = await post(plainToken, { messages: [{
      ...cve('m-1'),
      effects: { degrades: [{ control: 'PATCH', function: 'prevent', technique: 'T1190' }, { control: 'NOT-A-CONTROL' }] },
    }] });

    expect(res.json()).toEqual({ answers: [{ id: 'm-1', outcome: 'accepted', ignoredEffects: { controls: ['NOT-A-CONTROL'], techniques: [] } }] });
    expect(await mapping()).toEqual(['source:acme:PATCH:', 'source:acme:PATCH:T1190']);

    const older = await post(plainToken, { messages: [{ ...cveMessage({ id: 'm-1', assetId, observedAt: new Date(0), cve: CVE_ID }), effects: { degrades: [] } }] });
    expect(older.json()).toEqual({ answers: [{ id: 'm-1', outcome: 'ignored', reason: 'older' }] });
    expect(await mapping()).toEqual(['source:acme:PATCH:', 'source:acme:PATCH:T1190']);

    await post(plainToken, { messages: [{ ...cve('m-1'), effects: { degrades: [] } }] });
    expect(await mapping()).toEqual([]);
  });

  it('maps the control a technique test names for its cell, none for a test naming no known control, and the controls a rule of the tenant gives its next message', async () => {
    const { plainToken } = await register('acme');
    const sent = (id: string, family: string) => ({ ...techniqueMessage({ id, assetId, observedAt: new Date(Date.now() - 60_000), technique: TECHNIQUE, tested: 'prevent', platformType: family }), effects: undefined });
    const controls = async () => (await db
      .select({ origin: findingDefinitionMappings.origin, control: controlCapabilities.externalId })
      .from(findingDefinitionMappings)
      .innerJoin(controlCapabilities, eq(controlCapabilities.id, findingDefinitionMappings.capabilityId))
      .where(eq(findingDefinitionMappings.tenantId, tenantId)))
      .map((row) => `${row.origin}:${row.control}`).sort();

    expect((await post(plainToken, { messages: [sent('m-1', 'mainframe')] })).json()).toEqual({ answers: [{ id: 'm-1', outcome: 'accepted', notes: ['no_control'] }] });
    expect(await controls()).toEqual([]);

    expect((await post(plainToken, { messages: [sent('m-2', 'EDR')] })).json()).toEqual({ answers: [{ id: 'm-2', outcome: 'accepted' }] });
    expect(await controls()).toEqual(['source:EDR']);

    const [{ id: capabilityId }] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'OSH'));
    await services.withOrigin(adminOrigin).controlPoints.createMappingRule(ruleInput('EDR tests', capabilityId, { kind: 'attack_simulation', testsFunction: 'prevent' }));
    expect(await controls()).toEqual(['source:EDR']);
    await post(plainToken, { messages: [{ ...sent('m-2', 'EDR'), observedAt: new Date() }] });
    expect(await controls()).toEqual(['rule:OSH', 'source:EDR']);
  });

  it('changes nothing when a call is sent again', async () => {
    const { plainToken } = await register('acme');
    const body = { messages: [cve('m-1')] };
    await post(plainToken, body);
    const historyCount = async () => (await db.select({ value: count() }).from(assetEvidenceHistory))[0].value;
    const before = { observations: await observationsOfAsset(), history: await historyCount() };

    const retried = await post(plainToken, body);

    expect(retried.statusCode).toBe(200);
    expect({ observations: await observationsOfAsset(), history: await historyCount() }).toEqual(before);
  });

  it('refuses a message carrying U+0000 in a text field and writes nothing for it, while the rest of the call is applied', async () => {
    const { plainToken } = await register('acme');

    const res = await post(plainToken, { messages: [cve('m-1'), { ...cve('m-2'), remediation: 'a\u0000b' }, { ...cve('m-3'), evidence: 'a\u0000b' }] });

    expect(res.json()).toEqual({ answers: [
      { id: 'm-1', outcome: 'accepted' },
      { id: 'm-2', outcome: 'refused', reason: 'invalid_message' },
      { id: 'm-3', outcome: 'refused', reason: 'invalid_message' },
    ] });
    expect(await observationsOfAsset()).toEqual([{ source: 'acme', sourceFindingId: 'acme:m-1', status: 'open', origin: 'connector' }]);
  });

  it.each([
    ['a scenario', { scenario: 'Weekly drill' }],
    ['a run', { run: 'run-1' }],
    ['a run name', { runName: 'Spring drill' }],
    ['an inject', { inject: 'inject-1' }],
    ['an injector contract', { injectorContract: 'contract-a' }],
    ['a reporting product', { product: 'Acme Scanner 4.2' }],
  ])('refuses a message whose provenance names %s, and writes nothing for it', async (_name, provenance) => {
    const { plainToken } = await register('acme');

    const res = await post(plainToken, { messages: [cve('m-1'), { ...cve('m-2'), provenance }] });

    expect(res.json()).toEqual({ answers: [
      { id: 'm-1', outcome: 'accepted' },
      { id: 'm-2', outcome: 'refused', reason: 'invalid_message' },
    ] });
    expect(await observationsOfAsset()).toEqual([{ source: 'acme', sourceFindingId: 'acme:m-1', status: 'open', origin: 'connector' }]);
  });

  it('stores the link a message carries and reads it back on the observation, as the finding sources and the observations list serve it', async () => {
    const { plainToken } = await register('acme');
    const link = 'https://scanner.example/findings/1';

    await post(plainToken, { messages: [{ ...cve('m-1'), provenance: { link } }] });

    const stored = await db.select({ sourceFindingId: assetEvidenceSources.sourceFindingId, link: assetEvidenceSources.link, evidenceId: assetEvidenceSources.assetEvidenceId })
      .from(assetEvidenceSources).orderBy(asc(assetEvidenceSources.sourceFindingId));
    expect(stored.map((row) => [row.sourceFindingId, row.link])).toEqual([['acme:m-1', link]]);
    const read = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(stored[0].evidenceId);
    expect(read?.observations.map((observation) => observation.link)).toEqual([link]);
    const detail = await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(stored[0].evidenceId);
    expect(detail?.sources.map((source) => source.link)).toEqual([link]);
  });

  it('keeps every field of the latest message on its observation, of which an older message moves only the dates of first sighting and last report', async () => {
    const { plainToken } = await register('acme');
    const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 12, minutes));
    const message = (minutes: number, sent: Partial<ObservationMessage>): ObservationMessage => ({ ...cveMessage({ id: 'm-1', assetId, observedAt: at(minutes), cve: CVE_ID }), ...sent });
    const full = message(10, {
      scope: 'web',
      subSource: 'acme-web',
      severity: { level: 'high', reported: 'Important', cvss: 8.1 },
      remediation: 'Upgrade httpd to 2.4.62.',
      tags: ['internet-facing', 'pci'],
      provenance: { link: 'https://scanner.example/findings/1' },
      versions: { installed: '2.4.1' },
      software: [{ vendor: 'acme', name: 'httpd', version: '2.4.1' }],
      metadata: [
        { label: 'Port', value: 443, type: 'number' },
        { label: 'Protocol', value: 'tcp', type: 'text' },
        { label: 'Login URL', value: 'https://pay-gw-01.example/login', type: 'url' },
      ],
      effects: { degrades: [{ control: 'PATCH', function: 'prevent', technique: 'T1190' }] },
    });
    const observation = async () => {
      const [row] = await db.select({
        severityLevel: assetEvidenceSources.severityLevel,
        reportedSeverity: assetEvidenceSources.reportedSeverity,
        cvssScore: assetEvidenceSources.cvssScore,
        remediation: assetEvidenceSources.remediation,
        tags: assetEvidenceSources.tags,
        link: assetEvidenceSources.link,
        scope: assetEvidenceSources.scope,
        subSource: assetEvidenceSources.subSource,
        readsVersion: assetEvidenceSources.readsVersion,
        firstSeenAt: assetEvidenceSources.firstSeenAt,
        lastReportedAt: assetEvidenceSources.lastReportedAt,
        updatedAt: assetEvidenceSources.updatedAt,
      }).from(assetEvidenceSources).where(eq(assetEvidenceSources.sourceFindingId, 'acme:m-1'));
      const metadata = await db.select({ label: assetEvidenceSourceMetadata.label, value: assetEvidenceSourceMetadata.value, type: assetEvidenceSourceMetadata.type })
        .from(assetEvidenceSourceMetadata).orderBy(asc(assetEvidenceSourceMetadata.position));
      const software = await db.select({ vendor: assetEvidenceSourceSoftware.vendor, name: assetEvidenceSourceSoftware.name, version: assetEvidenceSourceSoftware.version })
        .from(assetEvidenceSourceSoftware);
      const effects = (await db.select({ control: controlCapabilities.externalId, technique: assetEvidenceSourceEffects.techniqueExternalId })
        .from(assetEvidenceSourceEffects)
        .innerJoin(controlCapabilities, eq(controlCapabilities.id, assetEvidenceSourceEffects.capabilityId)))
        .map(({ control, technique }) => `${control}:${technique ?? ''}`).sort();
      const mapping = (await db.select({ source: findingDefinitionMappings.source, control: controlCapabilities.externalId, technique: findingDefinitionMappings.techniqueExternalId })
        .from(findingDefinitionMappings)
        .innerJoin(controlCapabilities, eq(controlCapabilities.id, findingDefinitionMappings.capabilityId)))
        .map(({ source, control, technique }) => `${source}:${control}:${technique ?? ''}`).sort();
      return { ...row, metadata, software, effects, mapping };
    };
    const mappingChanges = async () => (await db
      .select({ change: findingDefinitionMappingChanges.change, cause: findingDefinitionMappingChanges.cause, source: findingDefinitionMappingChanges.source, technique: findingDefinitionMappingChanges.techniqueExternalId })
      .from(findingDefinitionMappingChanges))
      .map(({ change, cause, source, technique }) => `${change}:${cause}:${source}:${technique ?? ''}`).sort();
    const said = ({ firstSeenAt: _first, lastReportedAt: _reported, updatedAt: _updated, ...rest }: Awaited<ReturnType<typeof observation>>) => rest;

    expect((await post(plainToken, { messages: [full] })).json()).toEqual({ answers: [{ id: 'm-1', outcome: 'accepted' }] });
    const kept = await observation();
    expect(kept.firstSeenAt).toEqual(at(10));
    expect(said(kept)).toEqual({
      severityLevel: 'high',
      reportedSeverity: 'Important',
      cvssScore: 8.1,
      remediation: 'Upgrade httpd to 2.4.62.',
      tags: ['internet-facing', 'pci'],
      link: 'https://scanner.example/findings/1',
      scope: 'web',
      subSource: 'acme-web',
      readsVersion: true,
      metadata: [
        { label: 'Port', value: '443', type: 'number' },
        { label: 'Protocol', value: 'tcp', type: 'text' },
        { label: 'Login URL', value: 'https://pay-gw-01.example/login', type: 'url' },
      ],
      software: [{ vendor: 'acme', name: 'httpd', version: '2.4.1' }],
      effects: ['PATCH:', 'PATCH:T1190'],
      mapping: ['acme:PATCH:', 'acme:PATCH:T1190'],
    });
    const asserted = await mappingChanges();
    expect(asserted).toEqual(['added:source_asserted:acme:', 'added:source_asserted:acme:T1190']);

    await post(plainToken, { messages: [full] });
    const resent = await observation();
    expect([said(resent), resent.updatedAt]).toEqual([said(kept), kept.updatedAt]);

    const older = await post(plainToken, { messages: [message(5, {
      scope: 'db',
      subSource: 'other',
      software: [{ vendor: 'acme', name: 'nginx', version: '1.24.0' }],
      metadata: [{ label: 'Port', value: 8443, type: 'number' }],
      effects: { degrades: [{ control: 'NDR', function: 'detect', technique: 'T1021.002' }] },
    })] });
    expect(older.json()).toEqual({ answers: [{ id: 'm-1', outcome: 'ignored', reason: 'older' }] });
    const afterOlder = await observation();
    expect([said(afterOlder), afterOlder.updatedAt]).toEqual([said(kept), kept.updatedAt]);
    expect(afterOlder.firstSeenAt).toEqual(at(5));
    expect(afterOlder.lastReportedAt.getTime()).toBeGreaterThan(kept.lastReportedAt.getTime());
    expect(await mappingChanges()).toEqual(asserted);

    await post(plainToken, { messages: [message(20, {})] });
    const cleared = await observation();
    expect(cleared.firstSeenAt).toEqual(at(5));
    expect(said(cleared)).toEqual({
      severityLevel: null,
      reportedSeverity: null,
      cvssScore: null,
      remediation: null,
      tags: null,
      link: null,
      scope: '',
      subSource: null,
      readsVersion: false,
      metadata: [],
      software: [],
      effects: [],
      mapping: [],
    });
    expect(await mappingChanges()).toEqual([...asserted, 'fell:source_changed:acme:', 'fell:source_changed:acme:T1190'].sort());
  });

  it('files one finding with two observations when the endpoint and the XTM One push report the same CVE', async () => {
    const { plainToken } = await register('acme');
    const pushed: PushedEvidenceInput = { source: 'tenable', externalId: 'f-1', asset: { supportingAssetId: assetId }, cveId: CVE_ID, status: 'open', observedAt: new Date() };

    await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([pushed]);
    await post(plainToken, { messages: [cve('m-1')] });

    const findings = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId));
    expect(findings).toHaveLength(1);
    expect((await observationsOfAsset()).map(({ source }) => source)).toEqual(['acme', 'xtm_one']);
  });

  it('closes, from a closing, the observations of that source in that scope of that asset older than its date, and no others', async () => {
    const { plainToken } = await register('scanner', false);
    const other = await register('acme');
    await post(plainToken, { messages: [cve('m-1', { scope: 'web' }), cve('m-2', { scope: 'db', cve: 'CVE-2026-79902' })] });
    await post(other.plainToken, { messages: [cve('m-1', { scope: 'web' })] });

    const res = await post(plainToken, { messages: [{ asset: { assetId }, scope: 'web', asOf: new Date(Date.now() + 1000).toISOString() }] });

    expect(res.json()).toEqual({ answers: [{ id: null, outcome: 'accepted' }] });
    expect(await observationsOfAsset()).toEqual([
      { source: 'acme', sourceFindingId: 'acme:m-1', status: 'open', origin: 'connector' },
      { source: 'scanner', sourceFindingId: 'scanner:m-1', status: 'not_reported', origin: 'connector' },
      { source: 'scanner', sourceFindingId: 'scanner:m-2', status: 'open', origin: 'connector' },
    ]);
    const refused = await post(other.plainToken, { messages: [{ asset: { assetId }, asOf: new Date().toISOString() }] });
    expect(refused.json()).toEqual({ answers: [{ id: null, outcome: 'refused', reason: 'closing_not_allowed' }] });
  });

  it('refuses a token whose account carries no outside source, and a revoked one once the source is deleted, saying nothing of either', async () => {
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'robot' });
    const { plainToken: unregistered } = await services.withOrigin(adminOrigin).serviceAccountTokens.generateToken({ serviceAccountId, name: 'robot', expiresAt: null });
    const { id, plainToken } = await register('acme');
    await post(plainToken, { messages: [cve('m-1')] });

    const forbidden = await post(unregistered, { messages: [] });
    await services.withOrigin(adminOrigin).findingSources.deleteOutsideSource(id);
    const revoked = await post(plainToken, { messages: [] });

    expect([forbidden.statusCode, forbidden.json()]).toEqual([403, { error: 'Forbidden' }]);
    expect([revoked.statusCode, revoked.json()]).toEqual([401, { error: 'Unauthorized' }]);
    expect(await observationsOfAsset()).toEqual([{ source: 'acme', sourceFindingId: 'acme:m-1', status: 'open', origin: 'connector' }]);
  });

  it('gives a source\'s token no access to any other route, while a full token of the same tenant keeps it', async () => {
    const { plainToken } = await register('acme');
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'robot' });
    const { plainToken: fullToken } = await services.withOrigin(adminOrigin).serviceAccountTokens.generateToken({ serviceAccountId, name: 'robot', expiresAt: null });
    const trpcServer = await getTestServer();
    const call = (token: string, method: 'GET' | 'POST', path: string, body?: unknown) => trpcServer.inject({
      method,
      url: `/trpc/${path}`,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
    });

    const read = await call(plainToken, 'GET', 'organizations.getOrganizations');
    const write = await call(plainToken, 'POST', 'organizations.deleteOrganizations', [uuidv7()]);
    const posted = await post(plainToken, { messages: [cve('m-1')] });

    expect([read.statusCode, write.statusCode]).toEqual([401, 401]);
    expect(posted.json()).toEqual({ answers: [{ id: 'm-1', outcome: 'accepted' }] });
    expect((await call(fullToken, 'GET', 'organizations.getOrganizations')).statusCode).toBe(200);
  });

  it('refuses a full token for the account of an outside source, which only its registration gives a token', async () => {
    const { serviceAccountId } = await register('acme');

    const generated = services.withOrigin(adminOrigin).serviceAccountTokens.generateToken({ serviceAccountId, name: 'shadow', expiresAt: null });

    await expect(generated).rejects.toBeInstanceOf(OutsideSourceTokenRefusedError);
    const tokens = await services.withOrigin(adminOrigin).serviceAccountTokens.listTokens(serviceAccountId);
    expect(tokens).toHaveLength(1);
  });

  it('refuses a call of more than 200 messages, and answers 429 with a Retry-After past 60 calls a minute', async () => {
    const { plainToken } = await register('acme');
    const message: ObservationMessage = { version: OBSERVATION_MESSAGE_VERSION, id: 'x', asset: { assetId }, kind: 'vulnerability', subject: { code: CVE_ID } };

    expect((await post(plainToken, { messages: Array.from({ length: 201 }, () => message) })).statusCode).toBe(400);
    for (let call = 1; call < 60; call++) {
      expect((await post(plainToken, { messages: [] })).statusCode).toBe(200);
    }
    const throttled = await post(plainToken, { messages: [] });

    expect(throttled.statusCode).toBe(429);
    expect(Number(throttled.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('refuses to register a built-in or a taken source type', async () => {
    await expect(register('xtm_one')).rejects.toMatchObject({ data: { reason: 'reserved' } });
    await expect(register('openaev')).rejects.toMatchObject({ data: { reason: 'reserved' } });
    await expect(register('opencti')).rejects.toMatchObject({ data: { reason: 'reserved' } });
    await register('acme');
    await expect(register('acme')).rejects.toMatchObject({ data: { reason: 'taken' } });

    const rows = await db.select({ source: findingSourceRegistrations.source, closesItself: findingSourceRegistrations.closesItself })
      .from(findingSourceRegistrations).where(eq(findingSourceRegistrations.tenantId, tenantId));
    expect(rows).toEqual([{ source: 'acme', closesItself: true }]);
  });

  it('lists the unique finding of a CVE only an outside source reports under that source, and under its filter', async () => {
    const { plainToken } = await register('acme');
    expect((await post(plainToken, { messages: [cve('m-1')] })).json()).toEqual({ answers: [{ id: 'm-1', outcome: 'accepted' }] });
    const scoped = services.withOrigin(adminOrigin).findingScore;
    await scoped.recomputeFindingScores();
    const list = (source: string | null) => scoped.listUniqueFindings({
      page: 1, limit: 50, source, mappedToOrganizationId: null, search: null, type: null, sortBy: 'score', sortDesc: true,
    });

    expect((await list(null)).items.map((row) => ({ cveId: row.cveId, sources: row.sources }))).toEqual([{ cveId: CVE_ID, sources: ['acme'] }]);
    expect((await list('acme')).items.map((row) => row.cveId)).toEqual([CVE_ID]);
    expect((await list('microsoft_graph')).items).toEqual([]);
    expect((await scoped.getUniqueCveFinding({ cveId: CVE_ID, mappedToOrganizationId: null }))?.sources).toEqual(['acme']);
  });

  it('names an outside source on the page of a unique expectation finding only it reports', async () => {
    const { plainToken } = await register('acme');
    const message = techniqueMessage({ id: 'm-1', assetId, observedAt: new Date(), technique: TECHNIQUE, tested: 'prevent', platformType: 'EDR' });
    expect((await post(plainToken, { messages: [message] })).json()).toEqual({ answers: [{ id: 'm-1', outcome: 'accepted' }] });

    const page = await services.withOrigin(adminOrigin).findingScore.getUniqueTechniqueFinding({ externalId: TECHNIQUE, expectationType: 'prevention', mappedToOrganizationId: null });

    expect(page).toMatchObject({ affectedAssetCount: 1, sources: ['acme'] });
  });

  it('keeps the techniques an observation names with their role, apart from the mapping, and lists them with its tags', async () => {
    const { plainToken } = await register('acme');
    const message = {
      ...cve('m-1'),
      tags: ['dmz'],
      effects: {
        degrades: [{ control: 'PATCH', function: 'prevent' as const, technique: 'T1190' }],
        techniques: [{ id: 'T1190', role: 'exploitation' as const }, { id: 'T1059', role: 'primary_impact' as const }],
      },
    };

    expect((await post(plainToken, { messages: [message] })).json()).toEqual({ answers: [{ id: 'm-1', outcome: 'accepted' }] });
    const [{ evidenceId }] = await db.select({ evidenceId: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId));
    const listed = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(evidenceId);

    expect(listed?.observations.map(({ tags, techniques }) => ({ tags, techniques }))).toEqual([{
      tags: ['dmz'],
      techniques: [{ techniqueExternalId: 'T1059', role: 'primary_impact' }, { techniqueExternalId: 'T1190', role: 'exploitation' }],
    }]);
    expect((await db.select({ technique: findingDefinitionMappings.techniqueExternalId, role: findingDefinitionMappings.techniqueRole })
      .from(findingDefinitionMappings)).sort((a, b) => (a.technique ?? '').localeCompare(b.technique ?? ''))).toEqual([
      { technique: null, role: null },
      { technique: 'T1190', role: null },
    ]);
  });

  it('gives a finding the tags of its open observations, and its unique finding those of its findings', async () => {
    const acme = await register('acme');
    const beta = await register('beta');
    const otherAssetId = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({ id: otherAssetId, name: 'pay-gw-02', exposure: 'unknown', categoryId: 'host' });
    await post(acme.plainToken, { messages: [{ ...cve('m-1'), tags: ['dmz', 'pci'] }, { ...cve('m-2', { assetId: otherAssetId }), tags: ['tier0'] }] });
    await post(beta.plainToken, { messages: [{ ...cve('b-1'), tags: ['legacy'] }] });
    await post(beta.plainToken, { messages: [{ ...cveMessage({ id: 'b-1', assetId, observedAt: new Date(), cve: CVE_ID, fixed: true }), tags: ['legacy'] }] });
    const [{ evidenceId }] = await db.select({ evidenceId: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId));
    await services.withOrigin(adminOrigin).findingScore.recomputeFindingScores();

    expect((await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(evidenceId))?.tags).toEqual(['dmz', 'pci']);
    expect((await services.withOrigin(adminOrigin).findingScore.getUniqueCveFinding({ cveId: CVE_ID, mappedToOrganizationId: null }))?.tags)
      .toEqual(['dmz', 'pci', 'tier0']);
  });

  describe('the metadata of a message', () => {
    const withMetadata = (id: string, observedAt: Date, metadata: unknown) => ({ ...cveMessage({ id, assetId, observedAt, cve: CVE_ID }), metadata });
    const heldMetadata = () => db.select({ label: assetEvidenceSourceMetadata.label, value: assetEvidenceSourceMetadata.value, type: assetEvidenceSourceMetadata.type })
      .from(assetEvidenceSourceMetadata).orderBy(asc(assetEvidenceSourceMetadata.position));

    it('stores the entries of every type in the order sent and lists them with the observation', async () => {
      const { plainToken } = await register('acme');
      const metadata = [
        { label: 'Hostname', value: 'pay-gw-01', type: 'text' },
        { label: 'Port', value: 443, type: 'number' },
        { label: 'Internet facing', value: true, type: 'boolean' },
        { label: 'Last scan', value: '2026-11-02T10:00:00Z', type: 'date' },
        { label: 'Console', value: 'https://pay-gw-01.example/admin', type: 'url' },
      ];

      const res = await post(plainToken, { messages: [withMetadata('m-1', new Date(), metadata)] });

      expect(res.json()).toEqual({ answers: [{ id: 'm-1', outcome: 'accepted' }] });
      expect(await heldMetadata()).toEqual([
        { label: 'Hostname', value: 'pay-gw-01', type: 'text' },
        { label: 'Port', value: '443', type: 'number' },
        { label: 'Internet facing', value: 'true', type: 'boolean' },
        { label: 'Last scan', value: '2026-11-02T10:00:00Z', type: 'date' },
        { label: 'Console', value: 'https://pay-gw-01.example/admin', type: 'url' },
      ]);
      const [{ id: findingId }] = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId));
      const listed = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(findingId);
      expect(listed?.observations.map((observation) => observation.metadata)).toEqual([[
        { label: 'Hostname', value: 'pay-gw-01', type: 'text' },
        { label: 'Port', value: '443', type: 'number' },
        { label: 'Internet facing', value: 'true', type: 'boolean' },
        { label: 'Last scan', value: '2026-11-02T10:00:00Z', type: 'date' },
        { label: 'Console', value: 'https://pay-gw-01.example/admin', type: 'url' },
      ]]);
    });

    it.each([
      ['a duplicate label, whatever its case', [{ label: 'Port', value: 443, type: 'number' }, { label: ' port ', value: 8443, type: 'number' }]],
      ['a value that is not its type', [{ label: 'Port', value: '443', type: 'number' }]],
      ['a boolean sent as text', [{ label: 'Flag', value: 'true', type: 'boolean' }]],
      ['a javascript url', [{ label: 'Console', value: 'javascript:alert(1)', type: 'url' }]],
      ['an empty text', [{ label: 'Hostname', value: '  ', type: 'text' }]],
    ])('refuses a message with %s as metadata_invalid and writes nothing', async (_name, metadata) => {
      const { plainToken } = await register('acme');

      const res = await post(plainToken, { messages: [withMetadata('m-1', new Date(), metadata)] });

      expect(res.json()).toEqual({ answers: [{ id: 'm-1', outcome: 'refused', reason: 'metadata_invalid' }] });
      expect(await observationsOfAsset()).toEqual([]);
      expect(await heldMetadata()).toEqual([]);
    });

    it('refuses a message still sending a location as invalid_message', async () => {
      const { plainToken } = await register('acme');

      const res = await post(plainToken, { messages: [{ ...cve('m-1'), location: { port: 443 } }] });

      expect(res.json()).toEqual({ answers: [{ id: 'm-1', outcome: 'refused', reason: 'invalid_message' }] });
      expect(await observationsOfAsset()).toEqual([]);
    });

    it('replaces the metadata with a later message and journals the entries removed, then those added', async () => {
      const { plainToken } = await register('acme');
      const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 12, minutes));
      await post(plainToken, { messages: [withMetadata('m-1', at(1), [portMetadata(443), { label: 'Protocol', value: 'tcp', type: 'text' }])] });
      const lines = async () => (await db.select({ field: assetEvidenceSourceEvents.field, oldValue: assetEvidenceSourceEvents.oldValue, newValue: assetEvidenceSourceEvents.newValue })
        .from(assetEvidenceSourceEvents)
        .orderBy(asc(assetEvidenceSourceEvents.createdAt), asc(assetEvidenceSourceEvents.id))).filter((line) => line.field === 'metadata');
      expect(await lines()).toEqual([]);

      await post(plainToken, { messages: [withMetadata('m-1', at(2), [portMetadata(8443), { label: 'Protocol', value: 'tcp', type: 'text' }])] });

      expect(await heldMetadata()).toEqual([{ label: 'Port', value: '8443', type: 'number' }, { label: 'Protocol', value: 'tcp', type: 'text' }]);
      expect(await lines()).toEqual([
        { field: 'metadata', oldValue: '{"label":"Port","value":"443","type":"number"}', newValue: null },
        { field: 'metadata', oldValue: null, newValue: '{"label":"Port","value":"8443","type":"number"}' },
      ]);
    });

    it('files one finding with two observations for two messages of one source naming one misconfiguration on two ports', async () => {
      const { plainToken } = await register('acme');
      const onPort = (id: string, port: number) => ({ ...weaknessMessage({ id, assetId, observedAt: new Date(), name: 'Admin console exposed' }), metadata: [portMetadata(port)] });

      const res = await post(plainToken, { messages: [onPort('w-1', 80), onPort('w-2', 8080)] });

      expect(res.json()).toEqual({ answers: [{ id: 'w-1', outcome: 'accepted' }, { id: 'w-2', outcome: 'accepted' }] });
      const findings = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId));
      expect(findings).toHaveLength(1);
      const listed = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(findings[0].id);
      expect(listed?.observations.map((observation) => observation.metadata).toSorted((a, b) => a[0].value.localeCompare(b[0].value)))
        .toEqual([[{ label: 'Port', value: '80', type: 'number' }], [{ label: 'Port', value: '8080', type: 'number' }]]);
    });
  });
});
