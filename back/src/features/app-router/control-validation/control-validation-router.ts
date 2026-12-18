import {
  ATTACK_EFFECTS,
  CAPABILITY_FUNCTIONS,
  COVERAGE_BUCKETS,
  EVIDENCE_LINE_SORT_KEYS,
  EXPECTATION_TYPE_VALUES,
  FINDING_LIST_STATES,
  PHISHING_STAGE_NAMES,
  RiskScopeNotFoundError,
  STRENGTH_RUNGS,
  TECHNIQUE_EXTERNAL_ID_PATTERN,
  TESTED_ASSET_SORT_KEYS,
  VALIDATION_STATES,
} from '@app/module';
import { z } from 'zod';
import type { TenantProcedure } from '../app-router-router';
import { router } from '../../../trpc';
import { MAX_PAGE_LIMIT, pagedInput, pagedOutput } from '../pagination';
import { withNotFoundOn } from '../structured-error-conflict';

// Closed vocabularies are restated here: the select-schema helper widens union text columns back
// to `string`.
const PROVEN_VERDICTS = ['validated', 'contradicted'] as const;

const ValidationCellSchema = z.object({
  techniqueId: z.uuid(),
  techniqueExternalId: z.string(),
  function: z.enum(CAPABILITY_FUNCTIONS),
  state: z.enum(VALIDATION_STATES),
  validatedVotes: z.number().int(),
  totalVotes: z.number().int(),
  tests: z.number().int(),
  heldTests: z.number().int(),
  latestProofAt: z.date().nullable(),
});

const ControlValidationSummarySchema = z.object({
  validatedTechniques: z.number().int(),
  contradictedTechniques: z.number().int(),
  testedTechniques: z.number().int(),
  latestProofAt: z.date().nullable(),
});

const ValidationEvidenceAssetSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  derivedName: z.string().nullable(),
  verdict: z.enum(PROVEN_VERDICTS),
});

const ValidationEvidenceLineHeaderSchema = z.object({
  techniqueId: z.uuid(),
  techniqueExternalId: z.string(),
  function: z.enum(CAPABILITY_FUNCTIONS),
  scenarioId: z.string().nullable(),
  scenarioName: z.string().nullable(),
  link: z.string().nullable(),
  securityPlatformType: z.string(),
  verdict: z.enum(PROVEN_VERDICTS),
  evaluatedAt: z.date(),
});

const ValidationEvidenceLineSummarySchema = ValidationEvidenceLineHeaderSchema.extend({
  assetCounts: z.object({ validated: z.number().int(), contradicted: z.number().int() }),
});

const ValidationEvidenceLineSchema = ValidationEvidenceLineSummarySchema.extend({
  assets: z.array(ValidationEvidenceAssetSchema),
});

const TestedAssetSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  derivedName: z.string().nullable(),
  tests: z.number().int(),
  heldTests: z.number().int(),
  techniques: z.number().int(),
  lastTestAt: z.date(),
});

const ControlTechniqueTestsSchema = z.object({
  tests: z.number().int(),
  heldTests: z.number().int(),
  assetsTested: z.number().int(),
  findingCount: z.number().int(),
  // bounded-by: the definitions voting for one control on one technique and its sub-techniques
  procedures: z.array(z.object({
    definitionId: z.uuid(),
    procedureId: z.string().nullable(),
    procedureName: z.string().nullable(),
    // bounded-by: the sources of the instance
    sources: z.array(z.string()),
    tests: z.number().int(),
    heldTests: z.number().int(),
    assetsTested: z.number().int(),
    lastTestAt: z.date(),
  })),
  // bounded-by: TECHNIQUE_TEST_FINDINGS_SHOWN, the first findings the service keeps
  findings: z.array(z.object({
    findingId: z.uuid(),
    supportingAssetId: z.uuid(),
    assetName: z.string().nullable(),
    assetDerivedName: z.string().nullable(),
    procedureId: z.string().nullable(),
    procedureName: z.string().nullable(),
    listState: z.enum(FINDING_LIST_STATES),
    tests: z.number().int(),
    heldTests: z.number().int(),
    lastTestAt: z.date(),
  })),
});

const ControlScopeInput = z.object({ capabilityId: z.uuid(), organizationId: z.uuid().nullish() });

const ProvenPostureHistoryLineSchema = z.object({
  function: z.enum(CAPABILITY_FUNCTIONS),
  at: z.date(),
  credited: z.number().int(),
  tested: z.number().int(),
  tests: z.number().int(),
  heldTests: z.number().int(),
});

const TechniqueTestOutcomeSchema = z.object({
  tests: z.number().int(),
  heldTests: z.number().int(),
  rate: z.number(),
  hostsTested: z.number().int(),
  scopeHosts: z.number().int(),
  share: z.number(),
});

