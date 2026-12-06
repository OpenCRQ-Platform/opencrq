import type { EventOrigin } from '@app/module';
import {
  assetEvidence,
  AttackOutcome_Espionage,
  AttackOutcome_HarvestNowDecryptLater,
  crqIndicatorRuns,
  deriveSeedId,
  openaevCheckVerdicts,
  openctiStreamObjects,
  organizations,
  PRICE_RUN_PROFILE,
  primaryAssets,
  RiskScenario_HndlCustomerData,
  RiskScenario_HndlCustomerTrafficAssumed,
  RiskScenario_HndlQuantResearchSupplier,
  riskScenarios,
  runPlatformSeed,
  Supplier_LedgerlineAnalytics,
  supportingAssets,
  supportToPrimaryLinks,
  tenants,
  threatAnalyses,
  threatAnalysisOutcomeProbabilities,
  users,
} from '@app/module';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const TEST_ADMIN_EMAIL = 'admin@test.com';
const TEST_ADMIN_PASSWORD = 'TestPass123!';

const HNDL_SCENARIO_IDS = [RiskScenario_HndlCustomerData, RiskScenario_HndlCustomerTrafficAssumed, RiskScenario_HndlQuantResearchSupplier];

const services = createTestServices(db);

/**
 * The harvest now, decrypt later profile lights every surface of the feature on the seeded Acme tenant:
 * the counts below are what the demonstration walks through.
 */
