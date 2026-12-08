import type { EventOrigin } from '@app/module';
import { assetEvidence, openaevCheckVerdicts, supportingAssetSources } from '@app/module';
import type { OpenaevExecutionTrace, OpenaevInjectDetail, OpenaevInjectFinding } from '@app/back/src/features/openaev-sync/openaev-tls-pqc';
import type { OpenaevTlsPqcClient } from '@app/back/src/features/openaev-sync/openaev-tls-pqc-client';
import { syncTlsPqcChecks } from '@app/back/src/features/openaev-sync/openaev-tls-pqc-phase';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { recordDataChanges } from '../../helpers/replayed-sync';
import { fakeOpenaevScenarios } from '../../helpers/fake-openaev-scenarios';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const page = <T>(content: Array<T>) => ({ content, last: true, totalElements: content.length, totalPages: 1, number: 0, size: 100 });

interface FakeCheck {
  inject: OpenaevInjectDetail,
  findings: Array<OpenaevInjectFinding>,
  /** The traces of the inject, by OpenAEV asset. */
  traces?: Record<string, Array<OpenaevExecutionTrace>>,
}

/** One OpenAEV tenant holding finished `tls-pqc` atomic testings, with their findings and traces. */
const fakeOpenaev = (checks: Array<FakeCheck>, groups: Record<string, Array<string>> = {}): OpenaevTlsPqcClient => {
  const byId = (injectId: string): FakeCheck => checks.find(({ inject }) => inject.inject_id === injectId)!;
  return {
    ...fakeOpenaevScenarios(),
    searchAtomicTestings: () => Promise.resolve(page(checks.map(({ inject }) => ({ inject_id: inject.inject_id, inject_type: 'openaev_tls_pqc', inject_updated_at: new Date().toISOString() })))),
    searchFinishedSimulations: () => Promise.resolve(page([])),
    searchSimulationInjects: () => Promise.resolve(page([])),
    getInject: (_tenantId: string, injectId: string) => Promise.resolve(byId(injectId).inject),
    injectExists: (_tenantId: string, injectId: string) => Promise.resolve(checks.some(({ inject }) => inject.inject_id === injectId)),
    searchInjectFindings: (_tenantId: string, injectId: string) => Promise.resolve(page(byId(injectId).findings)),
    getAssetExecutionTraces: (_tenantId: string, injectId: string, assetId: string) => Promise.resolve(byId(injectId).traces?.[assetId] ?? []),
    listAssetGroups: () => Promise.resolve(Object.entries(groups).map(([groupId, assetIds]) => ({
      asset_group_id: groupId, asset_group_name: groupId, asset_group_assets: assetIds, asset_group_dynamic_assets: [],
    }))),
  };
};

const check = (
  injectId: string,
  finishedAt: Date,
  targets: { assets?: Array<string>, groups?: Array<string> },
  findings: Array<OpenaevInjectFinding> = [],
  traces?: Record<string, Array<OpenaevExecutionTrace>>,
): FakeCheck => ({
  inject: {
    inject_id: injectId,
    inject_exercise: null,
    inject_injector_contract: { injector_contract_injector_type: 'openaev_tls_pqc' },
    inject_status: { status_name: 'SUCCESS', tracking_end_date: finishedAt.toISOString() },
    inject_assets: targets.assets ?? [],
    inject_asset_groups: targets.groups ?? [],
  },
  findings,
  traces,
});

const NO_HYBRID = 'portal.example:443: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group unknown): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]';
const LEGACY_TLS10 = 'portal.example:443: legacy protocol TLSv1 accepted [legacy protocol]';
const LEGACY_TLS11 = 'portal.example:443: legacy protocol TLSv1.1 accepted [legacy protocol]';
const CA_ON_P256 = 'portal.example:443: CA certificate \'WE2\' uses an ECDSA P-256 key, distrusted by Chrome from 2027-03-15 [CA on P-256]';
const LEAF_BELOW_FLOOR = 'portal.example:443: certificate \'leaf\' key ECDSA P-256 is below the transition floor [key below transition floor]';
const NOT_CHECKED = 'portal.example:443: not checked (scan time limit reached) [not checked]';
const HANDSHAKE_FAILED = 'portal.example:443: TLS handshake failed (no answer) [handshake failed]';
const MAIL_NO_HYBRID = 'portal.example:993: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group unknown): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]';
const MAIL_NOT_CHECKED = 'portal.example:465: not checked (scan time limit reached) [not checked]';