/** A reading, `covered` false where the engine does not read the control's family row, with its result alone. */
const techniqueTestReadingSchema = <Shape extends z.ZodRawShape>(identity: Shape) => {
  const key = z.object({
    capabilityId: z.uuid(),
    function: z.enum(CAPABILITY_FUNCTIONS),
    mitreTechniqueId: z.uuid(),
    familyTechniqueId: z.uuid(),
  }).extend(identity);
  return z.discriminatedUnion('covered', [
    key.extend({
      covered: z.literal(true),
      declaration: z.object({
        strengthRung: z.enum(STRENGTH_RUNGS),
        coverageBucket: z.enum(COVERAGE_BUCKETS),
        strength: z.number(),
        coverage: z.number(),
        phishingStage: z.enum(PHISHING_STAGE_NAMES).nullable(),
      }).nullable(),
      declared: z.number(),
      efficacy: z.number(),
      tested: TechniqueTestOutcomeSchema.nullable(),
      parentEfficacy: z.number().nullable(),
    }),
    key.extend({
      covered: z.literal(false),
      tested: TechniqueTestOutcomeSchema.nullable(),
    }),
  ]);
};

const controlIdentity = {
  capabilityExternalId: z.string(),
  capabilityName: z.string(),
  capabilityRungs: z.object({ strengthRung: z.enum(STRENGTH_RUNGS), coverageBucket: z.enum(COVERAGE_BUCKETS) }).nullable(),
};

const TechniqueControlTestReadingSchema = techniqueTestReadingSchema(controlIdentity);

const TechniqueCoverageReadingSchema = techniqueTestReadingSchema({
  ...controlIdentity,
  linked: z.boolean(),
  removedOn: z.enum(['technique', 'parent']).nullable(),
});

const MEASURED_VERDICTS = ['got_through', 'held'] as const;

const AttackControlSchema = z.object({
  capabilityId: z.uuid(),
  externalId: z.string(),
  name: z.string(),
  effect: z.enum(ATTACK_EFFECTS),
});

const AttackFindingReadingSchema = z.object({
  // bounded-by: one row per function and control tested on the technique
  attacks: z.array(z.object({
    evidenceId: z.uuid(),
    expectationType: z.enum(EXPECTATION_TYPE_VALUES),
    securityPlatformType: z.string().nullable(),
    current: z.boolean(),
    result: z.object({ verdict: z.enum(MEASURED_VERDICTS), measuredAt: z.date().nullable() }).nullable(),
    estate: z.object({ held: z.number().int(), total: z.number().int() }).nullable(),
  })),
  resultsDisagree: z.boolean(),
  // bounded-by: the controls one control tested implements
  controls: z.array(AttackControlSchema),
});

const UniqueTechniqueFindingReadingSchema = z.object({
  // bounded-by: EXPECTATION_TYPE_VALUES, one row each
  attacks: z.array(z.object({
    expectationType: z.enum(EXPECTATION_TYPE_VALUES),
    current: z.boolean(),
    estate: z.object({ held: z.number().int(), total: z.number().int() }).nullable(),
    missingAssetCount: z.number().int(),
    // bounded-by: the controls tested that ran the attack on the technique
    securityPlatformTypes: z.array(z.string()),
    lastTestAt: z.date().nullable(),
  })),
  // bounded-by: the controls the tested controls of the missing findings implement
  controls: z.array(AttackControlSchema.extend({
    // bounded-by: the controls tested of the missing findings
    securityPlatformTypes: z.array(z.string()),
  })),
});

