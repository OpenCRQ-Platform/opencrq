import { eq } from 'drizzle-orm';
import type { SeedContext } from '../platform-seed-registry';
import type { HndlAssetSpec, HndlDefect, HndlPrimaryAsset } from '../data/hndl-demo';
import { AttackOutcome_HarvestNowDecryptLater } from '../../modules/attack-outcomes/data';
import { supportToPrimaryLinks } from '../../modules/asset-dependencies/schema';
import { BusinessValueCategory_PersonalData, BusinessValueCategory_ProprietaryInformation } from '../../modules/business-value-categories/data';
import { primaryAssetBusinessValueCategories } from '../../modules/business-value-categories/schema';
import { controlCapabilitiesData } from '../../modules/controls/capability/data/capabilities.generated';
import { DEFAULT_MEASUREMENT_RULE, defaultMeasurementRuleId } from '../../modules/control-points';
import { controlPointAttachments, openaevControlPoints } from '../../modules/control-points/schema';
import { controlCapabilityAssessmentEvents, controlCapabilityAssessments } from '../../modules/controls/capability/schema';
import { crqIndicatorTefInputs } from '../../modules/crq-indicators/schema';
import { financialProfiles } from '../../modules/financial-profiles/schema';
import { openaevAssets, openaevCheckVerdicts } from '../../modules/openaev-connector/schema';
import { openctiStreamObjects } from '../../modules/opencti-connector/schema';
import { organizations } from '../../modules/organizations/schema';
import { primaryAssets } from '../../modules/primary-assets/schema';
import { riskScenarios } from '../../modules/risk-scenarios/schema';
import {
  assetEnumerations,
  assetEvidence,
  assetEvidenceHistory,
  assetEvidenceSources,
  assetEvidenceVerdicts,
  supportingAssetMachineProperties,
  supportingAssets,
  supportingAssetSources,
} from '../../modules/supporting-assets/schema';
import { deriveSeedId } from '../../seed-ids';
import {
  buildHndlMirrorObjects,
  HNDL_ACCESS_ASSUMED_TEF,
  HNDL_ASSET_SPECS,
  HNDL_CHECK_WAVES,
  HNDL_DIT_ASSESSMENTS,
  HNDL_OPENAEV_SCENARIO,
  HNDL_OPENAEV_TENANT_ID,
  HNDL_PRIMARY_ASSET_LIFETIME_YEARS,
  hndlOpenaevAssetId,
  LEDGERLINE_ORGANIZATION_STIX_ID,
} from '../data/hndl-demo';
import { acmeCorpFinancialProfile } from '../data/financial-profiles';
import { acmeOrganizations } from '../data/organizations';
import {
  ControlPoint_HndlWeeklyCheck,
  FinancialProfile_AcmeDigital,
  hndlDemoAssessmentEventId,
  hndlDemoAssessmentId,
  hndlDemoAssetId,
  hndlDemoAssetSourceId,
  hndlDemoFindingHistoryId,
  hndlDemoFindingId,
  hndlDemoFindingSourceId,
  hndlDemoMirrorObjectId,
  hndlDemoPrimaryLinkId,
  hndlDemoVerdictId,
  IntegrationSetting_AcmeOpenaev,
  Organization_AcmeCorp,
  Organization_AcmeDigital,
  PrimaryAsset_DigitalCustomerData,
  PrimaryAsset_QuantResearchModels,
  RiskScenario_HndlCustomerData,
  RiskScenario_HndlCustomerTrafficAssumed,
  RiskScenario_HndlQuantResearchThirdParty,
  Tenant_Acme,
  ThirdParty_AcmeBankSecurities,
  ThirdParty_LedgerlineAnalytics,
  ThirdParty_MeridianPensionFund,
  ThirdParty_NorthgateClearing,
  User_Admin,
  User_Alice,
  User_Bob,
} from '../data/ids';
import { registerPlatformSeed } from '../platform-seed-registry';
import { deriveAcmeQuestionnaireEstimates } from './scenario-loss-estimates-seeder';

const acmeAdminOrigin = { type: 'client', userId: User_Admin, tenantId: Tenant_Acme } as const;

