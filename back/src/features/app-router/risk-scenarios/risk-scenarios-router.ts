import type { allServiceDefinitions, createServices, SupportingAssetExposure } from '@app/module';
import {
  ASSET_CATEGORY_VALUES,
  ASSET_CRITICALITY_VALUES,
  assetEvidence,
  attackOutcomes,
  COVERAGE_BUCKETS,
  CRITERION_INHERITANCES,
  CVE_ID_PATTERN,
  cveGainState,
  DATA_SENSITIVITY_MAX_YEARS,
  DEPENDENCY_GRAPH_DEFAULT_DEPTH,
  DEPENDENCY_GRAPH_FOLDS,
  DEPENDENCY_GRAPH_MAX_DEPTH,
  DEPENDENCY_LINK_KINDS,
  DISMISSAL_TYPE_VALUES,
  EVIDENCE_HEALTH_STATES,
  EVIDENCE_HISTORY_ORIGINS,
  FINDING_DEFINITION_KIND_VALUES,
  FINDING_LIST_STATES,
  leverRank,
  MISCONFIGURATION_KIND_VALUES,
  organizations,
  pageOfFixes,
  PLAYED_INITIAL_ACCESS_TECHNIQUES,
  riskScenarios,
  SCENARIO_ENTRY_PATHS,
  SCENARIO_FINDING_OPERATOR_FILTERS,
  SCENARIO_FINDING_SEVERITY_FILTERS,
  SCENARIO_FINDING_SORT_KEYS,
  SCENARIO_FINDING_TYPE_FILTERS,
  SCENARIO_FRAMINGS,
  SCENARIO_INPUT_KINDS,
  SCENARIO_PROPOSALS,
  SCENARIO_READINESS_STATUSES,
  SCENARIO_SUPPORTING_ASSET_SORT_KEYS,
  ScenarioProposalRefusedError,
  scenarioProposalsOf,
  SEVERITY_BANDS,
  STRENGTH_RUNGS,
  SUPPORT_TO_PRIMARY_LINK_ROLES,
  THREAT_ENTITY_TYPES,
} from '@app/module';
import { TRPCError } from '@trpc/server';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { ActivityHooks } from '../../../services/usage-telemetry';
import type { TenantProcedure } from '../app-router-router';
import { router } from '../../../trpc';
import { CveGainSchema } from '../cve-gain';
import { resolveMappedOrganizationId } from '../estate';
import { FailingFixLeverSchema } from '../failing-fix-lever';
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT, pagedInput, pagedOutput } from '../pagination';
import { countRiskScenarioEdit } from '../usage-telemetry/count-edit';
import { createLogger } from '../../../utils/logger';
import { RiskToleranceSchema } from '../risk-tolerance';
import { withBadRequestOn } from '../structured-error-conflict';
import { enqueueScenarioRecompute } from '../../financial-estimates-recompute/financial-estimates-recompute-queue';

const { logFromError } = createLogger({ feature: 'risk-scenarios' });

// The derivation marker is internal bookkeeping, not part of a scenario's wire shape: it says which
// answers the estimates cover, which the Financial Impact summary already reports as a verdict.
// The markings are enforced by the policy layer and reach the wire with the marking API (CTEM marking
// parity, G2 slice 3), not before.
const RiskScenariosSchema = createSelectSchema(riskScenarios).omit({ tenantId: true, derivedAnswersUpdatedAt: true, nameFolded: true, markingRefs: true }).extend({
  entryPath: z.enum(SCENARIO_ENTRY_PATHS),
  framing: z.enum(SCENARIO_FRAMINGS),
});
const OrganizationsSchema = createSelectSchema(organizations);
const AttackOutcomesSchema = createSelectSchema(attackOutcomes).omit({ nameFolded: true });

const ControlCapabilityForScenarioSchema = z.object({
  id: z.uuid(),
  externalId: z.string(),
  name: z.string(),
  strengthRung: z.enum(STRENGTH_RUNGS),
  coverageBucket: z.enum(COVERAGE_BUCKETS),
  strengthSource: z.enum(['tenant', 'scope']),
  coverageSource: z.enum(['tenant', 'scope']),
  isAssessed: z.boolean(),
  mitreTechniqueIds: z.array(z.uuid()),
});
const RelationSummarySchema = z.object({ id: z.uuid(), name: z.string() });
const NamedRefSchema = z.object({ id: z.uuid(), name: z.string().nullable() });
/** A supporting asset, or a primary one whose `derivedName` is always `null`. */
const AssetRefSchema = NamedRefSchema.extend({ derivedName: z.string().nullable() });
const CriterionGradeSchema = z.enum(CRITERION_INHERITANCES);
const CriteriaGradesSchema = z.object({
  availability: CriterionGradeSchema,
  integrity: CriterionGradeSchema,
  confidentiality: CriterionGradeSchema,
  traceability: CriterionGradeSchema,
});
const ScenarioSupportingAssetsSchema = z.object({
  attackOutcome: z.object({ id: z.uuid(), name: z.string(), criteriaReached: CriteriaGradesSchema }),
  primaryAssets: z.array(RelationSummarySchema),
  assets: z.array(z.object({
    supportingAssetId: z.uuid(),
    supportingAssetName: z.string().nullable(),
    supportingAssetDerivedName: z.string().nullable(),
    depth: z.number().int(),
    via: z.array(AssetRefSchema),
    roles: z.array(z.enum(SUPPORT_TO_PRIMARY_LINK_ROLES)),
    outOfScope: z.boolean(),
    impact: z.number(),
    contributions: z.array(z.object({
      primaryAssetId: z.uuid(),
      primaryAssetName: z.string(),
      hops: z.number().int(),
      chain: z.array(AssetRefSchema),
      roles: z.array(z.enum(SUPPORT_TO_PRIMARY_LINK_ROLES)),
      criteria: CriteriaGradesSchema,
      outcomeTotal: z.number(),
      transmittedTotal: z.number(),
      share: z.number(),
      contribution: z.number(),
    })),
  })),
});