export const controlValidationRouter = (procedure: TenantProcedure) => router({
  getUniqueTechniqueFindingReading: procedure
    .input(z.object({
      externalId: z.string().regex(TECHNIQUE_EXTERNAL_ID_PATTERN),
      expectationType: z.enum(EXPECTATION_TYPE_VALUES),
      organizationId: z.uuid().nullish(),
    }))
    .output(UniqueTechniqueFindingReadingSchema.nullable())
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.getUniqueTechniqueFindingReading(input))),

  // bounded-by: the input's findings, one page of a findings table, one row each
  getAttackTestResults: procedure
    .input(z.object({ evidenceIds: z.array(z.uuid()).max(MAX_PAGE_LIMIT) }))
    .output(z.array(z.object({
      evidenceId: z.uuid(),
      prevention: z.enum(MEASURED_VERDICTS).nullable(),
      detection: z.enum(MEASURED_VERDICTS).nullable(),
    })))
    .query(({ input, ctx: { services, origin } }) =>
      services.withOrigin(origin).controlValidation.getAttackTestResults(input.evidenceIds)),

  getAttackFindingReading: procedure
    .input(z.object({ evidenceId: z.uuid(), organizationId: z.uuid().nullish() }))
    .output(AttackFindingReadingSchema.nullable())
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.getAttackFindingReading(input.evidenceId, input.organizationId))),

  // bounded-by: one row per control covering or tested on the technique and CAPABILITY_FUNCTIONS value
  getTechniqueTestReadings: procedure
    .input(z.object({ techniqueId: z.uuid(), organizationId: z.uuid().nullish() }))
    .output(z.array(TechniqueControlTestReadingSchema))
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.getTechniqueTestReadings(input.techniqueId, input.organizationId))),

  // bounded-by: one row per catalogue technique the threat plays and CAPABILITY_FUNCTIONS value
  getTechniquesCoverage: procedure
    .input(z.object({ threatId: z.uuid(), organizationId: z.uuid().nullish() }))
    .output(z.array(z.object({
      mitreTechniqueId: z.uuid(),
      function: z.enum(CAPABILITY_FUNCTIONS),
      best: TechniqueCoverageReadingSchema.options[0].nullable(),
      others: z.array(TechniqueCoverageReadingSchema),
    })))
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.getTechniquesCoverage(input.threatId, input.organizationId))),

  // bounded-by: one row per technique the control covers or is tested on, on the function
  getControlTechniqueTestReadings: procedure
    .input(z.object({ capabilityId: z.uuid(), function: z.enum(CAPABILITY_FUNCTIONS), organizationId: z.uuid().nullish() }))
    .output(z.array(techniqueTestReadingSchema({ techniqueExternalId: z.string(), techniqueName: z.string() })))
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.getControlTechniqueTestReadings(input.capabilityId, input.function, input.organizationId))),

  listControlTestedAssets: procedure
    .input(pagedInput(TESTED_ASSET_SORT_KEYS).extend(ControlScopeInput.shape).extend({ function: z.enum(CAPABILITY_FUNCTIONS) }))
    .output(pagedOutput(TestedAssetSchema))
    .query(({ input: { capabilityId, organizationId, function: capabilityFunction, ...query }, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, async () => ({
      ...await services.withOrigin(origin).controlValidation.listControlTestedAssets(capabilityId, capabilityFunction, organizationId, query),
      page: query.page,
      limit: query.limit,
    }))),

  getControlTechniqueTests: procedure
    .input(ControlScopeInput.extend({ function: z.enum(CAPABILITY_FUNCTIONS), techniqueId: z.uuid() }))
    .output(ControlTechniqueTestsSchema)
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.getControlTechniqueTests(input.capabilityId, input.function, input.techniqueId, input.organizationId))),

  getControlValidation: procedure
    .input(z.object({ capabilityId: z.uuid(), organizationId: z.uuid().nullish() }))
    .output(z.object({ summary: ControlValidationSummarySchema, cells: z.array(ValidationCellSchema) }))
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.getControlValidation(input.capabilityId, input.organizationId))),

  // bounded-by: the newest 500 lines of the control, the first 5 assets of each
  // eslint-disable-next-line app/no-unused-router-endpoint -- XTM One reads the evidence through it, by name, as a bare array; the UI pages through listControlValidationEvidence
  getControlValidationEvidence: procedure
    .input(ControlScopeInput)
    .output(z.array(ValidationEvidenceLineSchema))
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.getControlValidationEvidence(input.capabilityId, input.organizationId))),

  listControlValidationEvidence: procedure
    .input(pagedInput(EVIDENCE_LINE_SORT_KEYS).extend(ControlScopeInput.shape).extend({
      technique: z.string().regex(TECHNIQUE_EXTERNAL_ID_PATTERN).optional(),
      function: z.enum(CAPABILITY_FUNCTIONS).optional(),
      result: z.enum(PROVEN_VERDICTS).optional(),
    }))
    .output(pagedOutput(ValidationEvidenceLineSummarySchema).extend({ unfilteredTotal: z.number().int() }))
    .query(({ input: { capabilityId, organizationId, ...query }, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, async () => ({
      ...await services.withOrigin(origin).controlValidation.listControlValidationEvidence(capabilityId, organizationId, query),
      page: query.page,
      limit: query.limit,
    }))),

  // bounded-by: one row per technique the control scores or holds a stored result on, their sub-techniques, and per parent of one
  listControlValidationEvidenceTechniques: procedure
    .input(ControlScopeInput)
    .output(z.array(z.object({ externalId: z.string(), name: z.string() })))
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.listControlValidationEvidenceTechniques(input.capabilityId, input.organizationId))),

  // eslint-disable-next-line app/no-unbounded-list-query -- grows with the recording runs that change the control's proven posture, a year kept
  getProvenPostureHistory: procedure
    .input(z.object({ capabilityId: z.uuid(), organizationId: z.uuid().nullish() }))
    .output(z.array(ProvenPostureHistoryLineSchema))
    .query(({ input, ctx: { services, origin } }) => withNotFoundOn(RiskScopeNotFoundError, () =>
      services.withOrigin(origin).controlValidation.getProvenPostureHistory(input.capabilityId, input.organizationId))),
});
