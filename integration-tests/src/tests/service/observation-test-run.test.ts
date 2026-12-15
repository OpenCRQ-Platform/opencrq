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

describe('an observation keeps its own test', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let openaev: { origin: EventOrigin, id: string };
  let assetId: string;

  const message = (scenario: string, observedAt: Date, provenance?: ObservationMessage['provenance'], passed = false) => techniqueMessage({
    id: `${OPENAEV_ASSET}:${TECHNIQUE}:prevention:EDR:${scenario}`, assetId, observedAt, technique: TECHNIQUE, tested: 'prevent', family: 'EDR', scenario, passed,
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
      injectId: assetEvidenceSources.injectId,
      updatedAt: assetEvidenceSources.updatedAt,
    })
    .from(assetEvidenceSources)
    .where(eq(assetEvidenceSources.tenantId, tenantId))
    .orderBy(asc(assetEvidenceSources.scope));

  const findingId = async () => (await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId)))[0].id;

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