describe('Platform Seed - harvest now, decrypt later profile', { timeout: 120_000 }, () => {
  let origin: EventOrigin;
  let tenantId: string;
  const scoped = () => services.withOrigin(origin);

  beforeAll(async () => {
    await truncateAllTables(db);
    await runPlatformSeed(db, { adminEmail: TEST_ADMIN_EMAIL, adminPassword: TEST_ADMIN_PASSWORD, hndlDemo: true });
    const [acme] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.name, 'Acme Bank'));
    const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.email, TEST_ADMIN_EMAIL));
    tenantId = acme.id;
    origin = { type: 'client', userId: admin.id, tenantId };
  }, 600_000);

  it('should give the customer data and the research models their sensitivity lifetimes', async () => {
    const rows = await db.select({ name: primaryAssets.name, lifetime: primaryAssets.sensitivityLifetimeYears }).from(primaryAssets)
      .where(inArray(primaryAssets.name, ['Digital Banking Customer Data', 'Quantitative Research Models']));
    expect(Object.fromEntries(rows.map((row) => [row.name, row.lifetime]))).toEqual({ 'Digital Banking Customer Data': 25, 'Quantitative Research Models': 8 });
  });

  it('should record the post-quantum check on the supporting assets, two waves on some', async () => {
    const verdicts = await db.select({
      supportingAssetId: openaevCheckVerdicts.supportingAssetId,
      verdict: openaevCheckVerdicts.verdict,
      source: openaevCheckVerdicts.source,
    }).from(openaevCheckVerdicts).where(eq(openaevCheckVerdicts.tenantId, tenantId));
    const count = (predicate: (row: typeof verdicts[number]) => boolean) => verdicts.filter(predicate).length;
    expect(verdicts).toHaveLength(13);
    expect(new Set(verdicts.map((row) => row.supportingAssetId)).size).toBe(10);
    expect(count((row) => row.verdict === 'skipped')).toBe(1);
    expect(count((row) => row.source === 'deduction')).toBe(1);
    expect(count((row) => row.verdict === 'failed')).toBe(6);
    expect(count((row) => row.verdict === 'passed')).toBe(6);
  });

  it('should open misconfiguration findings of several kinds, one closed by the later check', async () => {
    const findings = await db.select({ kind: assetEvidence.misconfigurationKind, state: assetEvidence.currentState }).from(assetEvidence)
      .where(and(eq(assetEvidence.tenantId, tenantId), isNotNull(assetEvidence.misconfigurationKind)));
    expect(findings).toHaveLength(11);
    expect(new Set(findings.map((finding) => finding.kind))).toEqual(new Set(['no_hybrid_key_exchange', 'legacy_protocol', 'no_tls13', 'key_below_transition_floor']));
    expect(findings.filter((finding) => finding.state === 'dismissed')).toEqual([{ kind: 'legacy_protocol', state: 'dismissed' }]);
  });

  it('should measure the post-quantum control on the carriers and propose the two unlinked tested assets', async () => {
    const [control] = (await scoped().crqIndicators.getScenarioMeasuredControls(RiskScenario_HndlCustomerData))!;
    expect(control).toMatchObject({ capabilityExternalId: 'TLS-PQC', declaredStrengthRung: 'L1', declaredCoverageBucket: 'L2', passed: 1, failed: 4 });
    // TLS is declared on every flow, so the layer counts at its own declared coverage.
    expect(control).toMatchObject({ declaredCoverage: 0.7, cappedByControl: null });
    expect(control.untested).toBe(2);
    expect(control.unlinkedCheckedAssets.map((asset) => asset.name).sort()).toEqual(['Corporate Website', 'Legacy Partner Portal']);
    const unlinked = await db.select({ id: supportingAssets.id }).from(supportingAssets)
      .where(inArray(supportingAssets.name, ['Corporate Website', 'Legacy Partner Portal']));
    expect(await db.select().from(supportToPrimaryLinks).where(inArray(supportToPrimaryLinks.supportingAssetId, unlinked.map((row) => row.id)))).toEqual([]);
  });

  it('should match the supplier to the mirrored organization, with its two victim claims and two endpoints', async () => {
    const supplier = (await scoped().suppliers.getSupplier(Supplier_LedgerlineAnalytics))!;
    expect(supplier.organizationName).toBe('Ledgerline Analytics');
    expect((await scoped().suppliers.getSupplierCompromiseSignal(Supplier_LedgerlineAnalytics)).count).toBe(2);
    const endpoints = await scoped().suppliers.getSupplierEndpoints(Supplier_LedgerlineAnalytics);
    expect(endpoints.map((endpoint) => endpoint.name).sort()).toEqual(['Ledgerline Ingestion API', 'Ledgerline Secure File Drop']);
  });

  it('should admit the labelled actor and the one rule A names for the harvest, and not the certificate-labelled one', async () => {
    expect((await db.select({ count: sql<number>`count(*)::int` }).from(openctiStreamObjects).where(eq(openctiStreamObjects.pending, true)))[0].count).toBe(0);
    const harvestOutcomeId = deriveSeedId(tenantId, AttackOutcome_HarvestNowDecryptLater);
    const rows = await db.select({
      name: threatAnalyses.name,
      kind: threatAnalyses.kind,
      probability: threatAnalysisOutcomeProbabilities.probability,
      judgedByLabel: threatAnalysisOutcomeProbabilities.judgedByLabel,
    }).from(threatAnalyses)
      .innerJoin(threatAnalysisOutcomeProbabilities, eq(threatAnalysisOutcomeProbabilities.analysisId, threatAnalyses.id))
      .where(and(
        inArray(threatAnalyses.name, ['Glass Lantern', 'Cobalt Meridian', 'Brass Ferret']),
        eq(threatAnalysisOutcomeProbabilities.attackOutcomeId, harvestOutcomeId),
      ));
    const byName = new Map(rows.map((row) => [row.name, row]));
    expect(rows.every((row) => row.kind === 'connector')).toBe(true);
    expect(byName.get('Glass Lantern')).toMatchObject({ probability: 0.9, judgedByLabel: true });
    expect(byName.get('Cobalt Meridian')!.probability).toBeGreaterThan(0.5);
    const [cobalt] = await db.select({ actorClass: threatAnalyses.actorClass, espionage: threatAnalysisOutcomeProbabilities.probability }).from(threatAnalyses)
      .innerJoin(threatAnalysisOutcomeProbabilities, eq(threatAnalysisOutcomeProbabilities.analysisId, threatAnalyses.id))
      .where(and(eq(threatAnalyses.name, 'Cobalt Meridian'), eq(threatAnalysisOutcomeProbabilities.attackOutcomeId, deriveSeedId(tenantId, AttackOutcome_Espionage))));
    expect(cobalt).toMatchObject({ actorClass: 'state_sponsored', espionage: expect.any(Number) });
    expect(cobalt.espionage).toBeGreaterThan(0.5);
    expect(byName.get('Brass Ferret')!.probability).toBeLessThan(0.5);

    const [scope] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.name, 'Acme Bank Digital'));
    const outcome = await scoped().attackOutcomes.getMitreTechniquesForOutcome(harvestOutcomeId, { organizationId: scope.id, tenantId });
    const admitted = await db.select({ name: threatAnalyses.name }).from(threatAnalyses)
      .where(inArray(threatAnalyses.id, outcome.mixtureGroups.map((group) => group.groupKey)));
    expect(admitted.map((row) => row.name)).toEqual(expect.arrayContaining(['Glass Lantern', 'Cobalt Meridian']));
    expect(admitted.map((row) => row.name)).not.toContain('Brass Ferret');
  });

  it('should seed the three scenarios with their entry and framing, the assumed one on a manual frequency', async () => {
    const rows = await db.select({ id: riskScenarios.id, entryPath: riskScenarios.entryPath, framing: riskScenarios.framing, tefMode: riskScenarios.tefMode })
      .from(riskScenarios).where(inArray(riskScenarios.id, HNDL_SCENARIO_IDS));
    expect(Object.fromEntries(rows.map(({ id, ...row }) => [id, row]))).toEqual({
      [RiskScenario_HndlCustomerData]: { entryPath: 'any_initial_access', framing: 'full_chain', tefMode: 'auto' },
      [RiskScenario_HndlCustomerTrafficAssumed]: { entryPath: 'any_initial_access', framing: 'access_assumed', tefMode: 'manual' },
      [RiskScenario_HndlQuantResearchSupplier]: { entryPath: 'outside_perimeter', framing: 'full_chain', tefMode: 'auto' },
    });
  });

  it('should price every scenario with a full run', async () => {
    const runs = await db.select({ riskScenarioId: crqIndicatorRuns.riskScenarioId, aleMean: crqIndicatorRuns.aleMean }).from(crqIndicatorRuns)
      .where(inArray(crqIndicatorRuns.riskScenarioId, HNDL_SCENARIO_IDS));
    expect(new Set(runs.map((run) => run.riskScenarioId))).toEqual(new Set(HNDL_SCENARIO_IDS));
    expect(runs.every((run) => run.aleMean !== null && run.aleMean > 0)).toBe(true);
  });

  it('should fill the levers, the retention what-if, the priority findings and the fix-this-asset gains', async () => {
    for (const riskScenarioId of HNDL_SCENARIO_IDS) {
      const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(riskScenarioId))!;
      // A scenario whose failing carriers are all a supplier's endpoints prices only the supplier's lever.
      expect([levers.lever, ...levers.supplierLevers.map((entry) => entry.lever)].some((lever) => lever.state === 'amount')).toBe(true);
      expect(levers.topRung.state).toBe('amount');
      const retention = (await scoped().crqIndicators.getScenarioRetentionWhatIf(riskScenarioId))!;
      expect(retention.levels.length).toBeGreaterThan(0);
    }
    const priority = (await scoped().crqIndicators.getScenarioPriorityMisconfigurations(RiskScenario_HndlCustomerData))!;
    expect(priority.findings.length).toBeGreaterThanOrEqual(3);
    expect(priority.findings.filter((finding) => finding.kind === 'no_hybrid_key_exchange').every((finding) => finding.gain.state === 'amount')).toBe(true);
    expect(priority.findings.filter((finding) => finding.kind !== 'no_hybrid_key_exchange').every((finding) => finding.gain.state === 'not-measured')).toBe(true);
    expect(priority.suppliers).toEqual([expect.objectContaining({ supplierId: Supplier_LedgerlineAnalytics, lever: expect.objectContaining({ state: 'amount' }) })]);

    const [gateway] = await db.select({ id: supportingAssets.id }).from(supportingAssets).where(eq(supportingAssets.name, 'Customer API Gateway'));
    const gains = await scoped().crqIndicators.getFixAssetGains({ supportingAssetId: gateway.id, checkName: 'tls-pqc', kind: 'no_hybrid_key_exchange' });
    expect(gains.length).toBe(2);
    expect(gains.every((gain) => gain.gain.state === 'amount')).toBe(true);
  });

  it('should move no figure of a harvest scenario by reading its verdicts through the control point the default rule attached', async () => {
    const [attachment] = await scoped().controlPoints.getControlPointsOfCapability(
      (await scoped().controlPoints.listMeasurementRules()).find((rule) => rule.isDefault && rule.type === 'openaev_scenario')!.capabilityId,
    );
    expect(attachment).toMatchObject({ name: 'Weekly post-quantum TLS check', origin: 'rule' });
    const engine = services.withOrigin({ type: 'system' }).crqIndicators;
    const figures = async () => Promise.all(HNDL_SCENARIO_IDS.map(async (riskScenarioId) => {
      const run = await engine.runAttackRunEngine(riskScenarioId, tenantId, undefined, PRICE_RUN_PROFILE);
      const measured = (await scoped().crqIndicators.getScenarioMeasuredControls(riskScenarioId))!
        .map(({ coverage, strengthRung, passed, failed, untested }) => ({ coverage, strengthRung, passed, failed, untested }));
      return { riskScenarioId, aleMean: run !== null && 'aleAfter' in run ? run.aleAfter : null, measured };
    }));

    const throughControlPoints = await figures();
    const scenarioIds = await db.select({ id: openaevCheckVerdicts.id, openaevScenarioId: openaevCheckVerdicts.openaevScenarioId }).from(openaevCheckVerdicts);
    expect(scenarioIds.every((row) => row.openaevScenarioId !== null)).toBe(true);
    await db.update(openaevCheckVerdicts).set({ openaevScenarioId: null });
    const everyVerdict = await figures();
    await db.update(openaevCheckVerdicts).set({ openaevScenarioId: scenarioIds[0].openaevScenarioId });

    expect(throughControlPoints.every((scenario) => scenario.aleMean !== null && scenario.measured.length === 1)).toBe(true);
    expect(throughControlPoints).toEqual(everyVerdict);
  });
});