const ScenarioSupportingAssetsPageSchema = pagedOutput(ScenarioSupportingAssetsSchema.shape.assets.element).extend({
  attackOutcome: ScenarioSupportingAssetsSchema.shape.attackOutcome,
  primaryAssets: ScenarioSupportingAssetsSchema.shape.primaryAssets,
  directCount: z.number().int(),
  transitiveCount: z.number().int(),
});

const ASSET_EXPOSURE_VALUES = ['internet_facing', 'internal', 'unknown'] as const satisfies ReadonlyArray<SupportingAssetExposure>;
const RiskScenarioDependencyGraphSchema = z.object({
  primaryAssets: z.array(RelationSummarySchema),
  attackOutcome: z.object({ name: z.string(), criteriaReached: CriteriaGradesSchema }).nullable(),
  assets: z.array(z.object({
    id: z.uuid(),
    name: z.string().nullable(),
    derivedName: z.string().nullable(),
    categoryId: z.enum(ASSET_CATEGORY_VALUES),
    criticality: z.enum(ASSET_CRITICALITY_VALUES),
    exposure: z.enum(ASSET_EXPOSURE_VALUES),
    ownerName: z.string().nullable(),
    firstSeenAt: z.date().nullable(),
    lastSeenAt: z.date().nullable(),
    postureScore: z.number().int().nullable(),
    criticalFindingCount: z.number().int(),
    highFindingCount: z.number().int(),
    impact: z.number(),
    contributions: ScenarioSupportingAssetsSchema.shape.assets.element.shape.contributions,
  })),
  links: z.array(z.object({
    id: z.uuid(),
    dependentId: z.uuid(),
    providerId: z.uuid(),
    kind: z.enum(DEPENDENCY_LINK_KINDS),
    roles: z.array(z.enum(SUPPORT_TO_PRIMARY_LINK_ROLES)).nullable(),
    attackShare: z.object({ outcomeTotal: z.number(), transmittedTotal: z.number(), share: z.number() }).nullable(),
  })),
  truncated: z.array(z.object({ assetId: z.uuid(), hiddenProviderCount: z.number().int(), foldedBy: z.enum(DEPENDENCY_GRAPH_FOLDS) })),
  hiddenAssetCount: z.number().int(),
});

const ExploitationTechniqueSchema = z.object({
  techniqueExternalId: z.string(),
  techniqueName: z.string(),
  lane: z.enum(['supplied', 'curated', 'structural', 'topology']),
  confidence: z.enum(['high', 'medium', 'low']),
});
const ExploitationReadingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('named'), lanes: z.array(z.enum(['supplied', 'curated'])) }),
  z.object({
    kind: z.literal('topology'),
    reading: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('weakness'), cwe: z.string() }),
      z.object({
        kind: z.literal('vector'),
        attackVector: z.string(),
        userInteraction: z.string(),
        privilegesRequired: z.string(),
        exposure: z.enum(ASSET_EXPOSURE_VALUES),
      }),
    ]),
  }),
  z.object({ kind: z.literal('none') }),
]);
const CVE_EXPLOITATION_MAX_ASSETS = 500;
const CveExploitationSchema = z.object({
  cve: z.object({ cveId: z.string(), cveTitle: z.string().nullable(), cvss: z.number().nullable(), cvssVector: z.string().nullable() }),
  byExposure: z.array(z.object({
    exposure: z.enum(ASSET_EXPOSURE_VALUES),
    techniques: z.array(ExploitationTechniqueSchema),
    reading: ExploitationReadingSchema,
    assetCount: z.number().int(),
  })),
  assets: z.array(z.object({
    supportingAssetId: z.uuid(),
    supportingAssetName: z.string().nullable(),
    supportingAssetDerivedName: z.string().nullable(),
    depth: z.number().int(),
    impact: z.number(),
    exposure: z.enum(ASSET_EXPOSURE_VALUES),
    primaryAssets: z.array(RelationSummarySchema),
    techniques: z.array(ExploitationTechniqueSchema),
    reading: ExploitationReadingSchema,
  })),
  total: z.number().int(),
});

