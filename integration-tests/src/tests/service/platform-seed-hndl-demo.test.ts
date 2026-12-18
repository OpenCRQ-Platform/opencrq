import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EventOrigin } from '@app/module';
import {
  assetEvidence,
  assetEvidenceHistory,
  assetEvidenceSourceEffects,
  assetEvidenceSources,
  assetEvidenceVerdicts,
  AttackOutcome_Espionage,
  AttackOutcome_HarvestNowDecryptLater,
  controlCapabilities,
  controlCapabilityEdges,
  crqIndicatorRuns,
  defenceFamilyEffects,
  deriveSeedId,
  findingDefinitionMappings,
  findingDefinitions,
  openctiStreamObjects,
  organizations,
  PRICE_RUN_PROFILE,
  primaryAssets,
  RiskScenario_HndlCustomerData,
  RiskScenario_HndlCustomerTrafficAssumed,
  RiskScenario_HndlQuantResearchThirdParty,
  riskScenarios,
  runPlatformSeed,
  supportingAssets,
  supportToPrimaryLinks,
  tenants,
  ThirdParty_LedgerlineAnalytics,
  threatAnalyses,
  threatAnalysisOutcomeProbabilities,
  TLS_PQC_CHECK_KINDS,
  tlsPqcCheckEffects,
  users,
} from '@app/module';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { declaredControls } from '../../helpers/finding-messages';
import { expectMappingDerived } from '../../helpers/mapping-derivation';

const TEST_ADMIN_EMAIL = 'admin@test.com';
const TEST_ADMIN_PASSWORD = 'TestPass123!';