const capabilityIdOf = (externalId: string): string => {
  const capability = controlCapabilitiesData.find((row) => row.externalId === externalId);
  if (capability === undefined) {
    throw new Error(`[platform-seed] Control capability "${externalId}" not found in the catalogue`);
  }
  return capability.id;
};
const acmeJobOrigin = (jobKind: 'opencti-mirror-rebuild') => ({ type: 'job', tenantId: Tenant_Acme, jobKind, interactive: false } as const);

const RETIREMENT_REASON = 'No longer reported by the latest OpenAEV tls-pqc check';
const MIRROR_REBUILD_BATCHES = 10;

const PRIMARY_ASSET_IDS: Record<HndlPrimaryAsset, string> = {
  customer: PrimaryAsset_DigitalCustomerData,
  research: PrimaryAsset_QuantResearchModels,
};

const daysAgo = (now: Date, days: number): Date => new Date(now.getTime() - days * 86_400_000);

const tlsPqcScope = (openaevAssetId: string): string => `tls-pqc:${openaevAssetId}`;
const defectKey = (defect: HndlDefect): string => `${defect.kind}:${defect.port ?? ''}`;

/**
 * Each defect an asset's checks reported, with the first and the last check naming it: one the latest
 * check left out is closed by it, as the sync closes it.
 */
const defectsOf = (spec: HndlAssetSpec) => {
  const latestWave = spec.checks.at(-1)?.wave;
  const byKey = new Map<string, { defect: HndlDefect, firstWave: 0 | 1, lastWave: 0 | 1 }>();
  for (const check of spec.checks) {
    for (const defect of check.defects) {
      const held = byKey.get(defectKey(defect));
      byKey.set(defectKey(defect), { defect, firstWave: held?.firstWave ?? check.wave, lastWave: check.wave });
    }
  }
  return [...byKey.values()].map((entry) => ({ ...entry, closedAtWave: entry.lastWave === latestWave ? null : latestWave ?? null }));
};