const EVIDENCE_HEALTH_MAX_ASSETS = 500;
const EvidenceHealthSchema = z.object({
  assets: z.array(z.object({
    supportingAssetId: z.uuid(),
    supportingAssetName: z.string().nullable(),
    supportingAssetDerivedName: z.string().nullable(),
    /** The asset's markings (STIX ids): a caller that shows the name to others keeps a marked one out. */
    markingRefs: z.array(z.string()),
    impact: z.number(),
    state: z.enum(EVIDENCE_HEALTH_STATES),
    lastEvidenceAt: z.date().nullable(),
    sources: z.array(z.object({ connectorId: z.uuid().nullable(), origin: z.enum(['connector', 'user', 'xtm_one']), lastSeenAt: z.date().nullable() })),
  })),
  counts: z.record(z.enum(EVIDENCE_HEALTH_STATES), z.number().int()),
  /** The scenario's own markings (STIX ids), for the same reason. */
  markingRefs: z.array(z.string()),
  sources: z.array(z.object({
    kind: z.string(),
    lastRunAt: z.date().nullable(),
    latestTotal: z.number().int(),
    previousTotal: z.number().int().nullable(),
    emptied: z.boolean(),
  })),
  total: z.number().int(),
});

const RiskScenarioWithRelationsSchema = RiskScenariosSchema.extend({
  organization: OrganizationsSchema.pick({ id: true, name: true }).nullable(),
  attackOutcome: AttackOutcomesSchema.pick({ id: true, name: true }),
  primaryAssets: z.array(RelationSummarySchema),
  // Null when the scenario names no owner, and when it names one the reader cannot see.
  owner: NamedRefSchema.nullable(),
});

/** The scenario's loss scope, ordered by the catalogue. `code` is what the frontend translates on. */
const RiskScenarioDetailSchema = RiskScenarioWithRelationsSchema.extend({
  businessValueCategories: z.array(z.object({ id: z.uuid(), code: z.string(), name: z.string() })),
  /** What the scenario's outcome lets it choose beyond the defaults, and so what its detail shows. */
  scenarioProposals: z.array(z.enum(SCENARIO_PROPOSALS)),
});

const ScenarioInputKindSchema = z.enum(SCENARIO_INPUT_KINDS);

// XTM One's scenario list tool prints the description.
const RiskScenarioOverviewSchema = RiskScenarioWithRelationsSchema.pick({
  id: true,
  organizationId: true,
  name: true,
  description: true,
  organization: true,
  attackOutcome: true,
  primaryAssets: true,
  owner: true,
}).extend({
  /** True when the scenario's scope maps nothing, which retires the run below rather than the row. */
  noMappedAsset: z.boolean(),
  latestRun: z.object({
    runId: z.uuid(),
    createdAt: z.date(),
    aleMean: z.number().nullable(),
    aleP10: z.number().nullable(),
    aleP90: z.number().nullable(),
    lefMean: z.number().nullable(),
    techniqueCount: z.number().int(),
    coveredTechniqueCount: z.number().int(),
  }).nullable(),
  /** Oldest first, one per distinct run: the quantified runs in force at instants spread over the window, for the sparkline. */
  lifeline: z.array(z.object({
    at: z.date(),
    aleMean: z.number(),
    aleP10: z.number().nullable(),
    aleP90: z.number().nullable(),
  })),
  /** The lifeline's oldest point against its newest, absent until it carries two priced points. */
  changeOverLifeline: z.object({
    delta: z.number(),
    deltaPct: z.number().nullable(),
    spanDays: z.number(),
  }).nullable(),
  readiness: z.object({
    status: z.enum(SCENARIO_READINESS_STATUSES),
    missing: z.array(ScenarioInputKindSchema),
    outdated: z.array(ScenarioInputKindSchema),
  }),
});

const RiskScenarioFindingPathSchema = z.object({
  viaAssetId: z.uuid(),
  viaAssetName: z.string().nullable(),
  viaAssetDerivedName: z.string().nullable(),
  depth: z.number().int(),
});

const RiskScenarioFindingExploitedBySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  entityType: z.enum(THREAT_ENTITY_TYPES),
  mitreGroupId: z.string().nullable(),
  activityScore: z.number().min(0).max(1).nullable(),
});

const RiskScenarioFindingSchema = createSelectSchema(assetEvidence).pick({
  id: true,
  supportingAssetId: true,
  userId: true,
  createdAt: true,
}).extend({
  supportingAssetName: z.string().nullable(),
  supportingAssetDerivedName: z.string().nullable(),
  findingType: z.enum(FINDING_DEFINITION_KIND_VALUES),
  // Null on a misconfiguration, which names its defect instead.
  cveId: z.string().nullable(),
  cveTitle: z.string().nullable(),
  misconfigurationKind: z.enum(MISCONFIGURATION_KIND_VALUES).nullable(),
  /** A compliance check's name, as its definition reads it. */
  checkTitle: z.string().nullable(),
  // Empty for an asset of the tenant's own.
  thirdParties: z.array(z.object({ id: z.uuid(), name: z.string() })),
  cvss: z.number().nullable(),
  epss: z.number().nullable(),
  kev: z.boolean(),
  currentState: z.enum(['applicable', 'dismissed']).nullable(),
  stateChangedAt: z.date().nullable(),
  stateReason: z.string().nullable(),
  stateOrigin: z.enum(EVIDENCE_HISTORY_ORIGINS).nullable(),
  dismissalType: z.enum(DISMISSAL_TYPE_VALUES).nullable(),
  // The walk is breadth first, so the first way in is a shortest one.
  firstPath: RiskScenarioFindingPathSchema.nullable(),
  pathCount: z.number().int(),
  exploitedBy: z.array(RiskScenarioFindingExploitedBySchema),
  // On a vulnerability, null together until the finding's first score lands: they are read from its
  // projection row, and an empty `sources` would read as a finding no connector reports. A
  // misconfiguration, never scored, carries its own.
  score: z.number().nullable(),
  band: z.enum(SEVERITY_BANDS).nullable(),
  assetCategoryId: z.enum(ASSET_CATEGORY_VALUES).nullable(),
  sources: z.array(z.string()).nullable(),
  lastEvaluatedAt: z.date().nullable(),
  firstSeenAt: z.date().nullable(),
});

const ScenarioFixSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('vulnerability'),
    key: z.string(),
    cveId: z.string(),
    cveTitle: z.string().nullable(),
    gain: CveGainSchema,
    affectedAssets: z.number().int(),
  }),
  z.object({
    kind: z.literal('misconfiguration'),
    key: z.string(),
    // The control whose page lists the measured control or layer.
    controlId: z.uuid(),
    controlName: z.string(),
    // The third party to ask, null for the tenant's own assets.
    thirdParty: z.object({ id: z.uuid(), name: z.string() }).nullable(),
    gain: FailingFixLeverSchema,
    affectedAssets: z.number().int(),
    olderThanHeadline: z.boolean(),
  }),
]);

const ScenarioFixesSchema = pagedOutput(ScenarioFixSchema).extend({
  // The latest run's mean annual loss, which a gain reads as a share of.
  baselineAle: z.number().nullable(),
  mixturePending: z.boolean(),
  // Whether the scenario has fixes besides its CVEs, which a third party may be the one to make.
  withLevers: z.boolean(),
});

const normalizeCveId = (cveId: string) => cveId.trim().toUpperCase();

type ScopedServices = Pick<
  ReturnType<ReturnType<typeof createServices<typeof allServiceDefinitions>>['withOrigin']>,
  'riskScenarios' | 'organizations' | 'threatAnalyses' | 'findingScore'
>;
type ListedFindingRow = Awaited<ReturnType<ScopedServices['riskScenarios']['listFindingsForRiskScenario']>>['items'][number];
type ScenarioFindingRow = Omit<ListedFindingRow, 'assetCategoryId'> & { assetCategoryId: ListedFindingRow['assetCategoryId'] | null };

/**
 * A scenario taking the access to the traffic as given counts captures, not the campaigns the
 * estimate counts: the analyst sets its frequency, starting from the estimate it had. Caught, since
 * the scenario is already committed.
 */
const setTefByHand = async (
  scoped: Pick<ReturnType<ReturnType<typeof createServices<typeof allServiceDefinitions>>['withOrigin']>, 'crqIndicators'>,
  tenantId: string,
  riskScenarioId: string,
) => {
  try {
    await scoped.crqIndicators.setTefMode(riskScenarioId, 'manual', tenantId);
  } catch (error) {
    logFromError(error, 'Could not set the threat event frequency by hand for a scenario assuming the access to the traffic', { riskScenarioId });
  }
};

/**
 * Adds to each finding its score and the threat analyses relevant to the scenario that exploit its
 * CVE. Read for `findings` alone, so a page costs its own rows, not the scenario's.
 */