/** A finding as OpenAEV serves it: the injector's line, then its status in brackets. */
const finding = (assetIds: Array<string>, value = NO_HYBRID): OpenaevInjectFinding => ({
  finding_id: uuidv7(),
  finding_type: 'vulnerability',
  finding_value: value,
  finding_assets: assetIds.map((assetId) => ({ asset_id: assetId, asset_name: assetId })),
});

const trace = (status: string, message: string): OpenaevExecutionTrace => ({
  execution_status: status, execution_message: message, execution_action: 'EXECUTION', execution_time: new Date().toISOString(),
});
const executed = trace('EXECUTED', 'portal.example (asset portal): post-quantum ready (portal.example:443)');
const warning = trace('WARNING', 'portal.example (asset portal): not post-quantum ready (portal.example:443)');
const skipped = trace('WARNING', 'portal: not scanned, no seen IP (target property seen_ip)');

const hoursAgo = (hours: number): Date => new Date(Date.now() - hours * 3_600_000);

describe('OpenAEV tls-pqc verdicts', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let tenantId: string;
  let connectorId: string;
  let portalId: string;
  let backofficeId: string;
  let mailId: string;

  const sync = async (client: OpenaevTlsPqcClient) =>
    syncTlsPqcChecks({
      client,
      svc: services.withOrigin(connectorOrigin),
      connectorId,
      openaevTenantId: 'oaev-tenant',
      assetIdMap: new Map([['oaev-portal', portalId], ['oaev-backoffice', backofficeId], ['oaev-mail', mailId]]),
      signal: new AbortController().signal,
      now: () => new Date(),
    });

  const latest = async (supportingAssetId: string) => services.withOrigin(adminOrigin).openaevConnector.getLatestCheckVerdict(supportingAssetId, 'tls-pqc');

  const history = async (supportingAssetId: string) => db
    .select({ injectId: openaevCheckVerdicts.injectId, verdict: openaevCheckVerdicts.verdict, source: openaevCheckVerdicts.source })
    .from(openaevCheckVerdicts)
    .where(eq(openaevCheckVerdicts.supportingAssetId, supportingAssetId))
    .orderBy(asc(openaevCheckVerdicts.checkedAt));

  const createAsset = async (name: string): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
      id, name, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host',
    });
    return id;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await services.withOrigin(adminOrigin).integrationSettings.getConnectorId('openaev'))!;
    tenantId = setup.tenantId;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    portalId = await createAsset('portal');
    backofficeId = await createAsset('backoffice');
    mailId = await createAsset('mail');
    await services.withOrigin(connectorOrigin).openaevConnector.upsertAssets({
      connectorId,
      assets: ['oaev-portal', 'oaev-backoffice', 'oaev-mail'].map((sourceAssetId) => ({
        sourceAssetId, openaevTenantId: 'oaev-tenant', needsDescriptionFetch: false, isEndpoint: sourceAssetId !== 'oaev-mail',
      })),
    });
  });

  it('records the verdict of a targeted asset with the inject, its finish date and its source', async () => {
    const finishedAt = hoursAgo(1);
    await sync(fakeOpenaev([check('inject-1', finishedAt, { assets: ['oaev-portal'] })]));

    expect(await latest(portalId)).toEqual({
      verdict: 'passed',
      source: 'deduction',
      checkedAt: finishedAt,
      injectId: 'inject-1',
      simulationId: null,
      openaevAssetId: 'oaev-portal',
      openaevTenantId: 'oaev-tenant',
      openaevAssetIsEndpoint: true,
      injectGone: false,
      openaevScenarioId: null,
      controlPoint: null,
      misconfigurationKinds: [],
    });
  });

  it('marks gone the verdicts of an inject a relaunch deleted, leaving the injects OpenAEV still has', async () => {
    const relaunched = check('inject-1', hoursAgo(3), { assets: ['oaev-portal'] });
    const kept = check('inject-2', hoursAgo(2), { assets: ['oaev-mail'] });
    await sync(fakeOpenaev([relaunched, kept]));

    await sync(fakeOpenaev([kept, check('inject-3', hoursAgo(1), { assets: ['oaev-portal'] })]));

    const portalHistory = await services.withOrigin(adminOrigin).openaevConnector.getCheckVerdictHistory(portalId, 'tls-pqc', 10);
    expect(portalHistory.map(({ injectId, injectGone }) => ({ injectId, injectGone }))).toEqual([
      { injectId: 'inject-3', injectGone: false },
      { injectId: 'inject-1', injectGone: true },
    ]);
    expect(await latest(mailId)).toMatchObject({ injectId: 'inject-2', injectGone: false, openaevAssetIsEndpoint: false });
  });

  it('fails an asset its trace says was checked on its key exchange only, its other defects staying misconfigurations', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { groups: ['fronts'] }, [
      finding(['oaev-portal'], LEAF_BELOW_FLOOR),
      finding(['oaev-backoffice'], LEGACY_TLS10),
      finding(['oaev-backoffice'], LEGACY_TLS11),
      finding(['oaev-backoffice'], CA_ON_P256),
      finding(['oaev-backoffice'], LEAF_BELOW_FLOOR),
      finding(['oaev-mail'], NO_HYBRID),
      finding(['oaev-mail'], CA_ON_P256),
    ], {
      'oaev-portal': [executed],
      'oaev-backoffice': [warning],
      'oaev-mail': [warning],
    })], { fronts: ['oaev-portal', 'oaev-backoffice', 'oaev-mail'] }));

    expect(await latest(portalId)).toMatchObject({ verdict: 'passed', source: 'trace' });
    expect(await latest(backofficeId)).toMatchObject({ verdict: 'passed', source: 'trace' });
    expect(await latest(mailId)).toMatchObject({ verdict: 'failed', source: 'trace' });
    const misconfigurations = await db.select({ kind: assetEvidence.misconfigurationKind })
      .from(assetEvidence)
      .where(and(eq(assetEvidence.supportingAssetId, backofficeId), isNotNull(assetEvidence.misconfigurationKind)));
    expect(misconfigurations.map(({ kind }) => kind).sort()).toEqual(['ca_on_p256', 'key_below_transition_floor', 'legacy_protocol']);
  });

  it('imports the current injector shape: a classical exposure fails, the weakness and the notes are misconfigurations', async () => {
    const typed = (assetIds: Array<string>, findingType: string, value: string): OpenaevInjectFinding => ({
      ...finding(assetIds, value), finding_type: findingType,
    });
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal', 'oaev-backoffice'] }, [
      typed(['oaev-portal'], 'cve', 'TLS-PQC-CLASSICAL-KEY-EXCHANGE'),
      typed(['oaev-portal'], 'weakness', 'portal.example:443: certificate \'CN=portal\' is weak: signed with sha1WithRSAEncryption'),
      typed(['oaev-portal'], 'text', 'portal.example:443: TLS 1.3 not supported'),
      typed(['oaev-backoffice'], 'text', 'backoffice.example:443: certificate \'backoffice.example\' key RSA 2048 bits is below the RSA 3072 transition floor'),
      typed(['oaev-backoffice'], 'text', 'backoffice.example:443: CA certificate \'WE2\' uses an ECDSA P-256 key, distrusted by Chrome from 2027-03-15'),
    ])]));

    expect(await latest(portalId)).toMatchObject({ verdict: 'failed', source: 'deduction' });
    expect(await latest(backofficeId)).toMatchObject({ verdict: 'passed', source: 'deduction' });
    const kindsOf = async (supportingAssetId: string) => (await db.select({ kind: assetEvidence.misconfigurationKind })
      .from(assetEvidence)
      .where(and(eq(assetEvidence.supportingAssetId, supportingAssetId), isNotNull(assetEvidence.misconfigurationKind))))
      .map(({ kind }) => kind).sort();
    expect(await kindsOf(portalId)).toEqual(['no_hybrid_key_exchange', 'no_tls13', 'weak_certificate']);
    expect(await kindsOf(backofficeId)).toEqual(['ca_on_p256', 'key_below_transition_floor']);
  });

  it('deduces from the targeting that an asset with no trace was checked, failed on a key exchange defect only', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { groups: ['edge'] }, [
      finding(['oaev-portal']),
      finding(['oaev-backoffice'], LEGACY_TLS10),
      finding(['oaev-mail'], NOT_CHECKED),
    ])], { edge: ['oaev-portal', 'oaev-backoffice', 'oaev-mail'] }));

    expect(await latest(portalId)).toMatchObject({ verdict: 'failed', source: 'deduction' });
    expect(await latest(backofficeId)).toMatchObject({ verdict: 'passed', source: 'deduction' });
    expect(await latest(mailId)).toMatchObject({ verdict: 'skipped', source: 'deduction' });
  });

  it('reads skipped from the trace of skipped targets', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [], { 'oaev-portal': [skipped] })]));

    expect(await latest(portalId)).toMatchObject({ verdict: 'skipped', source: 'trace' });
  });

  it('fails an asset with no hybrid key exchange even when its trace says it was not tested, and reads a failed handshake as untested', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal', 'oaev-backoffice'] }, [
      finding(['oaev-portal']),
      finding(['oaev-backoffice'], HANDSHAKE_FAILED),
    ], {
      'oaev-portal': [trace('ERROR', 'portal.example: connection reset by peer')],
      'oaev-backoffice': [skipped],
    })]));

    expect(await latest(portalId)).toMatchObject({ verdict: 'failed', source: 'trace' });
    expect(await latest(backofficeId)).toMatchObject({ verdict: 'skipped', source: 'trace' });
  });

  it('skips an asset its trace says was checked when a port of it was not, never reading it protected', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal', 'oaev-backoffice'] }, [
      finding(['oaev-portal'], NOT_CHECKED),
      finding(['oaev-backoffice'], NOT_CHECKED),
      finding(['oaev-backoffice'], LEGACY_TLS10),
    ], {
      'oaev-portal': [executed],
      'oaev-backoffice': [warning],
    })]));

    expect(await latest(portalId)).toMatchObject({ verdict: 'skipped', source: 'trace' });
    expect(await latest(backofficeId)).toMatchObject({ verdict: 'skipped', source: 'trace' });
  });

  it('fails a multi-port asset on the one port with a key exchange defect', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal', 'oaev-mail'] }, [
      finding(['oaev-portal'], MAIL_NO_HYBRID),
      finding(['oaev-portal'], LEGACY_TLS10),
      finding(['oaev-mail'], MAIL_NO_HYBRID),
      finding(['oaev-mail'], MAIL_NOT_CHECKED),
    ], {
      'oaev-portal': [warning],
      'oaev-mail': [warning],
    })]));

    expect(await latest(portalId)).toMatchObject({ verdict: 'failed', source: 'trace' });
    expect(await latest(mailId)).toMatchObject({ verdict: 'failed', source: 'trace' });
    const ports = await db.select({ kind: assetEvidence.misconfigurationKind, port: assetEvidence.misconfigurationPort })
      .from(assetEvidence)
      .where(and(eq(assetEvidence.supportingAssetId, portalId), isNotNull(assetEvidence.misconfigurationKind)));
    expect(ports.map(({ kind, port }) => `${kind}:${port}`).sort()).toEqual(['legacy_protocol:443', 'no_hybrid_key_exchange:993']);
  });

  it('gives no verdict to a target with no asset, nor to an asset no check targeted', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding([])])]));

    expect(await latest(portalId)).toMatchObject({ verdict: 'passed' });
    expect(await latest(backofficeId)).toBeNull();
    expect(await db.select().from(openaevCheckVerdicts)).toHaveLength(1);
  });

  it('keeps the trace over a deduction of the same inject, whichever sync brought it first', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] })]));
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [], { 'oaev-portal': [skipped] })]));
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] })]));

    expect(await history(portalId)).toEqual([{ injectId: 'inject-1', verdict: 'skipped', source: 'trace' }]);
  });

  it('replaces the current verdict with a newer inject and keeps the older one in the history', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(2), { assets: ['oaev-portal'] }, [finding(['oaev-portal'])])]));
    await sync(fakeOpenaev([check('inject-2', hoursAgo(1), { assets: ['oaev-portal'] })]));

    expect(await latest(portalId)).toMatchObject({ verdict: 'passed', injectId: 'inject-2' });
    expect(await history(portalId)).toEqual([
      { injectId: 'inject-1', verdict: 'failed', source: 'deduction' },
      { injectId: 'inject-2', verdict: 'passed', source: 'deduction' },
    ]);
  });

  it('serves the history most recent first, capped, to its own tenant only', async () => {
    await sync(fakeOpenaev([
      check('inject-1', hoursAgo(3), { assets: ['oaev-portal'] }, [finding(['oaev-portal'])]),
      check('inject-2', hoursAgo(2), { assets: ['oaev-portal'] }),
      check('inject-3', hoursAgo(1), { assets: ['oaev-portal'] }),
    ]));
    const verdictHistory = (origin: EventOrigin, limit: number) => services.withOrigin(origin).openaevConnector.getCheckVerdictHistory(portalId, 'tls-pqc', limit);

    expect((await verdictHistory(adminOrigin, 10)).map(({ injectId, verdict }) => ({ injectId, verdict }))).toEqual([
      { injectId: 'inject-3', verdict: 'passed' },
      { injectId: 'inject-2', verdict: 'passed' },
      { injectId: 'inject-1', verdict: 'failed' },
    ]);
    expect((await verdictHistory(adminOrigin, 2)).map(({ injectId }) => injectId)).toEqual(['inject-3', 'inject-2']);
    expect(await verdictHistory((await createTenantWithAdmin(services)).origin, 10)).toEqual([]);
  });

  it('credits an older run only with the assets it tested when its group grew before the next run', async () => {
    const older = check('inject-old', hoursAgo(3), { groups: ['fronts'] }, [finding(['oaev-portal'])], { 'oaev-portal': [warning] });
    const newer = check('inject-new', hoursAgo(1), { groups: ['fronts'] }, [finding(['oaev-mail'])], {
      'oaev-portal': [executed],
      'oaev-backoffice': [executed],
      'oaev-mail': [warning],
    });

    await sync(fakeOpenaev([older, newer], { fronts: ['oaev-portal', 'oaev-backoffice', 'oaev-mail'] }));

    expect(await history(portalId)).toEqual([
      { injectId: 'inject-old', verdict: 'failed', source: 'trace' },
      { injectId: 'inject-new', verdict: 'passed', source: 'trace' },
    ]);
    expect(await history(backofficeId)).toEqual([{ injectId: 'inject-new', verdict: 'passed', source: 'trace' }]);
    expect(await history(mailId)).toEqual([{ injectId: 'inject-new', verdict: 'failed', source: 'trace' }]);
  });

  it('credits the members a group has today only to its latest run when no run left a trace', async () => {
    const older = check('inject-old', hoursAgo(3), { groups: ['fronts'] });
    const newer = check('inject-new', hoursAgo(1), { groups: ['fronts'] });

    await sync(fakeOpenaev([older, newer], { fronts: ['oaev-portal', 'oaev-backoffice'] }));

    expect(await history(portalId)).toEqual([{ injectId: 'inject-new', verdict: 'passed', source: 'deduction' }]);
    expect(await history(backofficeId)).toEqual([{ injectId: 'inject-new', verdict: 'passed', source: 'deduction' }]);
  });

  it('names the OpenAEV tenant and kind of the asset on its sources and on the findings the check imported', async () => {
    await db.insert(supportingAssetSources).values({
      id: uuidv7(), tenantId, supportingAssetId: portalId,
      connectorId, sourceAssetId: 'oaev-portal', reportedCategoryId: 'host',
    });
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], LEGACY_TLS10)])]));

    const asset = await services.withOrigin(adminOrigin).supportingAssets.getSupportingAsset(portalId);
    expect(asset?.sources.find((source) => source.connectorId === connectorId)).toMatchObject({ openaevTenantId: 'oaev-tenant', openaevAssetIsEndpoint: true });
    const [misconfiguration] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .where(and(eq(assetEvidence.supportingAssetId, portalId), isNotNull(assetEvidence.misconfigurationKind)));
    const detail = await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(misconfiguration.id);
    expect(detail?.sources).toEqual([expect.objectContaining({ connectorId, openaevTenantId: 'oaev-tenant' })]);
  });

  it('names the OpenAEV tenant of the source first seen on a finding of an asset two OpenAEV tenants report', async () => {
    await services.withOrigin(connectorOrigin).openaevConnector.upsertAssets({
      connectorId,
      assets: [{ sourceAssetId: 'oaev-portal-elsewhere', openaevTenantId: 'oaev-other-tenant', needsDescriptionFetch: false, isEndpoint: true }],
    });
    await db.insert(supportingAssetSources).values([
      { id: uuidv7(), tenantId, supportingAssetId: portalId, connectorId, sourceAssetId: 'oaev-portal', reportedCategoryId: 'host', firstSeenAt: hoursAgo(2) },
      { id: uuidv7(), tenantId, supportingAssetId: portalId, connectorId, sourceAssetId: 'oaev-portal-elsewhere', reportedCategoryId: 'host', firstSeenAt: hoursAgo(48) },
    ]);
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], LEGACY_TLS10)])]));

    const [misconfiguration] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .where(and(eq(assetEvidence.supportingAssetId, portalId), isNotNull(assetEvidence.misconfigurationKind)));
    const detail = await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(misconfiguration.id);
    expect(detail?.sources).toEqual([expect.objectContaining({ openaevTenantId: 'oaev-other-tenant' })]);
  });

  it('shows a verdict to its own tenant only', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] })]));
    const other = await createTenantWithAdmin(services);

    expect(await services.withOrigin(other.origin).openaevConnector.getLatestCheckVerdict(portalId, 'tls-pqc')).toBeNull();
  });

  it('writes nothing when the same results are synced again', async () => {
    const openaev = fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [], { 'oaev-portal': [warning] })]);
    await sync(openaev);

    const events = await recordDataChanges(() => sync(openaev));

    expect(events.filter(({ table }) => table === 'openaev_check_verdicts')).toEqual([]);
  });
});