const seedEstate = async ({ db, now }: Pick<SeedContext, 'db' | 'now'>) => {
  const waveAt = (wave: 0 | 1): Date => daysAgo(now, HNDL_CHECK_WAVES[wave].daysAgo);
  const firstSeenAt = daysAgo(now, 120);

  const acmeBank = acmeOrganizations.find((organization) => organization.id === Organization_AcmeCorp);
  if (acmeBank === undefined) {
    throw new Error('[platform-seed] The Acme Bank organization the demonstration scope copies is not seeded');
  }
  await db.insert(organizations).values({
    ...acmeBank,
    id: Organization_AcmeDigital,
    name: 'Acme Bank Digital',
    description: 'Digital banking arm of Acme Bank: the mobile and open banking channels, their 1.4M customers, and the quantitative research unit.',
    legalEntityName: 'Acme Bank Digital LLC',
    employeeCount: 2_400,
    domain: 'digital.acme-bank.example',
  });
  await db.insert(financialProfiles).values({
    ...acmeCorpFinancialProfile,
    id: FinancialProfile_AcmeDigital,
    organizationId: Organization_AcmeDigital,
    annualRevenue: 640_000_000,
    individualsBand: '1m_5m',
    updatedAt: now,
  });

  await db.insert(primaryAssets).values([
    {
      id: PrimaryAsset_DigitalCustomerData,
      tenantId: Tenant_Acme,
      organizationId: Organization_AcmeDigital,
      name: 'Digital Banking Customer Data',
      description: 'Identity documents, account statements and transaction history of the customers of the digital bank, retained 25 years for regulatory and identity-proofing purposes.',
      ownerId: User_Alice,
      reference: 'DB-01',
      businessFunction: 'Digital banking',
      confidentiality: 'very_high',
      integrity: 'high',
      sensitivityLifetimeYears: HNDL_PRIMARY_ASSET_LIFETIME_YEARS.customer,
    },
    {
      id: PrimaryAsset_QuantResearchModels,
      tenantId: Tenant_Acme,
      organizationId: Organization_AcmeDigital,
      name: 'Quantitative Research Models',
      description: 'Proprietary credit-risk and pricing models, their back-test datasets and validation reports, built by the quantitative research team over several years.',
      ownerId: User_Bob,
      reference: 'QR-01',
      businessFunction: 'Quantitative research',
      confidentiality: 'very_high',
      integrity: 'high',
      sensitivityLifetimeYears: HNDL_PRIMARY_ASSET_LIFETIME_YEARS.research,
    },
  ]);
  await db.insert(primaryAssetBusinessValueCategories).values([
    { primaryAssetId: PrimaryAsset_DigitalCustomerData, businessValueCategoryId: deriveSeedId(Tenant_Acme, BusinessValueCategory_PersonalData) },
    { primaryAssetId: PrimaryAsset_QuantResearchModels, businessValueCategoryId: deriveSeedId(Tenant_Acme, BusinessValueCategory_ProprietaryInformation) },
  ]);

  await db.insert(supportingAssets).values(HNDL_ASSET_SPECS.map((spec, index) => ({
    id: hndlDemoAssetId(index),
    tenantId: Tenant_Acme,
    name: spec.name,
    description: spec.description,
    ownerId: spec.links.some((link) => link.primaryAsset === 'research') ? User_Bob : User_Alice,
    exposure: spec.exposure,
    categoryId: spec.categoryId,
    subcategoryId: spec.subcategoryId,
    criticality: spec.criticality,
    firstSeenAt,
    lastSeenAt: waveAt(1),
  })));
  // OpenAEV reports every one of them: its check attaches its results to the assets it knows.
  await db.insert(supportingAssetSources).values(HNDL_ASSET_SPECS.map((spec, index) => ({
    id: hndlDemoAssetSourceId(index),
    supportingAssetId: hndlDemoAssetId(index),
    tenantId: Tenant_Acme,
    connectorId: IntegrationSetting_AcmeOpenaev,
    sourceAssetId: hndlOpenaevAssetId(index),
    reportedName: spec.name,
    reportedCategoryId: spec.categoryId,
    reportedSubcategoryId: spec.subcategoryId,
    reportedDescription: spec.description,
    reportedExposure: spec.exposure,
    reportedCriticality: spec.criticality,
    firstSeenAt,
    lastSeenAt: waveAt(1),
  })));
  await db.insert(supportingAssetMachineProperties).values(HNDL_ASSET_SPECS.map((spec, index) => ({
    id: hndlDemoAssetSourceId(index),
    supportingAssetSourceId: hndlDemoAssetSourceId(index),
    tenantId: Tenant_Acme,
    hostname: spec.hostname,
  })));

  const links = HNDL_ASSET_SPECS.flatMap((spec, index) => spec.links.map((link) => ({
    tenantId: Tenant_Acme,
    supportingAssetId: hndlDemoAssetId(index),
    primaryAssetId: PRIMARY_ASSET_IDS[link.primaryAsset],
    roles: link.roles,
  })));
  await db.insert(supportToPrimaryLinks).values(links.map((link, index) => ({ id: hndlDemoPrimaryLinkId(index), ...link })));

  const verdicts = HNDL_ASSET_SPECS.flatMap((spec, index) => spec.checks.map((check) => ({
    tenantId: Tenant_Acme,
    connectorId: IntegrationSetting_AcmeOpenaev,
    supportingAssetId: hndlDemoAssetId(index),
    openaevAssetId: hndlOpenaevAssetId(index),
    checkName: 'tls-pqc' as const,
    injectId: HNDL_CHECK_WAVES[check.wave].injectId,
    simulationId: HNDL_CHECK_WAVES[check.wave].simulationId,
    openaevScenarioId: HNDL_OPENAEV_SCENARIO.id,
    verdict: check.verdict,
    source: check.source,
    misconfigurationKinds: [...new Set(check.defects.map((defect) => defect.kind))].sort(),
    checkedAt: waveAt(check.wave),
    updatedAt: waveAt(check.wave),
  })));
  // Both waves come from one OpenAEV scenario, which the tenant's default rule attaches to the layer.
  await db.insert(openaevControlPoints).values({
    id: ControlPoint_HndlWeeklyCheck,
    tenantId: Tenant_Acme,
    connectorId: IntegrationSetting_AcmeOpenaev,
    openaevTenantId: HNDL_OPENAEV_TENANT_ID,
    openaevScenarioId: HNDL_OPENAEV_SCENARIO.id,
    name: HNDL_OPENAEV_SCENARIO.name,
    tags: [...HNDL_OPENAEV_SCENARIO.tags],
    injectorTypes: [DEFAULT_MEASUREMENT_RULE.injectorType],
    recurrence: HNDL_OPENAEV_SCENARIO.recurrence,
    recurrenceStart: waveAt(0),
    lastSimulationId: HNDL_CHECK_WAVES[1].simulationId,
    lastRunAt: waveAt(1),
    createdAt: waveAt(0),
    updatedAt: waveAt(1),
  });
  await db.insert(controlPointAttachments).values({
    tenantId: Tenant_Acme,
    controlPointId: ControlPoint_HndlWeeklyCheck,
    capabilityId: capabilityIdOf(DEFAULT_MEASUREMENT_RULE.capabilityExternalId),
    origin: 'rule',
    ruleId: defaultMeasurementRuleId(Tenant_Acme),
    createdAt: waveAt(0),
  });
  await db.insert(openaevCheckVerdicts).values(verdicts.map((verdict, index) => ({ id: hndlDemoVerdictId(index), ...verdict })));
  await db.insert(openaevAssets).values(HNDL_ASSET_SPECS.map((_spec, index) => ({
    tenantId: Tenant_Acme,
    connectorId: IntegrationSetting_AcmeOpenaev,
    sourceAssetId: hndlOpenaevAssetId(index),
    openaevTenantId: HNDL_OPENAEV_TENANT_ID,
    needsDescriptionFetch: false,
    isEndpoint: true,
  })));

  const evidenceRows: Array<typeof assetEvidence.$inferInsert> = [];
  const sourceRows: Array<typeof assetEvidenceSources.$inferInsert> = [];
  const historyRows: Array<typeof assetEvidenceHistory.$inferInsert> = [];
  const verdictRows: Array<typeof assetEvidenceVerdicts.$inferInsert> = [];
  HNDL_ASSET_SPECS.forEach((spec, assetIndex) => {
    for (const { defect, firstWave, lastWave, closedAtWave } of defectsOf(spec)) {
      const findingIndex = evidenceRows.length;
      const id = hndlDemoFindingId(findingIndex);
      const openedAt = waveAt(firstWave);
      const lastReportedAt = waveAt(lastWave);
      const closedAt = closedAtWave === null ? null : waveAt(closedAtWave);
      const wave = HNDL_CHECK_WAVES[lastWave];
      const sourceFindingId = `${hndlOpenaevAssetId(assetIndex)}:tls-pqc:${defectKey(defect)}`;
      evidenceRows.push({
        id,
        supportingAssetId: hndlDemoAssetId(assetIndex),
        tenantId: Tenant_Acme,
        misconfigurationCheck: 'tls-pqc',
        misconfigurationKind: defect.kind,
        misconfigurationPort: defect.port,
        evaluatedAt: lastReportedAt,
        sourceSimulationId: wave.simulationId,
        sourceInjectId: wave.injectId,
        createdAt: openedAt,
        updatedAt: closedAt ?? openedAt,
      });
      sourceRows.push({
        id: hndlDemoFindingSourceId(findingIndex),
        tenantId: Tenant_Acme,
        assetEvidenceId: id,
        connectorId: IntegrationSetting_AcmeOpenaev,
        sourceFindingId,
        scope: tlsPqcScope(hndlOpenaevAssetId(assetIndex)),
        isExposed: true,
        reason: defect.line,
        externalReference: `${wave.injectId}:${defectKey(defect)}`,
        firstSeenAt: openedAt,
        lastSeenAt: lastReportedAt,
        lastReportedAt,
        evaluatedAt: lastReportedAt,
      });
      historyRows.push({
        id: hndlDemoFindingHistoryId(findingIndex, 0),
        tenantId: Tenant_Acme,
        assetEvidenceId: id,
        stateChangedAt: openedAt,
        observedAt: openedAt,
        state: 'applicable',
        reason: defect.line,
        origin: 'exposed',
      });
      verdictRows.push({
        id: hndlDemoFindingHistoryId(findingIndex, 0),
        tenantId: Tenant_Acme,
        assetEvidenceId: id,
        connectorId: IntegrationSetting_AcmeOpenaev,
        sourceFindingId,
        isExposed: true,
        observedAt: openedAt,
        recordedAt: openedAt,
      });
      if (closedAt !== null) {
        historyRows.push({
          id: hndlDemoFindingHistoryId(findingIndex, 1),
          tenantId: Tenant_Acme,
          assetEvidenceId: id,
          stateChangedAt: closedAt,
          observedAt: closedAt,
          state: 'dismissed',
          reason: RETIREMENT_REASON,
          origin: 'no_longer_reported',
        });
      }
    }
  });
  await db.insert(assetEvidence).values(evidenceRows);
  await db.insert(assetEvidenceSources).values(sourceRows);
  await db.insert(assetEvidenceHistory).values(historyRows);
  await db.insert(assetEvidenceVerdicts).values(verdictRows);
  // The latest check walked each asset it reached whole: what it left out reads as no longer reported.
  await db.insert(assetEnumerations).values(HNDL_ASSET_SPECS.flatMap((spec, index) => {
    const latest = spec.checks.at(-1);
    return latest === undefined || latest.verdict === 'skipped' ? [] : [{
      tenantId: Tenant_Acme,
      connectorId: IntegrationSetting_AcmeOpenaev,
      supportingAssetId: hndlDemoAssetId(index),
      scope: tlsPqcScope(hndlOpenaevAssetId(index)),
      lastReportedAt: waveAt(latest.wave),
    }];
  }));

  const assessed = HNDL_DIT_ASSESSMENTS.map((assessment) => ({ assessment, capabilityId: capabilityIdOf(assessment.externalId) }));
  await db.insert(controlCapabilityAssessments).values(assessed.map(({ assessment, capabilityId }, index) => ({
    id: hndlDemoAssessmentId(index),
    capabilityId,
    tenantId: Tenant_Acme,
    strengthRung: assessment.strength,
    coverageBucket: assessment.coverage,
  })));
  await db.insert(controlCapabilityAssessmentEvents).values(assessed.map(({ assessment, capabilityId }, index) => ({
    id: hndlDemoAssessmentEventId(index),
    capabilityId,
    tenantId: Tenant_Acme,
    userId: User_Admin,
    type: 'assessment_set' as const,
    oldStrength: null,
    newStrength: assessment.strength,
    oldCoverage: null,
    newCoverage: assessment.coverage,
    createdAt: daysAgo(now, assessment.declaredDaysAgo),
  })));
};

