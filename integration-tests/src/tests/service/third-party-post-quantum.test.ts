import type { CheckVerdictInput, EventOrigin, MisconfigurationKind } from '@app/module';
import {
  assetEvidence,
  AttackOutcome_HarvestNowDecryptLater,
  controlCapabilities,
  crqFailingFixWhatIfResults,
  openaevAssets,
  openaevCheckVerdicts,
  supportingAssetSources,
  supportToPrimaryLinks,
  thirdPartyAssets,
  threatAnalysisOutcomeProbabilities,
} from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AttackRunScenario } from '../../helpers/attack-run-scenario';
import { recomputeAttackOutcomeMixtures } from '../../helpers/attack-outcome-mixtures';
import { runAttackRun, seedAttackRunScenario } from '../../helpers/attack-run-scenario';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

/**
 * A third party's endpoints with their post-quantum verdicts and misconfigurations, and the third party's
 * "ask the third party" lever in the harvest now, decrypt later scenario whose data they carry.
 */
// CI runs the engine about twice as slowly as a workstation.
describe('a third party\'s post-quantum readout', { timeout: 120_000 }, () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let tenantId: string;
  let connectorId: string;
  let scenario: AttackRunScenario;
  let thirdPartyId: string;

  const scoped = () => services.withOrigin(adminOrigin);
  const crownJewel = (index: number) => scenario.assetIdByName.get(`Crown jewel ${index}`)!;

  const recordVerdict = async (
    supportingAssetId: string, verdict: CheckVerdictInput['verdict'], checkedAt: Date, test: { injectId?: string, simulationId?: string } = {},
  ) => {
    await services.withOrigin(connectorOrigin).openaevConnector.recordCheckVerdicts({
      connectorId,
      verdicts: [{
        supportingAssetId,
        openaevAssetId: `oaev-${supportingAssetId}`,
        checkName: 'tls-pqc',
        injectId: test.injectId ?? uuidv7(),
        simulationId: test.simulationId ?? null,
        openaevScenarioId: null,
        verdict,
        source: 'trace',
        checkedAt,
      }],
    });
  };

  const synchronisedFromOpenaev = async (supportingAssetId: string, openaevTenantId: string) => {
    await db.insert(openaevAssets).values({
      tenantId, connectorId, sourceAssetId: `oaev-${supportingAssetId}`, openaevTenantId, needsDescriptionFetch: false, isEndpoint: true,
    });
    await db.insert(supportingAssetSources).values({
      id: uuidv7(), supportingAssetId, tenantId, connectorId, sourceAssetId: `oaev-${supportingAssetId}`, reportedCategoryId: 'host',
    });
  };

  const misconfiguration = async (supportingAssetId: string, kind: MisconfigurationKind, port: number | null = 443) => {
    const id = uuidv7();
    await db.insert(assetEvidence).values({
      id, tenantId, supportingAssetId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: kind, misconfigurationPort: port,
    });
    return id;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    scenario = await seedAttackRunScenario(services, adminOrigin, tenantId, { attackOutcome: AttackOutcome_HarvestNowDecryptLater });
    await db.update(supportToPrimaryLinks).set({ roles: ['transmits'] }).where(eq(supportToPrimaryLinks.primaryAssetId, scenario.primaryAssetId));
    // The seeded actors meet neither the harvest rule nor carry its label, so they are admitted by a judged probability.
    await db.update(threatAnalysisOutcomeProbabilities).set({ probability: 0.95, judged: true }).where(and(
      eq(threatAnalysisOutcomeProbabilities.tenantId, tenantId),
      eq(threatAnalysisOutcomeProbabilities.attackOutcomeId, scenario.attackOutcomeId),
    ));
    await recomputeAttackOutcomeMixtures(services, tenantId);
    const [pqc] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'DIT-PQC'));
    await scoped().controlCapabilities.upsertAssessment(pqc.id, 'L1', 'L1', null);
    const serviceAccountId = uuidv7();
    await scoped().serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped().integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await scoped().integrationSettings.getConnectorId('openaev'))!;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    thirdPartyId = uuidv7();
    await scoped().thirdParties.createThirdParty({ id: thirdPartyId, name: 'Payroll Cloud', description: null, relationship: 'provider', domains: [], openctiOrganizationStixId: null });
    // The service accepts OpenAEV assets only; the fixture's crown jewels come from no connector.
    await db.insert(thirdPartyAssets).values([1, 2, 3].map((index) => ({ tenantId, thirdPartyId, supportingAssetId: crownJewel(index) })));
  });

  it('should read each endpoint\'s latest verdict, a later skip keeping the failure it counts, and its open misconfigurations', async () => {
    await recordVerdict(crownJewel(1), 'failed', new Date('2026-11-01T00:00:00Z'));
    await recordVerdict(crownJewel(1), 'skipped', new Date('2026-11-05T00:00:00Z'));
    await recordVerdict(crownJewel(2), 'passed', new Date('2026-11-02T00:00:00Z'));
    const open = await misconfiguration(crownJewel(1), 'no_hybrid_key_exchange');
    const dismissed = await misconfiguration(crownJewel(1), 'legacy_protocol');
    await db.update(assetEvidence).set({ currentState: 'dismissed' }).where(eq(assetEvidence.id, dismissed));

    const readout = (await scoped().crqIndicators.getThirdPartyPostQuantum(thirdPartyId))!;
    const endpointOf = (index: number) => readout.endpoints.find((endpoint) => endpoint.id === crownJewel(index))!;

    expect(endpointOf(1).checks).toEqual([{
      checkName: 'tls-pqc',
      verdict: 'skipped',
      source: 'trace',
      checkedAt: new Date('2026-11-05T00:00:00Z'),
      counted: { verdict: 'failed', checkedAt: new Date('2026-11-01T00:00:00Z') },
      injectId: expect.any(String),
      simulationId: null,
      openaevAssetId: `oaev-${crownJewel(1)}`,
      openaevTenantId: null,
      openaevAssetIsEndpoint: false,
      injectGone: false,
    }]);
    expect(endpointOf(1).misconfigurations).toEqual([{ id: open, check: 'tls-pqc', kind: 'no_hybrid_key_exchange', port: 443 }]);
    expect(endpointOf(2).checks).toMatchObject([{ verdict: 'passed', counted: { verdict: 'passed' } }]);
    expect(endpointOf(3).checks).toEqual([]);
  });

  it('should carry each endpoint\'s OpenAEV asset and the test behind its latest verdict, a relaunched one marked gone', async () => {
    await synchronisedFromOpenaev(crownJewel(1), 'oaev-tenant');
    await recordVerdict(crownJewel(1), 'failed', new Date('2026-11-01T00:00:00Z'), { injectId: 'inject-old' });
    await recordVerdict(crownJewel(1), 'failed', new Date('2026-11-26T00:00:00Z'), { injectId: 'inject-1', simulationId: 'simulation-1' });
    await recordVerdict(crownJewel(2), 'passed', new Date('2026-11-02T00:00:00Z'), { injectId: 'inject-2' });
    await db.update(openaevCheckVerdicts).set({ injectGoneAt: new Date() }).where(eq(openaevCheckVerdicts.injectId, 'inject-2'));

    const readout = (await scoped().crqIndicators.getThirdPartyPostQuantum(thirdPartyId))!;
    const endpointOf = (index: number) => readout.endpoints.find((endpoint) => endpoint.id === crownJewel(index))!;

    expect(endpointOf(1).openaevAsset).toEqual({ assetId: `oaev-${crownJewel(1)}`, openaevTenantId: 'oaev-tenant', isEndpoint: true });
    expect(endpointOf(1).checks).toMatchObject([{
      injectId: 'inject-1',
      simulationId: 'simulation-1',
      openaevAssetId: `oaev-${crownJewel(1)}`,
      openaevTenantId: 'oaev-tenant',
      openaevAssetIsEndpoint: true,
      injectGone: false,
    }]);
    expect(endpointOf(2).openaevAsset).toBeNull();
    expect(endpointOf(2).checks).toMatchObject([{ injectId: 'inject-2', simulationId: null, injectGone: true }]);
    expect(endpointOf(3)).toMatchObject({ openaevAsset: null, checks: [] });
  });

  it('should give each harvest scenario the third party\'s own lever, with its failing endpoints carrying the data', async () => {
    await recordVerdict(crownJewel(1), 'failed', new Date());
    await recordVerdict(crownJewel(2), 'failed', new Date());
    await recordVerdict(crownJewel(3), 'passed', new Date());

    const before = (await scoped().crqIndicators.getThirdPartyPostQuantum(thirdPartyId))!;
    expect(before.scenarios).toMatchObject([{ id: scenario.riskScenarioId, lever: { state: 'not-computed' } }]);

    await runAttackRun(services, adminOrigin, scenario.riskScenarioId, tenantId);
    const [stored] = await db.select().from(crqFailingFixWhatIfResults).where(eq(crqFailingFixWhatIfResults.thirdPartyId, thirdPartyId));
    const [lever] = (await scoped().crqIndicators.getThirdPartyPostQuantum(thirdPartyId))!.scenarios;

    expect(lever).toMatchObject({
      id: scenario.riskScenarioId,
      organizationId: scenario.organizationId,
      controlName: expect.any(String),
      lever: { state: 'amount', failingAssets: 2, mean: stored.aleReductionMean },
      olderThanHeadline: false,
    });
    expect(lever.failingEndpointIds.toSorted()).toEqual([crownJewel(1), crownJewel(2)].toSorted());
    expect(lever.aleMean).toBeGreaterThan(0);
  });

  it('should answer nothing for a third party the caller cannot read', async () => {
    const other = await createTenantWithAdmin(services);

    expect(await services.withOrigin(other.origin).crqIndicators.getThirdPartyPostQuantum(thirdPartyId)).toBeNull();
  });
});