const withScoreAndThreats = async (
  scoped: ScopedServices,
  riskScenarioId: string,
  findings: Array<ScenarioFindingRow>,
): Promise<Array<z.infer<typeof RiskScenarioFindingSchema>>> => {
  if (findings.length === 0) {
    return [];
  }

  const scenario = await scoped.riskScenarios.getRiskScenario(riskScenarioId);
  if (!scenario) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Risk scenario not found' });
  }
  const organization = await scoped.organizations.getOrganization(scenario.organizationId);
  if (!organization) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Risk scope not found' });
  }

  const cveTargets = await scoped.threatAnalyses.getAnalysesTargetingCves(
    [...new Set(findings.flatMap((finding) => (finding.cveId === null ? [] : [normalizeCveId(finding.cveId)])))],
  );

  const exploitedByCve = new Map<string, Array<z.infer<typeof RiskScenarioFindingExploitedBySchema>>>();
  if (cveTargets.length > 0) {
    const { items: relevant } = await scoped.threatAnalyses.getRelevantForScenario({
      attackOutcomeId: scenario.attackOutcomeId,
      countryIds: organization.countryIds,
      sectorIds: organization.sectorId ? [organization.sectorId] : [],
      organizationCountryNames: organization.countries.map((country) => country.name),
      organizationSectorName: organization.sector?.name ?? null,
      analysisIds: [...new Set(cveTargets.map((target) => target.analysisId))],
    });

    const cveIdsByAnalysisId = new Map<string, Array<string>>();
    for (const target of cveTargets) {
      const cveIds = cveIdsByAnalysisId.get(target.analysisId) ?? [];
      cveIds.push(normalizeCveId(target.cveId));
      cveIdsByAnalysisId.set(target.analysisId, cveIds);
    }

    for (const analysis of relevant) {
      for (const cveId of cveIdsByAnalysisId.get(analysis.id) ?? []) {
        const entries = exploitedByCve.get(cveId) ?? [];
        if (!entries.some((entry) => entry.id === analysis.id)) {
          entries.push({
            id: analysis.id,
            name: analysis.name,
            entityType: analysis.entityType,
            mitreGroupId: analysis.mitreGroupId,
            activityScore: analysis.activityScore,
          });
        }
        exploitedByCve.set(cveId, entries);
      }
    }
  }

  const scored = await scoped.findingScore.getScoredFindingsByEvidenceIds(findings.map((finding) => finding.id));
  const scoredById = new Map(scored.map((row) => [row.evidenceId, row]));

  return findings.map(({ misconfigurationSources, evaluatedAt, assetCategoryId, ...finding }) => {
    const score = scoredById.get(finding.id);
    const own = misconfigurationSources === null
      ? null
      : { assetCategoryId, sources: misconfigurationSources, lastEvaluatedAt: evaluatedAt, firstSeenAt: finding.createdAt };
    return {
      ...finding,
      exploitedBy: finding.cveId === null ? [] : exploitedByCve.get(normalizeCveId(finding.cveId)) ?? [],
      score: score?.score ?? null,
      band: score?.band ?? null,
      assetCategoryId: score?.assetCategoryId ?? own?.assetCategoryId ?? null,
      sources: score?.sources ?? own?.sources ?? null,
      lastEvaluatedAt: score?.lastEvaluatedAt ?? own?.lastEvaluatedAt ?? null,
      firstSeenAt: score?.firstSeenAt ?? own?.firstSeenAt ?? null,
    };
  });
};

const ScenarioFindingsSummarySchema = z.object({
  critical: z.number().int(),
  high: z.number().int(),
  medium: z.number().int(),
  low: z.number().int(),
  unscored: z.number().int(),
  dismissed: z.number().int(),
  total: z.number().int(),
  unfiltered: z.number().int(),
});

/**
 * Harvest now, decrypt later: a data sensitivity lifetime and a decryption horizon, in years. Set
 * together (both numbers) or cleared together (both null); the database refuses one without the other.
 */
const SensitivityLifetimeYearsSchema = z.number().positive().max(DATA_SENSITIVITY_MAX_YEARS);
const DecryptionHorizonYearsSchema = z.number().min(0).max(DATA_SENSITIVITY_MAX_YEARS);
const dataSensitivityPairIssue = (
  value: { sensitivityLifetimeYears?: number | null, decryptionHorizonYears?: number | null },
  context: z.RefinementCtx,
) => {
  const lifetimeSet = value.sensitivityLifetimeYears !== undefined;
  const horizonSet = value.decryptionHorizonYears !== undefined;
  if (lifetimeSet !== horizonSet || (value.sensitivityLifetimeYears === null) !== (value.decryptionHorizonYears === null)) {
    context.addIssue({
      code: 'custom',
      path: ['decryptionHorizonYears'],
      message: 'The data sensitivity lifetime and the decryption horizon are set together or cleared together',
    });
  }
};

/**
 * Where the scenario's attack starts and how much of the chain it prices. A chosen initial access, and
 * it alone, names its technique, so the technique travels with the entry path that asks for it.
 */
const ScenarioEntryFields = {
  entryPath: z.enum(SCENARIO_ENTRY_PATHS).optional(),
  initialAccessTechniqueExternalId: z.string().refine((externalId) => PLAYED_INITIAL_ACCESS_TECHNIQUES.includes(externalId), {
    error: 'Not an initial access technique a scenario can enter through',
  }).nullable().optional(),
  framing: z.enum(SCENARIO_FRAMINGS).optional(),
};
const scenarioEntryIssue = (
  value: { entryPath?: string, initialAccessTechniqueExternalId?: string | null },
  context: z.RefinementCtx,
) => {
  const named = value.initialAccessTechniqueExternalId !== undefined && value.initialAccessTechniqueExternalId !== null;
  if (value.entryPath === undefined ? value.initialAccessTechniqueExternalId !== undefined : (value.entryPath === 'chosen_initial_access') !== named) {
    context.addIssue({
      code: 'custom',
      path: ['initialAccessTechniqueExternalId'],
      message: 'An initial access technique is named with a chosen initial access entry path, and with it alone',
    });
  }
};

const NAMES_BY_IDS_CAP = 200;
const NameByIdSchema = z.object({ id: z.string(), name: z.string() });