/** The mirror rows as the live stream writes them, marked, then folded into threats by the rebuild the stream would wake. */
const seedThreatIntelligence = async ({ db, services, now }: Pick<SeedContext, 'db' | 'services' | 'now'>) => {
  await db.insert(openctiStreamObjects).values(buildHndlMirrorObjects(now).map((object, index) => {
    const relationship = object.type === 'relationship';
    const createdByRef = object['created_by_ref'];
    return {
      id: hndlDemoMirrorObjectId(index),
      tenantId: Tenant_Acme,
      stixId: object.id,
      stixType: object.type,
      sourceRef: relationship ? String(object['source_ref']) : null,
      targetRef: relationship ? String(object['target_ref']) : null,
      relationshipType: relationship ? String(object['relationship_type']) : null,
      createdByRef: typeof createdByRef === 'string' ? createdByRef : null,
      data: object,
      pending: true,
    };
  }));
  const mirror = services.withOrigin(acmeJobOrigin('opencti-mirror-rebuild')).openctiConnector;
  let after: Awaited<ReturnType<typeof mirror.rebuildPendingBatch>>['bound'] | undefined;
  for (let batch = 0; batch < MIRROR_REBUILD_BATCHES; batch++) {
    const result = await mirror.rebuildPendingBatch(Tenant_Acme, 100, after ?? undefined);
    if (result.failures.length > 0) {
      throw new Error(`[platform-seed] The demonstration actors could not be rebuilt from the mirror: ${result.failures.map((failure) => failure.stixId).join(', ')}`);
    }
    if (!result.locked || result.scanned === 0 || result.bound === null) {
      break;
    }
    after = result.bound;
  }

  const admin = services.withOrigin(acmeAdminOrigin);
  await admin.thirdParties.createThirdParty({
    id: ThirdParty_LedgerlineAnalytics,
    name: 'Ledgerline Analytics',
    description: 'Benchmarks the bank\'s credit and pricing models against anonymised market cohorts; receives model inputs daily.',
    relationship: 'provider',
    domains: ['ledgerline-analytics.example'],
    openctiOrganizationStixId: LEDGERLINE_ORGANIZATION_STIX_ID,
  });
  for (const thirdParty of [
    {
      id: ThirdParty_MeridianPensionFund,
      name: 'Meridian Pension Fund',
      description: 'Institutional client whose portfolio holdings and member data the bank keeps in custody.',
      relationship: 'customer',
      domains: ['meridian-pension.example', 'members.meridian-pension.example'],
    },
    {
      id: ThirdParty_NorthgateClearing,
      name: 'Northgate Clearing',
      description: 'Clearing house settling the bank\'s securities trades.',
      relationship: 'partner',
      domains: ['northgate-clearing.example'],
    },
    {
      id: ThirdParty_AcmeBankSecurities,
      name: 'Acme Bank Securities',
      description: 'Brokerage subsidiary sharing the bank\'s trading platform.',
      relationship: 'subsidiary',
      domains: ['acme-securities.example'],
    },
  ] as const) {
    await admin.thirdParties.createThirdParty({ ...thirdParty, openctiOrganizationStixId: null });
  }
  await admin.thirdParties.setThirdPartyEndpoints(
    ThirdParty_LedgerlineAnalytics,
    HNDL_ASSET_SPECS.flatMap((spec, index) => (spec.thirdPartyEndpoint === true ? [hndlDemoAssetId(index)] : [])),
  );
};

