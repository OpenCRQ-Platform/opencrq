import type { EventOrigin } from '@app/module';
import { assetEvidence, assetEvidenceHistory, assetEvidenceSources, controlValidationRepository, OPEN_ESTATE } from '@app/module';
import { and, asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, techniqueMessage } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const OPENAEV_ASSET = 'oaev-asset-7';
const TECHNIQUE = 'T1003';
const CREDENTIAL_THEFT = 'scenario-credential-theft';
const LATERAL_MOVEMENT = 'scenario-lateral-movement';
const LINK_1 = 'https://openaev.test/injects/inject-1';
const LINK_2 = 'https://openaev.test/injects/inject-2';

const daysAgo = (days: number): Date => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

describe('an observation keeps its own campaign', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let openaev: { origin: EventOrigin, id: string };
  let assetId: string;

  /** What a message names of its campaign beyond its id, and the link of the page where its result is read. */
  interface Named {
    name?: string,
    link?: string,
  }

  const message = (scenario: string, observedAt: Date, named: Named = {}, passed = false, evidence = passed ? 'Prevented by EDR' : 'Not prevented by EDR') => techniqueMessage({
    id: `${OPENAEV_ASSET}:${TECHNIQUE}:prevention:EDR:${scenario}`, assetId, observedAt, technique: TECHNIQUE, tested: 'prevent', platformType: 'EDR', scenario, passed,
    evidence,
    ...(named.name === undefined ? {} : { campaignName: named.name }),
    ...(named.link === undefined ? {} : { link: named.link }),
  });

  const test = (...args: Parameters<typeof message>) => fileObservations(services.withOrigin(openaev.origin), openaev.id, [message(...args)]);

  const outcomeOf = async (...args: Parameters<typeof message>) =>
    (await services.withOrigin(openaev.origin).supportingAssets.applyObservations(openaev.id, [message(...args)])).map(({ answer }) => answer.outcome);

  const stored = () => db
    .select({
      campaignId: assetEvidenceSources.campaignId,
      campaignName: assetEvidenceSources.campaignName,
      link: assetEvidenceSources.link,
      reason: assetEvidenceSources.reason,
      updatedAt: assetEvidenceSources.updatedAt,
    })
    .from(assetEvidenceSources)
    .where(eq(assetEvidenceSources.tenantId, tenantId))
    .orderBy(asc(assetEvidenceSources.campaignId));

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

  it('should read back the campaign name and the link its latest message named', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { name: 'Credential theft', link: LINK_1 });

    expect(await stored()).toEqual([expect.objectContaining({ campaignId: CREDENTIAL_THEFT, campaignName: 'Credential theft', link: LINK_1 })]);
    const read = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(await findingId());
    expect(read?.observations.map(({ campaign, link }) => ({ campaign, link }))).toEqual([{ campaign: 'Credential theft', link: LINK_1 }]);
  });

  it('should clear them on a later message naming none, the campaign id staying its key', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { name: 'Credential theft', link: LINK_1 });
    await test(CREDENTIAL_THEFT, new Date('2026-11-03T10:00:00Z'));

    expect(await stored()).toEqual([expect.objectContaining({ campaignId: CREDENTIAL_THEFT, campaignName: null, link: null })]);
    const read = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(await findingId());
    expect(read?.observations.map(({ scope, campaign }) => ({ scope, campaign }))).toEqual([{ scope: 'web-01', campaign: CREDENTIAL_THEFT }]);
  });

  it('should change none on an older message, and nothing at all on the same message again', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { name: 'Credential theft', link: LINK_2 });
    const [before] = await stored();

    expect(await outcomeOf(CREDENTIAL_THEFT, new Date('2026-11-01T10:00:00Z'), { name: 'Credential theft (old name)', link: LINK_1 })).toEqual(['ignored']);
    expect(await stored()).toEqual([before]);

    await outcomeOf(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { name: 'Credential theft', link: LINK_2 });
    expect(await stored()).toEqual([before]);
  });

  it('should keep the campaign name as sent, change nothing on the same message again or an older one, and clear it on a newer one naming none', async () => {
    const spring = { name: 'Spring drill', link: LINK_1 };
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), spring);
    const [sent] = await stored();
    expect(sent).toMatchObject({ campaignName: 'Spring drill', link: LINK_1 });

    await outcomeOf(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), spring);
    expect(await stored()).toEqual([sent]);

    expect(await outcomeOf(CREDENTIAL_THEFT, new Date('2026-11-01T10:00:00Z'), { ...spring, name: 'Winter drill' })).toEqual(['ignored']);
    expect(await stored()).toEqual([sent]);

    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { ...spring, name: 'Spring drill, replayed' });
    const [renamed] = await stored();
    expect(renamed).toEqual({ ...sent, campaignName: 'Spring drill, replayed', updatedAt: expect.any(Date) });
    expect(renamed.updatedAt.getTime()).toBeGreaterThan(sent.updatedAt.getTime());

    await test(CREDENTIAL_THEFT, new Date('2026-11-03T10:00:00Z'), { link: LINK_2 });
    expect(await stored()).toEqual([expect.objectContaining({ campaignName: null, link: LINK_2 })]);
  });

  it('should change the campaign name and the link on a second run with the same result, never the reason', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { name: 'Spring drill', link: LINK_1 });
    await test(CREDENTIAL_THEFT, new Date('2026-11-09T10:00:00Z'), { name: 'Autumn drill', link: LINK_2 });

    expect(await stored()).toEqual([expect.objectContaining({ campaignName: 'Autumn drill', link: LINK_2, reason: 'Not prevented by EDR' })]);
  });

  it('should word a history line with the campaign named when it is written, which a later name never rewrites', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { name: 'Spring drill' });
    const [opened] = await historyLines();
    expect(opened).toMatchObject({ state: 'applicable', reason: 'Not prevented by EDR in campaign Spring drill' });

    await test(CREDENTIAL_THEFT, new Date('2026-11-09T10:00:00Z'), { name: 'Autumn drill' });
    expect(await historyLines()).toEqual([opened]);

    await test(CREDENTIAL_THEFT, new Date('2026-11-16T10:00:00Z'), { name: 'Winter drill' }, true);
    expect(await historyLines()).toEqual([opened, expect.objectContaining({ state: 'dismissed', reason: 'Prevented by EDR in campaign Winter drill' })]);
  });

  it('should word a history line as the reason alone when the campaign has no name or a blank one', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), {});
    await test(CREDENTIAL_THEFT, new Date('2026-11-09T10:00:00Z'), { name: ' ' }, true);

    expect((await historyLines()).map(({ reason }) => reason)).toEqual(['Not prevented by EDR', 'Prevented by EDR']);
  });

  it('should read each campaign that tested a finding through its own observation, whichever wrote the finding', async () => {
    await test(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z'), { name: 'Credential theft', link: LINK_1 });
    await test(LATERAL_MOVEMENT, new Date('2026-11-03T10:00:00Z'), { name: 'Lateral movement', link: LINK_2 }, true);
    const evidenceId = await findingId();

    const read = await services.withOrigin(adminOrigin).supportingAssets.listEvidenceObservations(evidenceId);
    expect(read?.observations.map(({ campaign, link }) => ({ campaign, link })).toSorted((a, b) => (a.campaign ?? '').localeCompare(b.campaign ?? ''))).toEqual([
      { campaign: 'Credential theft', link: LINK_1 },
      { campaign: 'Lateral movement', link: LINK_2 },
    ]);
    const runs = await controlValidationRepository.findValidationEvidence(repositoryContextOf(db, adminOrigin), OPEN_ESTATE);
    expect(runs.map(({ sourceScenarioId }) => sourceScenarioId).toSorted()).toEqual([CREDENTIAL_THEFT, LATERAL_MOVEMENT]);
  });

  it('should make two observations of one finding from one test id sent in two campaigns, and close one campaign without the other', async () => {
    const id = `${OPENAEV_ASSET}:${TECHNIQUE}:prevention:EDR`;
    const inCampaign = (campaignId: string, observedAt: Date) => techniqueMessage({
      id, assetId, observedAt, technique: TECHNIQUE, tested: 'prevent', platformType: 'EDR', scenario: campaignId, passed: false,
    });
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [inCampaign(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z')), inCampaign(LATERAL_MOVEMENT, new Date('2026-11-03T10:00:00Z'))]);

    const findings = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId));
    expect(findings).toHaveLength(1);
    const observations = async () => (await db
      .select({ sourceFindingId: assetEvidenceSources.sourceFindingId, campaignId: assetEvidenceSources.campaignId, status: assetEvidenceSources.status })
      .from(assetEvidenceSources)
      .where(eq(assetEvidenceSources.tenantId, tenantId))
      .orderBy(asc(assetEvidenceSources.campaignId)));
    expect(await observations()).toEqual([
      { sourceFindingId: id, campaignId: CREDENTIAL_THEFT, status: 'open' },
      { sourceFindingId: id, campaignId: LATERAL_MOVEMENT, status: 'open' },
    ]);

    await new Promise((resolve) => setTimeout(resolve, 20));
    await services.withOrigin(openaev.origin).supportingAssets.applyStatement({
      connectorId: openaev.id, pairs: [{ supportingAssetId: assetId, campaignId: CREDENTIAL_THEFT }], asOf: new Date(), reason: 'No longer reported by OpenAEV',
    });

    expect((await observations()).map(({ campaignId, status }) => [campaignId, status])).toEqual([[CREDENTIAL_THEFT, 'retired'], [LATERAL_MOVEMENT, 'open']]);
  });

  it('should refuse a message naming a provenance field of the old model', async () => {
    const old = Object.assign(message(CREDENTIAL_THEFT, new Date('2026-11-02T10:00:00Z')), { provenance: { scenario: 'Credential theft', run: 'run-1', inject: 'inject-1' } });

    const answers = await services.withOrigin(openaev.origin).supportingAssets.applyObservations(openaev.id, [old]);

    expect(answers.map(({ answer }) => answer)).toEqual([{ outcome: 'refused', reason: 'invalid_message' }]);
    expect(await stored()).toEqual([]);
  });

  it('should read the results of the latest run of a finding\'s campaign on its list as on its page, a same-state run moving no finding', async () => {
    const expectation = (tested: 'prevent' | 'detect', observedAt: Date, run: string, passed: boolean) => techniqueMessage({
      id: `${OPENAEV_ASSET}:${TECHNIQUE}:${tested}:EDR:${CREDENTIAL_THEFT}`, assetId, observedAt, technique: TECHNIQUE, tested, platformType: 'EDR',
      scenario: CREDENTIAL_THEFT, passed, campaignName: 'Credential theft', link: `https://openaev.test/injects/${run}`,
    });
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [
      expectation('prevent', daysAgo(3), 'run-1', false),
      expectation('detect', daysAgo(3), 'run-1', true),
    ]);
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [
      expectation('prevent', daysAgo(2), 'run-2', false),
      expectation('detect', daysAgo(2), 'run-2', false),
    ]);
    const [prevention] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .where(and(eq(assetEvidence.tenantId, tenantId), eq(assetEvidence.expectationType, 'prevention')));

    const [listed] = await services.withOrigin(adminOrigin).controlValidation.getTestExpectationResults([prevention.id]);
    const page = await services.withOrigin(adminOrigin).controlValidation.getExpectationFindingReading(prevention.id);

    expect(listed).toEqual({ evidenceId: prevention.id, prevention: 'got_through', detection: 'got_through' });
    expect(page?.expectations.map(({ expectationType, result }) => ({ expectationType, verdict: result?.verdict }))).toEqual([
      { expectationType: 'prevention', verdict: 'got_through' },
      { expectationType: 'detection', verdict: 'got_through' },
    ]);
  });

  it('should cast one vote per asset for a test naming no campaign that two assets reported', async () => {
    const [otherAssetId] = [...(await services.withOrigin(openaev.origin).supportingAssets.bulkUpsertAssets([{
      name: 'web-03', exposure: 'internet_facing', categoryId: 'host', connectorId: openaev.id, source: 'openaev',
      sourceAssetId: 'oaev-asset-9', criticality: 'high', firstSeenAt: new Date(), lastSeenAt: new Date(),
      properties: { family: 'machine', hostname: 'web-03.corp.example' },
    }])).values()];
    const uncampaigned = (onAsset: string, observedAt: Date) => techniqueMessage({
      id: `${onAsset}:${TECHNIQUE}:prevention:EDR`, assetId: onAsset, observedAt, technique: TECHNIQUE, tested: 'prevent', platformType: 'EDR',
    });
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [uncampaigned(assetId, daysAgo(4))]);
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [uncampaigned(otherAssetId, daysAgo(3))]);
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [uncampaigned(assetId, daysAgo(1)), uncampaigned(otherAssetId, daysAgo(1))]);
    const capabilities = await services.withOrigin(adminOrigin).controlCapabilities.getControlCapabilities();
    const edr = capabilities.find((capability) => capability.externalId === 'EDR')!.id;

    const detail = await services.withOrigin(adminOrigin).controlValidation.getControlValidation(edr);

    expect(detail.cells).toEqual([expect.objectContaining({ techniqueExternalId: TECHNIQUE, function: 'prevent', totalVotes: 2 })]);
  });
});