const HNDL_SCENARIO_IDS = [RiskScenario_HndlCustomerData, RiskScenario_HndlCustomerTrafficAssumed, RiskScenario_HndlQuantResearchThirdParty];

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

  it('should derive the mapping of every call its replayed syncs made, several in one transaction', async () => {
    await expectMappingDerived();
  });

  it('should name, on every line its replayed syncs journal, the account the connector runs under, or the person who entered a finding by hand', async () => {
    const { rows: [journal] } = await db.execute<{ lines: number, misnamed: number, withoutFirstLine: number }>(sql`
      select
        (select count(*)::int from asset_evidence_source_events) as lines,
        (select count(*)::int
          from asset_evidence_source_events j
          join asset_evidence_sources s on s.id = j.asset_evidence_source_id
          left join integration_settings i on i.id = s.connector_id
          where not coalesce((s.origin = 'connector' and j.user_id is null and j.service_account_id = i.service_account_id)
            or (s.origin = 'manual' and j.service_account_id is null), false)) as misnamed,
        (select count(*)::int
          from asset_evidence_sources s
          where not exists (select 1 from asset_evidence_source_events j where j.asset_evidence_source_id = s.id and j.field is null)) as "withoutFirstLine"
    `);
    expect(journal.lines).toBeGreaterThan(0);
    expect(journal.misnamed).toBe(0);
    expect(journal.withoutFirstLine).toBe(0);
  });

  it('should give the customer data and the research models their sensitivity lifetimes', async () => {
    const rows = await db.select({ name: primaryAssets.name, lifetime: primaryAssets.sensitivityLifetimeYears }).from(primaryAssets)
      .where(inArray(primaryAssets.name, ['Digital Banking Customer Data', 'Quantitative Research Models']));
    expect(Object.fromEntries(rows.map((row) => [row.name, row.lifetime]))).toEqual({ 'Digital Banking Customer Data': 25, 'Quantitative Research Models': 8 });
  });

  it('should record each run of the post-quantum check on every check of the ports it tested, two waves on some', async () => {
    const runs = await db.select({
      supportingAssetId: assetEvidence.supportingAssetId,
      kind: assetEvidence.misconfigurationKind,
      isExposed: assetEvidenceVerdicts.isExposed,
      injectId: assetEvidenceVerdicts.sourceInjectId,
    }).from(assetEvidenceVerdicts)
      .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceVerdicts.assetEvidenceId))
      .where(and(eq(assetEvidence.tenantId, tenantId), eq(assetEvidence.misconfigurationCheck, 'tls-pqc')));
    expect(runs).toHaveLength(72);
    expect(new Set(runs.map((row) => row.supportingAssetId)).size).toBe(9);
    expect(runs.filter((row) => row.kind === 'no_hybrid_key_exchange' && row.isExposed)).toHaveLength(6);
    expect(runs.every((row) => row.injectId !== null)).toBe(true);
  });

  it('should hold every check of every tested port, passed or failed, a failure fixed by the later wave reading as passed', async () => {
    const findings = await db.select({ kind: assetEvidence.misconfigurationKind, state: assetEvidence.currentState, origin: assetEvidenceSources.isExposed, subSource: assetEvidenceSources.subSource }).from(assetEvidence)
      .innerJoin(assetEvidenceSources, eq(assetEvidenceSources.assetEvidenceId, assetEvidence.id))
      .where(and(eq(assetEvidence.tenantId, tenantId), isNotNull(assetEvidence.misconfigurationKind)));
    expect(findings).toHaveLength(54);
    expect(findings.every((finding) => finding.subSource === 'tls-pqc')).toBe(true);
    expect(new Set(findings.map((finding) => finding.kind))).toEqual(new Set(TLS_PQC_CHECK_KINDS));
    expect(findings.filter((finding) => finding.state === 'applicable')).toHaveLength(10);
    expect(findings.every((finding) => (finding.state === 'applicable') === finding.origin)).toBe(true);
    const history = await db.select({ origin: assetEvidenceHistory.origin }).from(assetEvidenceHistory)
      .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceHistory.assetEvidenceId))
      .where(and(eq(assetEvidence.tenantId, tenantId), eq(assetEvidence.misconfigurationCheck, 'tls-pqc')));
    expect(history.some((row) => row.origin === 'no_longer_reported')).toBe(false);
  });

  it('should measure the post-quantum control on the carriers and count the two unlinked tested assets its control\'s Assets tab completes', async () => {
    const [control] = (await scoped().crqIndicators.getScenarioMeasuredControls(RiskScenario_HndlCustomerData))!;
    // The cloud storage carrying the data passes its check, but the layer protects no cloud resource.
    expect(control).toMatchObject({ capabilityExternalId: 'DIT-PQC', declaredStrengthRung: 'L1', declaredCoverageBucket: 'L2', assets: 6, passed: 0, failed: 4 });
    // DIT is declared on every flow, so the layer counts at its own declared coverage.
    expect(control).toMatchObject({ declaredCoverage: 0.7, cappedByControl: null });
    expect(control.untested).toBe(2);
    const { controlId, organizationId, count: toComplete } = control.assetsToComplete;
    expect(controlId).toBe(control.parentId);
    const tab = (await scoped().crqIndicators.getControlAssets(controlId, organizationId))!;
    const tabToComplete = tab.assets.filter((asset) => asset.toComplete !== null);
    expect(tabToComplete.map((asset) => [asset.name, asset.toComplete])).toEqual([
      ['Legacy Partner Portal', { action: 'link' }],
      ['Corporate Website', { action: 'link' }],
    ]);
    expect(toComplete).toBe(tabToComplete.length);
    const unlinked = await db.select({ id: supportingAssets.id }).from(supportingAssets)
      .where(inArray(supportingAssets.name, ['Corporate Website', 'Legacy Partner Portal']));
    expect(await db.select().from(supportToPrimaryLinks).where(inArray(supportToPrimaryLinks.supportingAssetId, unlinked.map((row) => row.id)))).toEqual([]);
  });

  it('should match the third party to the mirrored organization, with its two victim claims and two endpoints', async () => {
    const thirdParty = (await scoped().thirdParties.getThirdParty(ThirdParty_LedgerlineAnalytics))!;
    expect(thirdParty.organizationName).toBe('Ledgerline Analytics');
    expect(thirdParty).toMatchObject({ relationship: 'provider', domains: ['ledgerline-analytics.example'] });
    expect((await scoped().thirdParties.getThirdPartyCompromiseSignal(ThirdParty_LedgerlineAnalytics)).count).toBe(2);
    const endpoints = await scoped().thirdParties.getThirdPartyEndpoints(ThirdParty_LedgerlineAnalytics);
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
      [RiskScenario_HndlQuantResearchThirdParty]: { entryPath: 'outside_perimeter', framing: 'full_chain', tefMode: 'auto' },
    });
  });

  it('should price every scenario with a full run', async () => {
    const runs = await db.select({ riskScenarioId: crqIndicatorRuns.riskScenarioId, aleMean: crqIndicatorRuns.aleMean }).from(crqIndicatorRuns)
      .where(inArray(crqIndicatorRuns.riskScenarioId, HNDL_SCENARIO_IDS));
    expect(new Set(runs.map((run) => run.riskScenarioId))).toEqual(new Set(HNDL_SCENARIO_IDS));
    expect(runs.every((run) => run.aleMean !== null && run.aleMean > 0)).toBe(true);
  });

  it('should fill the levers, the retention what-if, the fix levers and the fix-this-asset gains', async () => {
    for (const riskScenarioId of HNDL_SCENARIO_IDS) {
      const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(riskScenarioId))!;
      // A scenario whose failing carriers are all a third party's endpoints prices only the third party's lever.
      expect([levers.lever, ...levers.thirdPartyLevers.map((entry) => entry.lever)].some((lever) => lever.state === 'amount')).toBe(true);
      expect(levers.topRung.state).toBe('amount');
      const retention = (await scoped().crqIndicators.getScenarioRetentionWhatIf(riskScenarioId))!;
      expect(retention.levels.length).toBeGreaterThan(0);
    }
    const fixes = (await scoped().crqIndicators.getScenarioFixLevers(RiskScenario_HndlCustomerData))!;
    expect(fixes.filter((fix) => fix.thirdParty !== null)).toEqual([
      expect.objectContaining({ thirdParty: expect.objectContaining({ id: ThirdParty_LedgerlineAnalytics }), lever: expect.objectContaining({ state: 'amount' }) }),
    ]);

  });

  it('should keep every third party, operated asset, lever and notify trigger through the migration that renamed suppliers', async () => {
    const migrationsDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../module/src/db/migrations');
    const [file] = readdirSync(migrationsDir).filter((name) => name.endsWith('_third_parties.sql'));
    const statements = readFileSync(resolve(migrationsDir, file), 'utf8').split('--> statement-breakpoint').map((statement) => statement.trim().replace(/;$/, '')).filter(Boolean);
    const undo = statements.map(undoRename).reverse();

    const snapshot = async (tx: Pick<typeof db, 'execute'>) => ({
      thirdParties: (await tx.execute(sql`select id, tenant_id, name, description, opencti_organization_stix_id, created_at, updated_at from third_parties order by id`)).rows,
      assets: (await tx.execute(sql`select tenant_id, third_party_id, supporting_asset_id from third_party_assets order by 1, 2, 3`)).rows,
      levers: (await tx.execute(sql`select id, run_id, control_id, third_party_id, failing_assets, ale_reduction_mean from crq_failing_fix_what_if_results order by id`)).rows,
      triggers: (await tx.execute(sql`select tgname, tgrelid::regclass::text as tbl from pg_trigger where tgname in ('third_parties_notify_data_changed', 'third_party_assets_notify_data_changed') order by 1`)).rows,
    });
    const before = await snapshot(db);
    expect(before.thirdParties.map((row) => row.id)).toContain(ThirdParty_LedgerlineAnalytics);
    expect(before.assets).toHaveLength(2);
    expect(before.levers.filter((row) => row.third_party_id === ThirdParty_LedgerlineAnalytics).length).toBeGreaterThan(0);
    expect(before.triggers).toHaveLength(2);

    const rollback = new Error('rollback');
    await expect(db.transaction(async (tx) => {
      for (const statement of undo) {
        await tx.execute(sql.raw(statement));
      }
      const [{ suppliers, endpoints, levers }] = (await tx.execute<{ suppliers: number, endpoints: number, levers: number }>(sql`select
        (select count(*)::int from suppliers) as suppliers,
        (select count(*)::int from supplier_endpoints) as endpoints,
        (select count(supplier_id)::int from crq_failing_fix_what_if_results) as levers`)).rows;
      expect({ suppliers, endpoints, levers }).toEqual({
        suppliers: before.thirdParties.length,
        endpoints: before.assets.length,
        levers: before.levers.filter((row) => row.third_party_id !== null).length,
      });
      for (const statement of statements) {
        await tx.execute(sql.raw(statement));
      }
      expect(await snapshot(tx)).toEqual(before);
      throw rollback;
    })).rejects.toBe(rollback);

    const [levers] = (await scoped().crqIndicators.getScenarioMeasuredLevers(RiskScenario_HndlQuantResearchThirdParty))!;
    expect(levers.thirdPartyLevers.map((entry) => entry.thirdPartyId)).toEqual([ThirdParty_LedgerlineAnalytics]);
  });

  it('should measure each harvest scenario\'s layer from the findings its Findings tab lists', async () => {
    const measured = await Promise.all(HNDL_SCENARIO_IDS.map(async (riskScenarioId) => (await scoped().crqIndicators.getScenarioMeasuredControls(riskScenarioId))!
      .map(({ capabilityExternalId, assets, passed, failed, untested, coverage }) => ({ capabilityExternalId, assets, passed, failed, untested, coverage }))));

    expect(measured).toEqual([
      [{ capabilityExternalId: 'DIT-PQC', assets: 6, passed: 0, failed: 4, untested: 2, coverage: expect.closeTo((0.7 * 2) / 6, 12) }],
      [{ capabilityExternalId: 'DIT-PQC', assets: 6, passed: 0, failed: 4, untested: 2, coverage: expect.closeTo((0.7 * 2) / 6, 12) }],
      [{ capabilityExternalId: 'DIT-PQC', assets: 4, passed: 2, failed: 1, untested: 1, coverage: expect.closeTo((2 * (0.8 + 0.2 * 0.7) + 0.7) / 4, 12) }],
    ]);
  });

  it('should not price a harvest scenario differently whatever run its checks came from', async () => {
    const engine = services.withOrigin({ type: 'system' }).crqIndicators;
    const figures = async () => Promise.all(HNDL_SCENARIO_IDS.map(async (riskScenarioId) => {
      const run = await engine.runAttackRunEngine(riskScenarioId, tenantId, undefined, PRICE_RUN_PROFILE);
      const measured = (await scoped().crqIndicators.getScenarioMeasuredControls(riskScenarioId))!
        .map(({ coverage, strengthRung, passed, failed, untested }) => ({ coverage, strengthRung, passed, failed, untested }));
      return { riskScenarioId, aleMean: run !== null && 'aleAfter' in run ? run.aleAfter : null, measured };
    }));

    const before = await figures();
    const runs = await db.select({ id: assetEvidenceVerdicts.id, simulationId: assetEvidenceVerdicts.sourceSimulationId }).from(assetEvidenceVerdicts)
      .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceVerdicts.assetEvidenceId))
      .where(eq(assetEvidence.misconfigurationCheck, 'tls-pqc'));
    const runIds = runs.map((row) => row.id);
    await db.update(assetEvidenceVerdicts).set({ sourceSimulationId: null }).where(inArray(assetEvidenceVerdicts.id, runIds));
    const fromAtomicTestings = await figures();
    for (const [simulationId, rows] of Map.groupBy(runs, (row) => row.simulationId)) {
      await db.update(assetEvidenceVerdicts).set({ sourceSimulationId: simulationId }).where(inArray(assetEvidenceVerdicts.id, rows.map((row) => row.id)));
    }

    expect(before.every((scenario) => scenario.aleMean !== null && scenario.measured.length === 1)).toBe(true);
    expect(fromAtomicTestings).toEqual(before);
  });

  it('should move no figure of any scenario whatever techniques the checks declare', { timeout: 600_000 }, async () => {
    const others = await db.select({ id: riskScenarios.id }).from(riskScenarios)
      .where(and(eq(riskScenarios.tenantId, tenantId), inArray(riskScenarios.name, ['Data Breach on Retail Lending Platform', 'Ransomware on Trade Finance Platform'])));
    expect(others).toHaveLength(2);
    const scenarioIds = [...HNDL_SCENARIO_IDS, ...others.map((row) => row.id)];
    const engine = services.withOrigin({ type: 'system' }).crqIndicators;
    const figures = async () => Promise.all(scenarioIds.map(async (riskScenarioId) => {
      const run = await engine.runAttackRunEngine(riskScenarioId, tenantId, undefined, PRICE_RUN_PROFILE);
      return run !== null && 'result' in run ? { riskScenarioId, aleMean: run.aleAfter, result: run.result } : { riskScenarioId, run };
    }));
    const effects = assetEvidenceSourceEffects;
    const checkEffects = await db
      .select({
        id: effects.id, tenantId: effects.tenantId, assetEvidenceSourceId: effects.assetEvidenceSourceId, capabilityId: effects.capabilityId,
        techniqueExternalId: effects.techniqueExternalId, function: effects.function, measures: effects.measures, reach: effects.reach,
      })
      .from(effects)
      .innerJoin(assetEvidenceSources, eq(assetEvidenceSources.id, effects.assetEvidenceSourceId))
      .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceSources.assetEvidenceId))
      .where(and(eq(effects.tenantId, tenantId), eq(assetEvidence.misconfigurationCheck, 'tls-pqc')));
    const held = checkEffects.filter((row) => row.techniqueExternalId !== null);
    expect(held.length).toBeGreaterThan(0);
    const dropTechniques = () => db.delete(effects).where(inArray(effects.id, held.map((row) => row.id)));
    const asDeclared = await figures();

    await dropTechniques();
    const noneNamed = await figures();

    const controlRows = checkEffects.filter((row) => row.techniqueExternalId === null);
    const edges = await db.select({ capabilityId: controlCapabilityEdges.capabilityId, techniqueExternalId: controlCapabilityEdges.techniqueExternalId, function: controlCapabilityEdges.function })
      .from(controlCapabilityEdges).where(inArray(controlCapabilityEdges.capabilityId, [...new Set(controlRows.map((row) => row.capabilityId))]));
    const everyEdge = controlRows.flatMap((row) => edges.filter((edge) => edge.capabilityId === row.capabilityId).map((edge) => ({
      id: uuidv7(), tenantId, assetEvidenceSourceId: row.assetEvidenceSourceId, capabilityId: row.capabilityId,
      techniqueExternalId: edge.techniqueExternalId, function: edge.function,
    })));
    await db.insert(effects).values(everyEdge);
    const everyEdgeNamed = await figures();

    await db.delete(effects).where(inArray(effects.id, everyEdge.map((row) => row.id)));
    await db.insert(effects).values(held);

    expect(asDeclared.every((scenario) => 'aleMean' in scenario && scenario.aleMean !== null)).toBe(true);
    expect(noneNamed).toEqual(asDeclared);
    expect(everyEdgeNamed).toEqual(asDeclared);
  });

  it('should map each definition to the controls its observations declare', async () => {
    const definitions = await db
      .selectDistinct({
        id: findingDefinitions.id,
        tenantId: findingDefinitions.tenantId,
        kind: findingDefinitions.kind,
        family: findingDefinitions.testsFamily,
        check: assetEvidence.misconfigurationCheck,
        misconfigurationKind: assetEvidence.misconfigurationKind,
      })
      .from(findingDefinitions)
      .innerJoin(assetEvidence, eq(assetEvidence.definitionId, findingDefinitions.id))
      .where(sql`${findingDefinitions.kind} <> 'vulnerability'`);
    const capabilityIdOf = new Map((await db.select({ id: controlCapabilities.id, externalId: controlCapabilities.externalId }).from(controlCapabilities))
      .map((row) => [row.externalId, row.id]));
    const mapped = Map.groupBy(await db.select().from(findingDefinitionMappings), (row) => row.definitionId);

    const declaredOf = (definition: (typeof definitions)[number]) => {
      if (definition.kind !== 'attack_simulation' && definition.kind !== 'compliance_check') {
        return [];
      }
      const checkKind = TLS_PQC_CHECK_KINDS.find((kind) => kind === definition.misconfigurationKind);
      const declared = definition.check === 'tls-pqc' && checkKind !== undefined ? tlsPqcCheckEffects(checkKind) : defenceFamilyEffects(definition.family ?? '');
      return declaredControls(declared);
    };
    const expectedOf = (definition: (typeof definitions)[number]) => {
      const controls = declaredOf(definition);
      return {
        controls: Object.fromEntries(controls.map((control) => [capabilityIdOf.get(control.id)!, { measures: control.measures !== undefined, reach: control.measures?.reach ?? null }])),
        techniques: controls.flatMap((control) => control.techniques.map((technique) => `${capabilityIdOf.get(control.id)!}:${technique.id}:${technique.function}`)).sort(),
      };
    };
    const actualOf = (definitionId: string) => {
      const rows = mapped.get(definitionId) ?? [];
      const controls = new Map<string, { measures: boolean, reach: number | null }>();
      for (const row of rows.filter((candidate) => candidate.techniqueExternalId === null)) {
        const held = controls.get(row.capabilityId);
        controls.set(row.capabilityId, row.measures ? { measures: true, reach: row.reach } : held ?? { measures: false, reach: null });
      }
      const techniques = rows.filter((row) => row.techniqueExternalId !== null).map((row) => `${row.capabilityId}:${row.techniqueExternalId}:${row.function}`);
      return { controls: Object.fromEntries(controls), techniques: [...new Set(techniques)].sort() };
    };

    expect(new Set(definitions.map((definition) => definition.check ?? 'technique'))).toEqual(new Set(['tls-pqc', 'technique']));
    for (const definition of definitions) {
      expect({ definition: definition.id, ...actualOf(definition.id) }).toEqual({ definition: definition.id, ...expectedOf(definition) });
    }
    const checks = definitions.filter((definition) => definition.check === 'tls-pqc' && definition.kind === 'compliance_check');
    expect(new Set(checks.map((definition) => definition.misconfigurationKind)).size).toBe(6);
    expect(checks.map((definition) => actualOf(definition.id).controls[capabilityIdOf.get('DIT-PQC')!]))
      .toEqual(checks.map(() => ({ measures: true, reach: 0.8 })));
  });
});

/** The statement that undoes one rename of the migration; anything else than a rename fails the test. */
const undoRename = (statement: string): string => {
  const table = /^ALTER (TABLE|INDEX) (\S+) RENAME TO (\S+)$/.exec(statement);
  if (table) {
    return `ALTER ${table[1]} ${table[3]} RENAME TO ${table[2]}`;
  }
  const member = /^(ALTER TABLE \S+) RENAME (COLUMN|CONSTRAINT) (\S+) TO (\S+)$/.exec(statement);
  if (member) {
    return `${member[1]} RENAME ${member[2]} ${member[4]} TO ${member[3]}`;
  }
  const trigger = /^ALTER TRIGGER (\S+) ON (\S+) RENAME TO (\S+)$/.exec(statement);
  if (trigger) {
    return `ALTER TRIGGER ${trigger[3]} ON ${trigger[2]} RENAME TO ${trigger[1]}`;
  }
  throw new Error(`Not a rename: ${statement}`);
};
