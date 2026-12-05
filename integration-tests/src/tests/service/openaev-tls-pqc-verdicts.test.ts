import type { EventOrigin } from '@app/module';
import { openaevCheckVerdicts } from '@app/module';
import type { OpenaevExecutionTrace, OpenaevInjectDetail, OpenaevInjectFinding } from '@app/back/src/features/openaev-sync/openaev-tls-pqc';
import type { OpenaevTlsPqcClient } from '@app/back/src/features/openaev-sync/openaev-tls-pqc-client';
import { syncTlsPqcChecks } from '@app/back/src/features/openaev-sync/openaev-tls-pqc-phase';
import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { recordDataChanges } from '../../helpers/replayed-sync';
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
    searchAtomicTestings: () => Promise.resolve(page(checks.map(({ inject }) => ({ inject_id: inject.inject_id, inject_type: 'openaev_tls_pqc', inject_updated_at: new Date().toISOString() })))),
    searchFinishedSimulations: () => Promise.resolve(page([])),
    searchSimulationInjects: () => Promise.resolve(page([])),
    getInject: (_tenantId: string, injectId: string) => Promise.resolve(byId(injectId).inject),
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

const finding = (assetIds: Array<string>): OpenaevInjectFinding => ({
  finding_id: uuidv7(),
  finding_type: 'vulnerability',
  finding_value: 'portal.example:443: TLS 1.3 not supported [no TLS 1.3]',
  finding_assets: assetIds.map((assetId) => ({ asset_id: assetId })),
});

const executed: OpenaevExecutionTrace = { execution_status: 'EXECUTED', execution_message: 'portal.example (asset portal): post-quantum ready (portal.example:443)' };
const warning: OpenaevExecutionTrace = { execution_status: 'WARNING', execution_message: 'portal.example (asset portal): not post-quantum ready (portal.example:443)' };
const skipped: OpenaevExecutionTrace = { execution_status: 'WARNING', execution_message: 'portal: not scanned, no seen IP (target property seen_ip)' };

const hoursAgo = (hours: number): Date => new Date(Date.now() - hours * 3_600_000);

describe('OpenAEV tls-pqc verdicts', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let portalId: string;
  let backofficeId: string;

  const sync = async (client: OpenaevTlsPqcClient) =>
    syncTlsPqcChecks({
      client,
      svc: services.withOrigin(connectorOrigin),
      connectorId,
      openaevTenantId: 'oaev-tenant',
      assetIdMap: new Map([['oaev-portal', portalId], ['oaev-backoffice', backofficeId]]),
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
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
    portalId = await createAsset('portal');
    backofficeId = await createAsset('backoffice');
  });

  it('records the verdict of a targeted asset with the inject, its finish date and its source', async () => {
    const finishedAt = hoursAgo(1);
    await sync(fakeOpenaev([check('inject-1', finishedAt, { assets: ['oaev-portal'] })]));

    expect(await latest(portalId)).toEqual({ verdict: 'passed', source: 'deduction', checkedAt: finishedAt, injectId: 'inject-1', simulationId: null });
  });

  it('reads an executed trace as passed and a warning as failed', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal', 'oaev-backoffice'] }, [], {
      'oaev-portal': [executed],
      'oaev-backoffice': [warning],
    })]));

    expect(await latest(portalId)).toMatchObject({ verdict: 'passed', source: 'trace' });
    expect(await latest(backofficeId)).toMatchObject({ verdict: 'failed', source: 'trace' });
  });

  it('deduces failed for an asset targeted through a group that carries a finding of the inject', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { groups: ['edge'] }, [finding(['oaev-portal'])])], { edge: ['oaev-portal', 'oaev-backoffice'] }));

    expect(await latest(portalId)).toMatchObject({ verdict: 'failed', source: 'deduction' });
    expect(await latest(backofficeId)).toMatchObject({ verdict: 'passed', source: 'deduction' });
  });

  it('deduces skipped for an asset the trace of skipped targets names', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [], { 'oaev-portal': [skipped] })]));

    expect(await latest(portalId)).toMatchObject({ verdict: 'skipped', source: 'deduction' });
  });

  it('gives no verdict to a target with no asset, nor to an asset no check targeted', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding([])])]));

    expect(await latest(portalId)).toMatchObject({ verdict: 'passed' });
    expect(await latest(backofficeId)).toBeNull();
    expect(await db.select().from(openaevCheckVerdicts)).toHaveLength(1);
  });

  it('keeps the trace over a deduction of the same inject, whichever sync brought it first', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'])])]));
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'])], { 'oaev-portal': [executed] })]));
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'])])]));

    expect(await history(portalId)).toEqual([{ injectId: 'inject-1', verdict: 'passed', source: 'trace' }]);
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
