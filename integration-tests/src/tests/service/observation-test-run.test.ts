import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin, ObservationMessage } from '@app/module';
import { assetEvidence, assetEvidenceHistory, assetEvidenceSources, assetEvidenceVerdicts, controlValidationRepository, OPEN_ESTATE } from '@app/module';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, techniqueMessage } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

/** The statements of `0073` that fill the three columns, its triggers disabled and enabled again. */
const backfillStatements = (): Array<string> => {
  const text = readFileSync(join(import.meta.dirname, '../../../../module/src/db/migrations/0073_observation_keeps_its_own_test.sql'), 'utf8');
  const start = text.indexOf('ALTER TABLE "asset_evidence_sources" DISABLE TRIGGER');
  return text.slice(start).split('--> statement-breakpoint').map((statement) => statement.trim()).filter((statement) => statement !== '');
};

const OPENAEV_ASSET = 'oaev-asset-7';
const TECHNIQUE = 'T1003';
const CREDENTIAL_THEFT = 'scenario-credential-theft';
const LATERAL_MOVEMENT = 'scenario-lateral-movement';

const daysAgo = (days: number): Date => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

describe('an observation keeps its own test', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let openaev: { origin: EventOrigin, id: string };
  let assetId: string;

  const message = (scenario: string, observedAt: Date, provenance?: ObservationMessage['provenance'], passed = false, evidence = passed ? 'Prevented by EDR' : 'Not prevented by EDR') => techniqueMessage({
    id: `${OPENAEV_ASSET}:${TECHNIQUE}:prevention:EDR:${scenario}`, assetId, observedAt, technique: TECHNIQUE, tested: 'prevent', family: 'EDR', scenario, passed,
    evidence,
    ...(provenance === undefined ? {} : { provenance }),
  });

  const test = (...args: Parameters<typeof message>) => fileObservations(services.withOrigin(openaev.origin), openaev.id, [message(...args)]);

  const outcomeOf = async (...args: Parameters<typeof message>) =>
    (await services.withOrigin(openaev.origin).supportingAssets.applyObservations(openaev.id, [message(...args)])).map(({ answer }) => answer.outcome);

  const stored = () => db
    .select({
      scope: assetEvidenceSources.scope,
      scenarioName: assetEvidenceSources.scenarioName,
      runId: assetEvidenceSources.runId,
      runName: assetEvidenceSources.runName,
      injectId: assetEvidenceSources.injectId,
      reason: assetEvidenceSources.reason,
      updatedAt: assetEvidenceSources.updatedAt,
    })
    .from(assetEvidenceSources)
    .where(eq(assetEvidenceSources.tenantId, tenantId))
    .orderBy(asc(assetEvidenceSources.scope));

  const findingId = async () => (await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId)))[0].id;

  const historyLines = async () => (await db.select({ id: assetEvidenceHistory.id, state: assetEvidenceHistory.state, reason: assetEvidenceHistory.reason })
    .from(assetEvidenceHistory)
    .where(eq(assetEvidenceHistory.tenantId, tenantId))
    .orderBy(asc(assetEvidenceHistory.stateChangedAt), asc(assetEvidenceHistory.id)));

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
    const assetIds = await services.withOrigin(openaev.origin).supportingAssets.bulkUpsertAssets([{
      name: 'web-01', exposure: 'internet_facing', categoryId: 'host', connectorId: openaev.id, source: 'openaev',
      sourceAssetId: OPENAEV_ASSET, criticality: 'high', firstSeenAt: new Date(), lastSeenAt: new Date(),
      properties: { family: 'machine', hostname: 'web-01.corp.example' },
    }]);
    assetId = assetIds.get(OPENAEV_ASSET)!;
  });

  it('should read back the scenario name, the run and the inject its latest message named', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-1', inject: 'inject-1' });

    expect(await stored()).toEqual([expect.objectContaining({ scenarioName: 'Credential theft', runId: 'run-1', injectId: 'inject-1' })]);
    const read = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(await findingId());
    expect(read?.observations.map(({ scope, runId, injectId }) => ({ scope, runId, injectId }))).toEqual([{ scope: 'Credential theft', runId: 'run-1', injectId: 'inject-1' }]);
  });

  it('should clear them on a later message naming none, read then by the scenario id', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-1', inject: 'inject-1' });
    await test(CREDENTIAL_THEFT, new Date('2026-11-03T10:00:00Z'));

    expect(await stored()).toEqual([expect.objectContaining({ scenarioName: null, runId: null, injectId: null })]);
    const read = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(await findingId());
    expect(read?.observations.map(({ scope }) => scope)).toEqual([CREDENTIAL_THEFT]);
  });

  it('should change none on an older message, and nothing at all on the same message again', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-2', inject: 'inject-2' });
    const [before] = await stored();

    expect(await outcomeOf(CREDENTIAL_THEFT, new Date('2026-11-01T10:00:00Z'), { scenario: 'Credential theft (old name)', run: 'run-1', inject: 'inject-1' })).toEqual(['ignored']);
    expect(await stored()).toEqual([before]);

    await outcomeOf(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-2', inject: 'inject-2' });
    expect(await stored()).toEqual([before]);
  });

  it('should keep the run name as sent, change nothing on the same message again or an older one, and clear it on a newer one naming none', async () => {
    const spring = { scenario: 'Credential theft', run: 'run-1', runName: 'Spring drill', inject: 'inject-1' };
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), spring);
    const [sent] = await stored();
    expect(sent).toMatchObject({ runId: 'run-1', runName: 'Spring drill' });

    await outcomeOf(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), spring);
    expect(await stored()).toEqual([sent]);

    expect(await outcomeOf(CREDENTIAL_THEFT, new Date('2026-11-01T10:00:00Z'), { ...spring, runName: 'Winter drill' })).toEqual(['ignored']);
    expect(await stored()).toEqual([sent]);

    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { ...spring, runName: 'Spring drill, replayed' });
    const [renamed] = await stored();
    expect(renamed).toEqual({ ...sent, runName: 'Spring drill, replayed', updatedAt: expect.any(Date) });
    expect(renamed.updatedAt.getTime()).toBeGreaterThan(sent.updatedAt.getTime());

    await test(CREDENTIAL_THEFT, new Date('2026-11-03T10:00:00Z'), { scenario: 'Credential theft', run: 'run-2', inject: 'inject-2' });
    expect(await stored()).toEqual([expect.objectContaining({ runId: 'run-2', runName: null })]);
  });

  it('should change the run, the inject and the run name on a second run with the same result, never the reason', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-1', runName: 'Spring drill', inject: 'inject-1' });
    await test(CREDENTIAL_THEFT, new Date('2026-11-09T10:00:00Z'), { scenario: 'Credential theft', run: 'run-2', runName: 'Autumn drill', inject: 'inject-2' });

    expect(await stored()).toEqual([expect.objectContaining({ runId: 'run-2', runName: 'Autumn drill', injectId: 'inject-2', reason: 'Not prevented by EDR' })]);
  });

  it('should word a history line with the run named when it is written, which a later run never rewrites', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-1', runName: 'Spring drill', inject: 'inject-1' });
    const [opened] = await historyLines();
    expect(opened).toMatchObject({ state: 'applicable', reason: 'Not prevented by EDR in simulation Spring drill' });

    await test(CREDENTIAL_THEFT, new Date('2026-11-09T10:00:00Z'), { scenario: 'Credential theft', run: 'run-2', runName: 'Autumn drill', inject: 'inject-2' });
    expect(await historyLines()).toEqual([opened]);

    await test(CREDENTIAL_THEFT, new Date('2026-11-16T10:00:00Z'), { scenario: 'Credential theft', run: 'run-3', runName: 'Winter drill', inject: 'inject-3' }, true);
    expect(await historyLines()).toEqual([opened, expect.objectContaining({ state: 'dismissed', reason: 'Prevented by EDR in simulation Winter drill' })]);
  });

  it('should word a history line as the reason alone when the run has no name or a blank one, the reason of an older message naming it already', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-1', inject: 'inject-1' }, false, 'Not prevented by EDR in simulation Spring drill');
    await test(CREDENTIAL_THEFT, new Date('2026-11-09T10:00:00Z'), { scenario: 'Credential theft', run: 'run-2', runName: ' ', inject: 'inject-2' }, true);

    expect((await historyLines()).map(({ reason }) => reason)).toEqual(['Not prevented by EDR in simulation Spring drill', 'Prevented by EDR']);
  });

  it('should leave a history line written before the run had a place of its own as it reads', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-1', inject: 'inject-1' });
    const [line] = await historyLines();
    const written = 'Not prevented by EDR in simulation Spring drill (inject: Dump LSASS)';
    await db.update(assetEvidenceHistory).set({ reason: written }).where(eq(assetEvidenceHistory.id, line.id));

    await test(CREDENTIAL_THEFT, new Date('2026-11-09T10:00:00Z'), { scenario: 'Credential theft', run: 'run-2', runName: 'Autumn drill', inject: 'inject-2' });
    await test(CREDENTIAL_THEFT, new Date('2026-11-16T10:00:00Z'), { scenario: 'Credential theft', run: 'run-3', runName: 'Winter drill', inject: 'inject-3' }, true);

    expect(await historyLines()).toEqual([{ ...line, reason: written }, expect.objectContaining({ reason: 'Prevented by EDR in simulation Winter drill' })]);
  });

  it('should read each scenario that tested a finding through its own observation, whichever wrote the finding', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-1', inject: 'inject-1' });
    await test(LATERAL_MOVEMENT, new Date('2026-11-03T10:00:00Z'), { scenario: 'Lateral movement', run: 'run-2', inject: 'inject-2' }, true);
    const evidenceId = await findingId();

    const read = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(evidenceId);
    expect(read?.observations.map(({ scope, runId, injectId }) => ({ scope, runId, injectId })).toSorted((a, b) => (a.scope ?? '').localeCompare(b.scope ?? ''))).toEqual([
      { scope: 'Credential theft', runId: 'run-1', injectId: 'inject-1' },
      { scope: 'Lateral movement', runId: 'run-2', injectId: 'inject-2' },
    ]);
    const runs = await controlValidationRepository.findValidationEvidence(repositoryContextOf(db, adminOrigin), OPEN_ESTATE);
    expect(runs.map(({ sourceScenarioId, sourceSimulationId }) => ({ sourceScenarioId, sourceSimulationId })).toSorted((a, b) => (a.sourceScenarioId ?? '').localeCompare(b.sourceScenarioId ?? ''))).toEqual([
      { sourceScenarioId: CREDENTIAL_THEFT, sourceSimulationId: 'run-1' },
      { sourceScenarioId: LATERAL_MOVEMENT, sourceSimulationId: 'run-2' },
    ]);
  });

  it('should read the results of the latest run of a finding\'s scenario on its list as on its page, a same-state run moving no finding', async () => {
    const expectation = (tested: 'prevent' | 'detect', observedAt: Date, inject: string, passed: boolean) => techniqueMessage({
      id: `${OPENAEV_ASSET}:${TECHNIQUE}:${tested}:EDR:${CREDENTIAL_THEFT}`, assetId, observedAt, technique: TECHNIQUE, tested, family: 'EDR',
      scenario: CREDENTIAL_THEFT, passed, provenance: { scenario: 'Credential theft', run: inject.replace('inject', 'run'), inject },
    });
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [
      expectation('prevent', daysAgo(3), 'inject-1', false),
      expectation('detect', daysAgo(3), 'inject-1', true),
    ]);
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [
      expectation('prevent', daysAgo(2), 'inject-2', false),
      expectation('detect', daysAgo(2), 'inject-2', false),
    ]);
    const [prevention] = await db.select({ id: assetEvidence.id, injectId: assetEvidence.sourceInjectId }).from(assetEvidence)
      .where(and(eq(assetEvidence.tenantId, tenantId), eq(assetEvidence.expectationType, 'prevention')));
    expect(prevention.injectId).toBe('inject-1');

    const [listed] = await services.withOrigin(adminOrigin).controlValidation.getTestExpectationResults([prevention.id]);
    const page = await services.withOrigin(adminOrigin).controlValidation.getExpectationFindingReading(prevention.id);

    expect(listed).toEqual({ evidenceId: prevention.id, prevention: 'got_through', detection: 'got_through' });
    expect(page?.expectations.map(({ expectationType, result }) => ({ expectationType, verdict: result?.verdict }))).toEqual([
      { expectationType: 'prevention', verdict: 'got_through' },
      { expectationType: 'detection', verdict: 'got_through' },
    ]);
  });

  it('should cast one vote for a test naming no scenario that two assets last reported in one run, whichever run moved each finding', async () => {
    const [otherAssetId] = [...(await services.withOrigin(openaev.origin).supportingAssets.bulkUpsertAssets([{
      name: 'web-03', exposure: 'internet_facing', categoryId: 'host', connectorId: openaev.id, source: 'openaev',
      sourceAssetId: 'oaev-asset-9', criticality: 'high', firstSeenAt: new Date(), lastSeenAt: new Date(),
      properties: { family: 'machine', hostname: 'web-03.corp.example' },
    }])).values()];
    const unscoped = (onAsset: string, observedAt: Date, run: string) => techniqueMessage({
      id: `${onAsset}:${TECHNIQUE}:prevention:EDR`, assetId: onAsset, observedAt, technique: TECHNIQUE, tested: 'prevent', family: 'EDR', provenance: { run },
    });
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [unscoped(assetId, daysAgo(4), 'run-s1')]);
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [unscoped(otherAssetId, daysAgo(3), 'run-s3')]);
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [unscoped(assetId, daysAgo(1), 'run-s5'), unscoped(otherAssetId, daysAgo(1), 'run-s5')]);
    expect((await db.select({ run: assetEvidence.sourceSimulationId }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId)).orderBy(asc(assetEvidence.sourceSimulationId))).map(({ run }) => run))
      .toEqual(['run-s1', 'run-s3']);
    const capabilities = await services.withOrigin(adminOrigin).controlCapabilities.getControlCapabilities();
    const edr = capabilities.find((capability) => capability.externalId === 'EDR')!.id;

    const detail = await services.withOrigin(adminOrigin).controlValidation.getControlValidation(edr);

    expect(detail.cells).toEqual([expect.objectContaining({ techniqueExternalId: TECHNIQUE, function: 'prevent', totalVotes: 1 })]);
  });

  describe('the migration filling them on the observations already stored', () => {
    const OTHER_ASSET = 'oaev-asset-8';

    /** Empties the three columns as the schema before the migration held them, moving no `updated_at`. */
    const asBeforeTheMigration = async () => {
      await db.execute(sql`ALTER TABLE asset_evidence_sources DISABLE TRIGGER asset_evidence_sources_notify_data_changed`);
      await db.update(assetEvidenceSources).set({ scenarioName: null, runId: null, injectId: null });
      await db.execute(sql`ALTER TABLE asset_evidence_sources ENABLE TRIGGER asset_evidence_sources_notify_data_changed`);
    };

    const migrate = async () => {
      for (const statement of backfillStatements()) {
        await db.execute(sql.raw(statement));
      }
    };

    it('should name each scenario after the finding holding it as its own, and leave an unknown one unnamed', async () => {
      const [otherAssetId] = [...(await services.withOrigin(openaev.origin).supportingAssets.bulkUpsertAssets([{
        name: 'web-02', exposure: 'internet_facing', categoryId: 'host', connectorId: openaev.id, source: 'openaev',
        sourceAssetId: OTHER_ASSET, criticality: 'high', firstSeenAt: new Date(), lastSeenAt: new Date(),
        properties: { family: 'machine', hostname: 'web-02.corp.example' },
      }])).values()];
      // On web-01 the finding is Credential theft's; Lateral movement is the own scenario of web-02's finding alone.
      await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-1', inject: 'inject-1' });
      await test(LATERAL_MOVEMENT, new Date('2026-11-03T10:00:00Z'), { scenario: 'Lateral movement', run: 'run-2', inject: 'inject-2' }, true);
      await test('scenario-unknown', new Date('2026-11-03T10:00:00Z'), { scenario: 'Never a finding\'s own', run: 'run-3', inject: 'inject-3' }, true);
      await fileObservations(services.withOrigin(openaev.origin), openaev.id, [techniqueMessage({
        id: `${OTHER_ASSET}:${TECHNIQUE}:prevention:EDR:${LATERAL_MOVEMENT}`, assetId: otherAssetId, observedAt: new Date('2026-11-03T10:00:00Z'),
        technique: TECHNIQUE, tested: 'prevent', family: 'EDR', scenario: LATERAL_MOVEMENT, provenance: { scenario: 'Lateral movement', run: 'run-2', inject: 'inject-2' },
      })]);
      // A finding filed with no scope is its own scenario's.
      await db.update(assetEvidenceSources).set({ scope: '' }).where(and(eq(assetEvidenceSources.tenantId, tenantId), eq(assetEvidenceSources.scope, LATERAL_MOVEMENT), sql`${assetEvidenceSources.sourceFindingId} like ${`${OTHER_ASSET}:%`}`));
      await asBeforeTheMigration();
      const before = await db.select({ id: assetEvidenceSources.id, updatedAt: assetEvidenceSources.updatedAt }).from(assetEvidenceSources).orderBy(asc(assetEvidenceSources.id));
      const [{ history }] = await db.select({ history: count() }).from(assetEvidenceHistory);

      await migrate();

      const filled = await db
        .select({ asset: sql<string>`split_part(${assetEvidenceSources.sourceFindingId}, ':', 1)`, scope: assetEvidenceSources.scope, scenarioName: assetEvidenceSources.scenarioName })
        .from(assetEvidenceSources)
        .orderBy(asc(assetEvidenceSources.sourceFindingId));
      expect(filled).toEqual([
        { asset: OPENAEV_ASSET, scope: CREDENTIAL_THEFT, scenarioName: 'Credential theft' },
        { asset: OPENAEV_ASSET, scope: LATERAL_MOVEMENT, scenarioName: 'Lateral movement' },
        { asset: OPENAEV_ASSET, scope: 'scenario-unknown', scenarioName: null },
        { asset: OTHER_ASSET, scope: '', scenarioName: 'Lateral movement' },
      ]);
      expect(await db.select({ id: assetEvidenceSources.id, updatedAt: assetEvidenceSources.updatedAt }).from(assetEvidenceSources).orderBy(asc(assetEvidenceSources.id))).toEqual(before);
      expect(await db.select({ history: count() }).from(assetEvidenceHistory)).toEqual([{ history }]);
    });

    it('should name no scenario on an observation of another source, even on a finding naming one', async () => {
      await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { scenario: 'Credential theft', run: 'run-1', inject: 'inject-1' });
      await db.insert(assetEvidenceSources).values({
        id: uuidv7(), tenantId, assetEvidenceId: await findingId(), origin: 'manual', source: 'manual', connectorId: null, sourceFindingId: null, scope: '',
      });
      await asBeforeTheMigration();

      await migrate();

      expect((await db.select({ source: assetEvidenceSources.source, scenarioName: assetEvidenceSources.scenarioName }).from(assetEvidenceSources).orderBy(asc(assetEvidenceSources.source)))).toEqual([
        { source: 'manual', scenarioName: null },
        { source: 'openaev', scenarioName: 'Credential theft' },
      ]);
    });

    it('should take the run and the inject of each observation\'s latest verdict line, and none where it has no line', async () => {
      await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { run: 'run-1', inject: 'inject-1' });
      await test(CREDENTIAL_THEFT, new Date('2026-11-04T10:00:00Z'), { run: 'run-3', inject: 'inject-3' }, true);
      await test(LATERAL_MOVEMENT, new Date('2026-11-03T10:00:00Z'), { run: 'run-2', inject: 'inject-2' }, true);
      await db.delete(assetEvidenceVerdicts).where(sql`${assetEvidenceVerdicts.sourceFindingId} like ${`%:${LATERAL_MOVEMENT}`}`);
      await asBeforeTheMigration();

      await migrate();

      expect((await stored()).map(({ scope, runId, injectId }) => ({ scope, runId, injectId }))).toEqual([
        { scope: CREDENTIAL_THEFT, runId: 'run-3', injectId: 'inject-3' },
        { scope: LATERAL_MOVEMENT, runId: null, injectId: null },
      ]);
    });
  });
});
