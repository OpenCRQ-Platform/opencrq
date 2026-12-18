import type { EventOrigin, ObservationMessage, ObservationResult } from '@app/module';
import { assetEvidence, assetEvidenceVerdicts, OBSERVATION_MESSAGE_VERSION, portMetadata } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, testingConnectorOf } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const minutesAgo = (minutes: number): Date => new Date(Date.now() - minutes * 60_000);

const checkMessage = (fixture: { id: string, assetId: string, result: ObservationResult, port?: number, observedAt?: Date }): ObservationMessage => ({
  version: OBSERVATION_MESSAGE_VERSION,
  id: fixture.id,
  observedAt: fixture.observedAt ?? minutesAgo(5),
  asset: { assetId: fixture.assetId },
  kind: 'compliance_check',
  status: 'open',
  subject: { name: 'Hybrid key exchange' },
  result: fixture.result,
  compliance: { controls: [{ control: 'DIT-PQC' }] },
  ...(fixture.port === undefined ? {} : { metadata: [portMetadata(fixture.port)] }),
});

const attackMessage = (fixture: { id: string, assetId: string, result: ObservationResult, campaign: string, observedAt?: Date }): ObservationMessage => ({
  version: OBSERVATION_MESSAGE_VERSION,
  id: fixture.id,
  observedAt: fixture.observedAt ?? minutesAgo(5),
  asset: { assetId: fixture.assetId },
  kind: 'attack_simulation',
  status: 'open',
  test: { control: 'EDR', function: 'prevent', technique: 'T1027' },
  result: fixture.result,
  provenance: { campaign: { id: fixture.campaign } },
});

describe('a test that ran and could not tell', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let assetId: string;
  let connectorId: string;

  const scoped = () => services.withOrigin(adminOrigin);
  const file = (messages: Array<ObservationMessage>) => fileObservations(scoped(), connectorId, messages);

  const findingOf = async () => {
    const [finding, ...others] = await db
      .select({
        id: assetEvidence.id,
        state: assetEvidence.currentState,
        origin: assetEvidence.currentStateOrigin,
        latestExposed: assetEvidence.latestVerdictExposed,
        latestObservedAt: assetEvidence.latestVerdictObservedAt,
      })
      .from(assetEvidence)
      .where(eq(assetEvidence.tenantId, tenantId));
    expect(others).toEqual([]);
    return finding;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    assetId = uuidv7();
    await scoped().supportingAssets.createSupportingAsset({ id: assetId, name: 'portal', description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host' });
    connectorId = await testingConnectorOf(services, adminOrigin);
  });

  it('should file a check that could not tell as undetermined, exposing nothing, its logged verdict saying neither', async () => {
    await file([checkMessage({ id: 'portal:443', assetId, result: 'warning' })]);

    const finding = await findingOf();
    expect(finding).toMatchObject({ state: 'dismissed', origin: 'undetermined', latestExposed: null });
    expect(finding.latestObservedAt).not.toBeNull();
    expect(await db.select({ isExposed: assetEvidenceVerdicts.isExposed }).from(assetEvidenceVerdicts).where(eq(assetEvidenceVerdicts.assetEvidenceId, finding.id)))
      .toEqual([{ isExposed: null }]);
    expect(await scoped().supportingAssets.listEvidenceRuns({ evidenceId: finding.id, limit: 10 }))
      .toEqual([expect.objectContaining({ isExposed: null })]);
  });

  it('should stop counting the pass a warning replaced, for the finding and for the control it credits', async () => {
    const verdict = () => scoped().crqIndicators.getAssetControlVerdict({ supportingAssetId: assetId, capabilityExternalId: 'DIT-PQC' });
    await file([checkMessage({ id: 'portal:443', assetId, result: 'pass', observedAt: minutesAgo(10) })]);
    expect(await verdict()).toBe('passed');

    await file([checkMessage({ id: 'portal:443', assetId, result: 'warning', observedAt: minutesAgo(5) })]);

    expect(await findingOf()).toMatchObject({ state: 'dismissed', origin: 'undetermined' });
    expect(await verdict()).toBe('untested');
  });

  it.each<[string, ObservationResult, ObservationResult, { state: string, origin: string }]>([
    ['a failure over a warning', 'fail', 'warning', { state: 'applicable', origin: 'exposed' }],
    ['a warning over a pass', 'warning', 'pass', { state: 'dismissed', origin: 'undetermined' }],
  ])('should keep the worst result of two ports of one asset: %s', async (_, first, second, expected) => {
    await file([
      checkMessage({ id: 'portal:443', assetId, result: first, port: 443 }),
      checkMessage({ id: 'portal:8443', assetId, result: second, port: 8443 }),
    ]);

    expect(await findingOf()).toMatchObject(expected);
  });

  it('should list an undetermined finding under its own state, never as passed', async () => {
    await file([checkMessage({ id: 'portal:443', assetId, result: 'warning' })]);

    const listed = await scoped().findingScore.listAssetFindings({
      supportingAssetId: assetId, page: 1, limit: 50, state: null, mitreTechniqueExternalId: null, expectationType: null, evidenceIds: null, search: null, sortBy: 'score', sortDesc: true,
    });
    expect(listed.stateCounts).toMatchObject({ undetermined: 1, passed: 0, applicable: 0 });
  });

  it('should cast no vote from an attack that could not tell, the pass of another campaign still counting', async () => {
    const edrId = (await scoped().controlCapabilities.getControlCapabilities()).find((capability) => capability.externalId === 'EDR')!.id;
    await file([
      attackMessage({ id: 'portal:T1027:a', assetId, result: 'pass', campaign: 'scenario-a', observedAt: minutesAgo(10) }),
      attackMessage({ id: 'portal:T1027:b', assetId, result: 'pass', campaign: 'scenario-b', observedAt: minutesAgo(10) }),
    ]);
    await file([attackMessage({ id: 'portal:T1027:b', assetId, result: 'warning', campaign: 'scenario-b', observedAt: minutesAgo(5) })]);

    expect(await findingOf()).toMatchObject({ state: 'dismissed', origin: 'undetermined' });
    const { cells } = await scoped().controlValidation.getControlValidation(edrId);
    expect(cells).toEqual([expect.objectContaining({ techniqueExternalId: 'T1027', function: 'prevent', validatedVotes: 1, totalVotes: 1 })]);
  });
});
