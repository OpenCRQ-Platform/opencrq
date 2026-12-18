import { buildExpectationMessages } from '@app/back/src/features/openaev-sync/legacy/openaev-legacy-mapping';
import type { EventOrigin } from '@app/module';
import { assetEvidenceSources } from '@app/module';
import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { techniqueMessage, tlsPqcMessage } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const OPENAEV_ASSET = 'oaev-asset-7';
const SCENARIO = 'scenario-hndl-3';
const TECHNIQUE = 'T1003';
const CHECK_ID = `${OPENAEV_ASSET}:tls-pqc:no_tls13:443`;

const day = (n: number) => new Date(Date.UTC(2026, 11, n, 10));

describe('a test a connector sends as an expectation', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let openaev: { origin: EventOrigin, id: string };
  let assetId: string;

  const checkMessage = (isExposed: boolean, observedAt: Date, kind: 'no_tls13' | 'weak_certificate' = 'no_tls13') => tlsPqcMessage({
    id: CHECK_ID,
    assetId,
    observedAt,
    scope: `tls-pqc:${OPENAEV_ASSET}:443`,
    kind,
    port: 443,
    failed: isExposed,
  });
  const techniqueId = () => `${OPENAEV_ASSET}:${TECHNIQUE}:prevention:EDR:${SCENARIO}`;
  const techniqueTestMessage = (isExposed: boolean, observedAt: Date, family = 'EDR') => techniqueMessage({
    id: techniqueId(),
    assetId,
    observedAt,
    technique: TECHNIQUE,
    tested: 'prevent',
    family,
    scenario: SCENARIO,
    passed: !isExposed,
  });
  const send = (messages: Parameters<ReturnType<typeof services.withOrigin>['supportingAssets']['applyObservations']>[1]) =>
    services.withOrigin(openaev.origin).supportingAssets.applyObservations(openaev.id, messages);
  const observations = async () => (await db
    .select({ assetEvidenceId: assetEvidenceSources.assetEvidenceId, sourceFindingId: assetEvidenceSources.sourceFindingId, status: assetEvidenceSources.status, result: assetEvidenceSources.result })
    .from(assetEvidenceSources)
    .where(eq(assetEvidenceSources.tenantId, tenantId))
    .orderBy(asc(assetEvidenceSources.sourceFindingId)));
  const runsOf = async (sourceFindingId: string) => {
    const [{ assetEvidenceId }] = (await observations()).filter((row) => row.sourceFindingId === sourceFindingId);
    return (await services.withOrigin(adminOrigin).supportingAssets.listEvidenceRuns({ evidenceId: assetEvidenceId, limit: 10 }))
      .map(({ isExposed, observedAt }) => ({ isExposed, observedAt }));
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    const origin: EventOrigin = { type: 'connector', serviceAccountId, tenantId };
    openaev = { origin, id: (await services.withOrigin(origin).integrationSettings.getConnectorId('openaev'))! };
    const assetIds = await services.withOrigin(origin).supportingAssets.bulkUpsertAssets([{
      name: 'web-01', exposure: 'internet_facing', categoryId: 'host', connectorId: openaev.id, source: 'openaev',
      sourceAssetId: OPENAEV_ASSET, criticality: 'high', firstSeenAt: new Date(), lastSeenAt: new Date(),
      properties: { family: 'machine', hostname: 'web-01.corp.example' },
    }]);
    assetId = assetIds.get(OPENAEV_ASSET)!;
  });

  it('stores the result of every new run with one history row each, a fail over a pass of one run, and nothing for a replay or an older run', async () => {
    expect((await send([checkMessage(true, day(1)), techniqueTestMessage(false, day(1))])).map(({ answer }) => answer.outcome)).toEqual(['accepted', 'accepted']);
    await send([checkMessage(false, day(2)), techniqueTestMessage(false, day(2))]);
    await send([checkMessage(false, day(2)), techniqueTestMessage(false, day(2))]);
    expect((await send([checkMessage(true, day(1)), techniqueTestMessage(true, day(1))])).map(({ answer }) => answer)).toEqual([
      { outcome: 'ignored', reason: 'older' },
      { outcome: 'ignored', reason: 'older' },
    ]);
    await send([checkMessage(true, day(3)), checkMessage(false, day(3))]);

    expect((await observations()).map(({ sourceFindingId, status, result }) => ({ sourceFindingId, status, result }))).toEqual([
      { sourceFindingId: techniqueId(), status: 'open', result: 'pass' },
      { sourceFindingId: CHECK_ID, status: 'open', result: 'fail' },
    ]);
    expect(await runsOf(CHECK_ID)).toEqual([
      { isExposed: true, observedAt: day(3) },
      { isExposed: false, observedAt: day(2) },
      { isExposed: true, observedAt: day(1) },
    ]);
    expect(await runsOf(techniqueId())).toEqual([{ isExposed: false, observedAt: day(2) }, { isExposed: false, observedAt: day(1) }]);
  });

  it('files a legacy OpenAEV expectation as a technique test answering its run, on the procedure of its inject', async () => {
    const messages = buildExpectationMessages({
      linkTo: () => null,
      relevant: [{
        inject_expectation_id: 'expectation-1',
        inject_expectation_type: 'PREVENTION',
        inject_expectation_status: 'FAILED',
        inject_expectation_inject: 'inject-1',
        inject_expectation_asset: OPENAEV_ASSET,
        inject_expectation_expected_score: 100,
        inject_expectation_results: [{ sourcePlatform: 'EDR', score: 0 }],
      }],
      assetIdMap: new Map([[OPENAEV_ASSET, assetId]]),
      exerciseInjects: new Map([['inject-1', { techniques: [TECHNIQUE], procedure: { id: 'openaev:contract-1', name: 'Mimikatz' } }]]),
      techniqueNames: new Map([[TECHNIQUE, 'OS Credential Dumping']]),
      scenarioId: SCENARIO,
      scenarioName: null,
      exerciseId: 'exercise-1',
      exerciseUpdatedAt: day(1).toISOString(),
    });

    expect((await send(messages)).map(({ answer }) => answer.outcome)).toEqual(['accepted']);
    expect((await observations()).map(({ sourceFindingId, status, result }) => ({ sourceFindingId, status, result })))
      .toEqual([{ sourceFindingId: `${techniqueId()}:EDR:openaev:contract-1`, status: 'open', result: 'fail' }]);
    expect(await runsOf(`${techniqueId()}:EDR:openaev:contract-1`)).toEqual([{ isExposed: true, observedAt: day(1) }]);
  });

  it('follows an id that comes back on another subject: the old observation retires and the new subject opens', async () => {
    await send([checkMessage(true, day(1)), techniqueTestMessage(true, day(1))]);

    expect((await send([checkMessage(true, day(2), 'weak_certificate'), techniqueTestMessage(true, day(2), 'SIEM')])).map(({ answer }) => answer.outcome))
      .toEqual(['accepted', 'accepted']);

    const held = await observations();
    expect(held.map(({ sourceFindingId, status }) => [sourceFindingId, status]).toSorted()).toEqual([
      [techniqueId(), 'open'],
      [techniqueId(), 'retired'],
      [CHECK_ID, 'open'],
      [CHECK_ID, 'retired'],
    ]);
    expect(new Set(held.map(({ assetEvidenceId }) => assetEvidenceId)).size).toBe(4);
  });
});