const seedScenarios = async ({ db, services, now }: Pick<SeedContext, 'db' | 'services' | 'now'>) => {
  const admin = services.withOrigin(acmeAdminOrigin);
  const attackOutcomeId = deriveSeedId(Tenant_Acme, AttackOutcome_HarvestNowDecryptLater);
  await admin.riskScenarios.createRiskScenario({
    id: RiskScenario_HndlCustomerData,
    organizationId: Organization_AcmeDigital,
    ownerId: User_Alice,
    name: 'Encrypted Data Exfiltration on Digital Banking Customer Data',
    description: 'An intelligence service records the encrypted traffic and archives carrying customer account data today, to read them once a quantum computer breaks the key exchange that protects them.',
    attackOutcomeId,
    primaryAssetIds: [PrimaryAsset_DigitalCustomerData],
    entryPath: 'any_initial_access',
    framing: 'full_chain',
  });
  await admin.riskScenarios.createRiskScenario({
    id: RiskScenario_HndlCustomerTrafficAssumed,
    organizationId: Organization_AcmeDigital,
    ownerId: User_Alice,
    name: 'Recorded Customer Traffic Decrypted Later',
    description: 'Taking as given that an adversary already sits on the path of the customer traffic, how much of what it records stays readable beyond the quantum horizon.',
    attackOutcomeId,
    primaryAssetIds: [PrimaryAsset_DigitalCustomerData],
    framing: 'access_assumed',
  });
  await admin.riskScenarios.createRiskScenario({
    id: RiskScenario_HndlQuantResearchThirdParty,
    organizationId: Organization_AcmeDigital,
    ownerId: User_Bob,
    name: 'Encrypted Data Exfiltration on Quantitative Research Models via Ledgerline',
    description: 'Model inputs and back-test results sent to the Ledgerline Analytics benchmarking service are recorded on the wire, outside the bank\'s perimeter.',
    attackOutcomeId,
    primaryAssetIds: [PrimaryAsset_QuantResearchModels],
    entryPath: 'outside_perimeter',
    framing: 'full_chain',
  });

  // A scenario taking the access to the traffic as given counts captures, which the analyst sets.
  await db.update(riskScenarios).set({ tefMode: 'manual' }).where(eq(riskScenarios.id, RiskScenario_HndlCustomerTrafficAssumed));
  await db.insert(crqIndicatorTefInputs).values({
    riskScenarioId: RiskScenario_HndlCustomerTrafficAssumed,
    ...HNDL_ACCESS_ASSUMED_TEF,
    updatedAt: daysAgo(now, 30),
  });

  await deriveAcmeQuestionnaireEstimates(services);
};

/**
 * The harvest now, decrypt later demonstration, off unless the profile asks for it. Its risk scope is
 * its own, so the Acme Bank budget reviews price none of its scenarios. It runs after every estate
 * seeder whose rows it names and before the mixtures, which must weigh its actors.
 */
registerPlatformSeed('hndl-demo', async ({ db, services, now, hndlDemo }) => {
  if (!hndlDemo) {
    return;
  }
  await seedEstate({ db, now });
  await seedThreatIntelligence({ db, services, now });
  await seedScenarios({ db, services, now });
});