export const riskScenariosRouter = (procedure: TenantProcedure, telemetry: ActivityHooks = {}) => router({
  createRiskScenario: procedure
    .input(z.object({
      id: z.uuid(),
      organizationId: z.uuid(),
      name: z.string().min(1),
      description: z.string().nullable(),
      ownerId: z.uuid().nullable().optional(),
      attackOutcomeId: z.uuid(),
      primaryAssetIds: z.array(z.uuid()).optional().default([]),
      businessValueCategoryIds: z.array(z.uuid()).optional(),
      sensitivityLifetimeYears: SensitivityLifetimeYearsSchema.nullable().optional(),
      decryptionHorizonYears: DecryptionHorizonYearsSchema.nullable().optional(),
      ...ScenarioEntryFields,
    }).superRefine(dataSensitivityPairIssue).superRefine(scenarioEntryIssue))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      const scopedServices = services.withOrigin(origin);
      const result = await withBadRequestOn(ScenarioProposalRefusedError, () => scopedServices.riskScenarios.createRiskScenario(input));
      if (input.framing === 'access_assumed') {
        await setTefByHand(scopedServices, origin.tenantId, input.id);
      }
      // A scoped ask on top of the dispatcher's own: the analyst lands on this scenario's
      // Financial Impact tab straight after the wizard, and the dispatcher's debounce is a
      // latency budget, not a catch-up one. It costs one extra run, the scoped payload being
      // undedupable against the dispatcher's `payload: {}`.
      //
      // Caught, since the scenario is already committed: reporting the creation as failed would
      // send the wizard to retry the same client-generated id onto a row that exists, and the
      // dispatcher books the recompute anyway.
      try {
        await enqueueScenarioRecompute(scopedServices, origin, origin.tenantId, input.id);
      } catch (error) {
        logFromError(error, 'Could not ask for a recompute after a risk scenario creation', { riskScenarioId: input.id });
      }
      try {
        // Anonymous usage telemetry: one successful risk scenario creation,
        // no content. Recorded after the service call so failures don't count.
        telemetry.onRiskScenarioCreated?.();
      } catch {
        // Telemetry must never break the business flow.
      }
      return result;
    }),
  // The attack outcome is fixed at creation: it carries the scenario's timing assumptions and the
  // threat intelligence attached to it, so changing it after the fact invalidates both silently.
  // Absent from the input object, a stale client payload carrying it is refused by zod.
  updateRiskScenario: procedure
    .input(z.object({
      id: z.uuid(),
      name: z.string().min(1).optional(),
      description: z.string().nullable().optional(),
      ownerId: z.uuid().nullable().optional(),
      primaryAssetIds: z.array(z.uuid()).optional(),
      businessValueCategoryIds: z.array(z.uuid()).optional(),
      sensitivityLifetimeYears: SensitivityLifetimeYearsSchema.nullable().optional(),
      decryptionHorizonYears: DecryptionHorizonYearsSchema.nullable().optional(),
      ...ScenarioEntryFields,
    }).strict().superRefine(dataSensitivityPairIssue).superRefine(scenarioEntryIssue))
    .mutation(async ({ input: { id, ...values }, ctx: { services, origin } }) => {
      const scopedServices = services.withOrigin(origin);
      const updated = await withBadRequestOn(ScenarioProposalRefusedError, () => scopedServices.riskScenarios.updateRiskScenario(id, values));
      if (updated) {
        countRiskScenarioEdit(telemetry);
        if (updated.accessNowAssumed) {
          await setTefByHand(scopedServices, origin.tenantId, id);
        }
        // The lifetime, the horizon and the entry all change what the scenario prices, so its figures
        // are repriced at once.
        if (values.sensitivityLifetimeYears !== undefined || updated.entryChanged) {
          try {
            await enqueueScenarioRecompute(scopedServices, origin, origin.tenantId, id);
          } catch (error) {
            logFromError(error, 'Could not ask for a recompute after a scenario pricing change', { riskScenarioId: id });
          }
        }
      }
    }),
  setRiskTolerance: procedure
    .input(z.object({ riskScenarioId: z.uuid(), tolerance: RiskToleranceSchema.nullable() }))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      if (!await services.withOrigin(origin).riskScenarios.setRiskTolerance(input.riskScenarioId, input.tolerance)) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Risk scenario not found' });
      }
      countRiskScenarioEdit(telemetry);
    }),
  deleteRiskScenarios: procedure
    .input(z.array(z.uuid()))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      const scopedServices = services.withOrigin(origin);
      // A simulation outlives the scenario it prices: queued it would dead-letter on it, running it
      // holds the tenant's one simulation slot pricing something nobody can read any more.
      await scopedServices.jobs.cancelByPayloadId('crq-simulation', 'riskScenarioId', input);
      return await scopedServices.riskScenarios.deleteRiskScenarios(input);
    }),
  getRiskScenario: procedure
    .input(z.object({ id: z.uuid() }))
    .output(RiskScenarioDetailSchema.nullable())
    .query(async ({ input, ctx: { services, origin } }) => {
      const scenario = await services.withOrigin(origin).riskScenarios.getRiskScenario(input.id);
      return scenario === undefined
        ? null
        : { ...scenario, scenarioProposals: [...scenarioProposalsOf(origin.tenantId, scenario.attackOutcomeId)] };
    }),
  // bounded-by: the initial access techniques the door plays, a fixed handful
  getEntryInitialAccessTechniques: procedure
    .output(z.array(z.object({ externalId: z.string(), name: z.string() })))
    .query(async ({ ctx: { services, origin } }) => (await services.withOrigin(origin).mitreAttack.getTechniques())
      .filter((technique) => PLAYED_INITIAL_ACCESS_TECHNIQUES.includes(technique.externalId))
      .map((technique) => ({ externalId: technique.externalId, name: technique.name }))),
  // bounded-by: NAMES_BY_IDS_CAP input ids, at most one scenario per id
  getNamesByIds: procedure
    .input(z.object({ ids: z.array(z.uuid()).max(NAMES_BY_IDS_CAP) }))
    .output(z.array(NameByIdSchema))
    .query(({ input, ctx: { services, origin } }) => (input.ids.length === 0
      ? []
      : services.withOrigin(origin).riskScenarios.getRiskScenarioNamesByIds(input.ids))),
  // eslint-disable-next-line app/no-unbounded-list-query -- grows with the scope's or the tenant's scenarios, not capped yet
  getRiskScenariosOverview: procedure
    .input(z.object({ organizationId: z.uuid().optional() }))
    .output(z.array(RiskScenarioOverviewSchema))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .riskScenarios.getRiskScenariosOverview(input.organizationId)),
  // bounded-by: the control-capability catalogue, each control once
  getControlCapabilitiesForRiskScenario: procedure
    .input(z.object({ riskScenarioId: z.uuid() }))
    .output(z.array(ControlCapabilityForScenarioSchema))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .riskScenarios.getControlCapabilitiesForRiskScenario(input.riskScenarioId)),
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One reads a scenario's whole walk through it, by name; the UI pages through listDerivedSupportingAssets
  getDerivedSupportingAssets: procedure
    .input(z.object({ riskScenarioId: z.uuid() }))
    .output(ScenarioSupportingAssetsSchema.nullable())
    .query(async ({ input, ctx: { services, origin } }) => await services.withOrigin(origin)
      .riskScenarios.getDerivedSupportingAssets(input.riskScenarioId) ?? null),
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One's CTEM fleets read it through their OpenCRQ tool, by name
  getCveExploitation: procedure
    .input(z.object({
      riskScenarioId: z.uuid(),
      cveId: z.string().regex(CVE_ID_PATTERN),
      limit: z.number().int().min(1).max(CVE_EXPLOITATION_MAX_ASSETS).default(50),
    }))
    .output(CveExploitationSchema)
    .query(async ({ input, ctx: { services, origin } }) => {
      const read = await services.withOrigin(origin).riskScenarios.getCveExploitation(input.riskScenarioId, input.cveId, input.limit);
      if ('missing' in read) {
        throw new TRPCError({ code: 'NOT_FOUND', message: read.missing === 'scenario' ? 'Risk scenario not found' : `${input.cveId} is not in this platform's vulnerability catalogue` });
      }
      return { cve: read.cve, ...read.answer };
    }),
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One's CTEM loop polls it for evidence decay and blind spots, by name
  getEvidenceHealth: procedure
    .input(z.object({
      riskScenarioId: z.uuid(),
      maxAgeDays: z.number().int().min(1).max(3650).default(30),
      limit: z.number().int().min(1).max(EVIDENCE_HEALTH_MAX_ASSETS).default(100),
    }))
    .output(EvidenceHealthSchema)
    .query(async ({ input, ctx: { services, origin } }) => {
      const read = await services.withOrigin(origin).riskScenarios.getEvidenceHealth(input.riskScenarioId, input.maxAgeDays, input.limit);
      if (!read) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Risk scenario not found' });
      }
      return read;
    }),
  listDerivedSupportingAssets: procedure
    .input(pagedInput(SCENARIO_SUPPORTING_ASSET_SORT_KEYS).extend({ riskScenarioId: z.uuid() }))
    .output(ScenarioSupportingAssetsPageSchema.nullable())
    .query(async ({ input: { riskScenarioId, ...query }, ctx: { services, origin } }) => {
      const page = await services.withOrigin(origin).riskScenarios.listDerivedSupportingAssets(riskScenarioId, query);
      return page ? { ...page, page: query.page, limit: query.limit } : null;
    }),
  getDependencyGraph: procedure
    .input(z.object({
      riskScenarioId: z.uuid(),
      depth: z.number().int().min(1).max(DEPENDENCY_GRAPH_MAX_DEPTH).default(DEPENDENCY_GRAPH_DEFAULT_DEPTH),
    }))
    .output(RiskScenarioDependencyGraphSchema)
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .riskScenarios.getDependencyGraph(input.riskScenarioId, input.depth)),
  listFindingsForRiskScenario: procedure
    .input(pagedInput(SCENARIO_FINDING_SORT_KEYS).extend({
      riskScenarioId: z.uuid(),
      /** The list states the findings stand in; null reads every state. */
      states: z.array(z.enum(FINDING_LIST_STATES)).max(FINDING_LIST_STATES.length).nullable().default(null),
      severity: z.enum(SCENARIO_FINDING_SEVERITY_FILTERS).default('all'),
      type: z.enum(SCENARIO_FINDING_TYPE_FILTERS).default('all'),
      operatedBy: z.enum(SCENARIO_FINDING_OPERATOR_FILTERS).default('all'),
    }))
    .output(pagedOutput(RiskScenarioFindingSchema).extend({
      summary: ScenarioFindingsSummarySchema,
      // Whether a third party operates one of the assets the scenario reaches, whatever the filters.
      reachesThirdPartyAsset: z.boolean(),
    }))
    .query(async ({ input: { riskScenarioId, ...query }, ctx: { services, origin } }) => {
      const scoped = services.withOrigin(origin);
      const { items, summary, reachesThirdPartyAsset } = await scoped.riskScenarios.listFindingsForRiskScenario(riskScenarioId, query);
      return {
        items: await withScoreAndThreats(scoped, riskScenarioId, items),
        total: summary.total,
        page: query.page,
        limit: query.limit,
        summary,
        reachesThirdPartyAsset,
      };
    }),
  /**
   * Every fix of the scenario ranked by what it removes from the annual loss, largest first: the CVEs of
   * its risk scope, and for a harvest now, decrypt later scenario the failing assets of each measured
   * control, the tenant's own and each third party's. The gains are separate what-ifs, never a sum.
   */
  listFixesForRiskScenario: procedure
    .input(z.object({
      riskScenarioId: z.uuid(),
      page: z.number().int().min(1).default(1),
      limit: z.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
    }))
    .output(ScenarioFixesSchema)
    .query(async ({ input, ctx: { services, origin } }) => {
      const svc = services.withOrigin(origin);
      const scenario = await svc.riskScenarios.getRiskScenario(input.riskScenarioId);
      if (!scenario) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Risk scenario not found' });
      }
      const [mappedToOrganizationId, source, levers] = await Promise.all([
        resolveMappedOrganizationId(svc, scenario.organizationId),
        svc.crqIndicators.getCveGainSource(input.riskScenarioId),
        svc.crqIndicators.getScenarioFixLevers(input.riskScenarioId),
      ]);
      const { items, total } = await pageOfFixes(
        (levers ?? []).map((lever) => ({ ...lever, rank: leverRank(lever.lever) })),
        { offset: (input.page - 1) * input.limit, limit: input.limit },
        async (offset, limit) => {
          const page = await svc.findingScore.listUniqueFindings({
            page: 1,
            offset,
            limit,
            source: null,
            mappedToOrganizationId,
            sortBy: source.run === null ? 'score' : 'gain',
            sortDesc: true,
            cveOnly: true,
            gainRunId: source.run?.id ?? null,
          });
          return {
            rows: page.items.flatMap(({ cveId, cveRef, gainMean, gainP10, gainP90, ...item }) => (cveId === null ? [] : [{
              ...item,
              cveId,
              rank: gainMean ?? null,
              gain: cveGainState({
                row: gainMean == null ? null : { mean: gainMean, p10: gainP10 ?? null, p90: gainP90 ?? null },
                source: source.run,
                pricedNow: cveRef != null && source.pricedNow.has(cveRef),
              }),
            }])),
            total: page.total,
          };
        },
      );
      return {
        items: items.map((fix): z.infer<typeof ScenarioFixSchema> => (fix.kind === 'cve'
          ? {
            kind: 'vulnerability',
            key: fix.cve.key,
            cveId: fix.cve.cveId,
            cveTitle: fix.cve.cveTitle,
            gain: fix.cve.gain,
            affectedAssets: fix.cve.affectedAssetCount,
          }
          : {
            kind: 'misconfiguration',
            key: `control:${fix.lever.controlId}:${fix.lever.thirdParty?.id ?? 'own'}`,
            controlId: fix.lever.controlId,
            controlName: fix.lever.controlName,
            thirdParty: fix.lever.thirdParty,
            gain: fix.lever.lever,
            affectedAssets: fix.lever.affectedAssets,
            olderThanHeadline: fix.lever.olderThanHeadline,
          })),
        total,
        page: input.page,
        limit: input.limit,
        baselineAle: source.baselineAle,
        mixturePending: source.mixturePending,
        withLevers: levers !== null,
      };
    }),
  /** How many fixes of `listFixesForRiskScenario` read a gain amount: those that lower the annual loss. */
  countFixesLoweringLoss: procedure
    .input(z.object({ riskScenarioId: z.uuid() }))
    .output(z.object({ count: z.number().int() }))
    .query(async ({ input, ctx: { services, origin } }) => {
      const svc = services.withOrigin(origin);
      const scenario = await svc.riskScenarios.getRiskScenario(input.riskScenarioId);
      if (!scenario) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Risk scenario not found' });
      }
      const [mappedToOrganizationId, gainRunId, levers] = await Promise.all([
        resolveMappedOrganizationId(svc, scenario.organizationId),
        svc.crqIndicators.getCveGainRunId(input.riskScenarioId),
        svc.crqIndicators.getScenarioFixLevers(input.riskScenarioId),
      ]);
      const cves = gainRunId === null ? 0 : await svc.findingScore.countUniqueCvesWithGain({ mappedToOrganizationId, gainRunId });
      return { count: cves + (levers ?? []).filter((lever) => lever.lever.state === 'amount').length };
    }),
});
