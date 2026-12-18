import {
  ASSET_CATEGORY_VALUES,
  CapabilityNotFoundError,
  CATALOGUE_EDGE_FUNCTIONS,
  EXPECTATION_FUNCTION_VALUES,
  EXPECTATION_TYPE_VALUES,
  FINDING_DEFINITION_KIND_VALUES,
  FINDING_SOURCE_TYPE_PATTERN,
  FindingDefinitionNotFoundError,
  MAPPING_CHANGE_CAUSE_VALUES,
  MAPPING_CHANGE_VALUES,
  MAPPING_ORIGIN_VALUES,
  MAPPING_RULE_MODES,
  MAPPING_RULE_SOURCE_MAX_LENGTH,
  MAPPING_RULE_TEXT_MATCHES,
  MAPPING_RULE_TEXT_MAX_LENGTH,
  MappingRulesBusyError,
  MappingRuleTooSlowError,
  MEASUREMENT_RULE_NAME_MAX_LENGTH,
  MEASUREMENT_RULE_PREVIEW_LIMIT,
  MEASUREMENT_RULE_TECHNIQUE_LIMIT,
  MEASUREMENT_RULE_TYPES,
  MeasurementRuleNotFoundError,
  MeasurementRuleRefusedError,
  MISCONFIGURATION_CHECK_VALUES,
  MISCONFIGURATION_DEFECT_KIND_VALUES,
  MISCONFIGURATION_DETAIL_MAX_LENGTH,
  MISCONFIGURATION_KIND_VALUES,
} from '@app/module';
import { z } from 'zod';
import type { TenantProcedure, TenantSecurityProcedure } from '../../app-router-router';
import { router } from '../../../../trpc';
import { CHECK_REF_FIELDS, checkRefOf } from '../../check-ref-input';
import { withBadRequestOn, withConflictOn, withNotFoundOn } from '../../structured-error-conflict';

/** Exact ignores case and runs of spaces, a regular expression ignores case. */
const TEXT_CONDITION_SCHEMA = z.object({
  match: z.enum(MAPPING_RULE_TEXT_MATCHES),
  value: z.string().trim().max(MAPPING_RULE_TEXT_MAX_LENGTH),
});

/** Every condition set is a condition the rule holds; a blank value holds none. */
const CONDITION_SCHEMA = z.object({
  /** The source type every observation of the definition is read against, closed or not. */
  source: z.string().regex(FINDING_SOURCE_TYPE_PATTERN).nullable(),
  subSource: z.string().trim().max(MAPPING_RULE_SOURCE_MAX_LENGTH).nullable(),
  kind: z.enum(FINDING_DEFINITION_KIND_VALUES).nullable(),
  /** Read on the definition's identifier. */
  code: TEXT_CONDITION_SCHEMA.nullable(),
  name: TEXT_CONDITION_SCHEMA.nullable(),
  testsFamily: z.string().trim().min(1).max(64).nullable(),
  testsFunction: z.enum(EXPECTATION_FUNCTION_VALUES).nullable(),
});

const TECHNIQUE_SCHEMA = z.object({
  techniqueExternalId: z.string().trim().min(1).max(32),
  function: z.enum(CATALOGUE_EDGE_FUNCTIONS),
});

const CONTROL_INPUT = z.object({
  capabilityId: z.uuid(),
  measures: z.boolean(),
  reach: z.number().min(0).max(1).nullable(),
  /** Among the catalogue edges of the control or layer; left out, a control the rule already names keeps its own. */
  techniques: z.array(TECHNIQUE_SCHEMA).max(MEASUREMENT_RULE_TECHNIQUE_LIMIT).optional(),
});

const NAMED_TECHNIQUE_SCHEMA = TECHNIQUE_SCHEMA.extend({ mitreTechniqueId: z.uuid(), name: z.string() });

const RULE_INPUT = z.object({
  name: z.string().trim().min(1).max(MEASUREMENT_RULE_NAME_MAX_LENGTH),
  enabled: z.boolean(),
  condition: CONDITION_SCHEMA,
  /** Replace drops what a source says of the definitions the rule targets, while the rule is enabled. */
  mode: z.enum(MAPPING_RULE_MODES),
  controls: z.array(CONTROL_INPUT).min(1).max(MEASUREMENT_RULE_PREVIEW_LIMIT),
});

const PREVIEW_LIMIT = z.number().int().min(1).max(MEASUREMENT_RULE_PREVIEW_LIMIT).default(MEASUREMENT_RULE_PREVIEW_LIMIT);

const TEXT_CONDITION_ROW_SCHEMA = z.object({ match: z.enum(MAPPING_RULE_TEXT_MATCHES), value: z.string() });

const RULE_ROW_SCHEMA = z.object({
  /** The rule's id, what enabling, editing and deleting name; each control keeps a row id of its own. */
  id: z.uuid(),
  name: z.string(),
  enabled: z.boolean(),
  condition: z.object({
    source: z.string().nullable(),
    subSource: z.string().nullable(),
    kind: z.enum(FINDING_DEFINITION_KIND_VALUES).nullable(),
    code: TEXT_CONDITION_ROW_SCHEMA.nullable(),
    name: TEXT_CONDITION_ROW_SCHEMA.nullable(),
    testsFamily: z.string().nullable(),
    testsFunction: z.enum(EXPECTATION_FUNCTION_VALUES).nullable(),
  }),
  mode: z.enum(MAPPING_RULE_MODES),
  /** The applicable findings filed under a definition it targets. */
  matchCount: z.number().int().nullable(),
  controls: z.array(z.object({
    ruleId: z.uuid(),
    capabilityId: z.uuid(),
    capabilityExternalId: z.string(),
    enabled: z.boolean(),
    type: z.enum(MEASUREMENT_RULE_TYPES),
    misconfigurationCheck: z.enum(MISCONFIGURATION_CHECK_VALUES).nullable(),
    misconfigurationKind: z.enum(MISCONFIGURATION_DEFECT_KIND_VALUES).nullable(),
    measures: z.boolean(),
    reach: z.number().nullable(),
    /** The techniques the rule says its defect opens through this control. */
    techniques: z.array(TECHNIQUE_SCHEMA),
  })),
});

const TARGET_SCHEMA = z.object({
  id: z.uuid(),
  externalId: z.string(),
  name: z.string(),
  /** Set on a layer: the control it is a layer of. */
  parentId: z.uuid().nullable(),
  parentName: z.string().nullable(),
});

const OPTIONS_SCHEMA = z.object({
  targets: z.array(TARGET_SCHEMA),
  families: z.array(z.object({ platformTypeKey: z.string(), name: z.string() })),
});

const CAPABILITY_REF_SCHEMA = z.object({ id: z.uuid(), externalId: z.string(), name: z.string() });

const RULE_PREVIEW_SCHEMA = z.object({
  /** The unique findings targeted that hold an applicable finding, and the assets those findings sit on. */
  definitions: z.number().int(),
  assets: z.number().int(),
  uniqueFindings: z.array(z.object({
    id: z.uuid(),
    kind: z.enum(FINDING_DEFINITION_KIND_VALUES),
    identifier: z.string(),
    code: z.string().nullable(),
    name: z.string(),
    testsTechniques: z.array(z.string()).nullable(),
    testsFunction: z.enum(EXPECTATION_FUNCTION_VALUES).nullable(),
    /** The check, kind and detail of a misconfiguration, or the folded name of a compliance check, which address its page. */
    check: z.enum(MISCONFIGURATION_CHECK_VALUES).nullable(),
    misconfigurationKind: z.enum(MISCONFIGURATION_KIND_VALUES).nullable(),
    detail: z.string().nullable(),
    checkName: z.string().nullable(),
    sources: z.array(z.string()),
    subSources: z.array(z.string()),
    assets: z.number().int(),
  })),
  /** Asked for a `replace` rule only: what its sources assert on the unique findings targeted, which the rule drops. */
  replaced: z.object({
    definitions: z.number().int(),
    sources: z.array(z.string()),
    example: z.object({ definitionName: z.string(), source: z.string(), capabilityExternalId: z.string(), capabilityName: z.string() }).nullable(),
  }).nullable(),
});

const RULE_SOURCES_SCHEMA = z.object({
  reported: z.array(z.object({ source: z.string(), subSource: z.string().nullable() })),
  /** Outside sources registered, which may not have sent any observation yet. */
  registered: z.array(z.string()),
});

const FINDING_MAPPING_ADDRESS = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('misconfiguration'),
    check: z.enum(MISCONFIGURATION_CHECK_VALUES),
    kind: z.enum(MISCONFIGURATION_KIND_VALUES),
    detail: z.string().min(1).max(MISCONFIGURATION_DETAIL_MAX_LENGTH).nullable(),
  }),
  z.object({ type: z.literal('check'), checkName: z.string().min(1).max(MISCONFIGURATION_DETAIL_MAX_LENGTH) }),
  z.object({ type: z.literal('technique'), externalId: z.string().trim().min(1).max(32), expectationType: z.enum(EXPECTATION_TYPE_VALUES) }),
]);

const MAPPING_VALUE_INPUT = z.object({ definitionId: z.uuid(), capabilityId: z.uuid(), techniqueExternalId: z.string().trim().min(1).max(32).nullable() });

/** A connector's integration source, `xtm_one`, `manual`, `unknown`, or the type an outside source was registered under. */
const MAPPING_SOURCE_SCHEMA = z.string().nullable();

const ORIGIN_SCHEMA = z.object({
  kind: z.enum(MAPPING_ORIGIN_VALUES),
  ruleId: z.uuid().nullable(),
  ruleName: z.string().nullable(),
  ruleMode: z.enum(MAPPING_RULE_MODES).nullable(),
  source: MAPPING_SOURCE_SCHEMA,
});

const MISCONFIGURATION_TARGET_SCHEMA = z.object({
  capability: CAPABILITY_REF_SCHEMA,
  /** Set on a layer: the control it belongs to. */
  control: CAPABILITY_REF_SCHEMA.nullable(),
  /** The definition measures the target, which the misconfiguration then fails on the asset. */
  measured: z.boolean(),
  /** The asset families the target protects: a finding on any other counts for nothing. */
  families: z.array(z.enum(ASSET_CATEGORY_VALUES)),
  origins: z.array(ORIGIN_SCHEMA),
});

const MAPPED_VALUE_SCHEMA = z.object({
  definitionId: z.uuid(),
  capabilityId: z.uuid(),
  origins: z.array(ORIGIN_SCHEMA),
  lastAssertedAt: z.date(),
  removed: z.boolean(),
  /** A source's value a `replace` rule keeps out of the mapping. */
  replaced: z.boolean(),
});

const FINDING_MAPPING_SCHEMA = z.object({
  definitions: z.array(z.object({
    id: z.uuid(),
    kind: z.enum(FINDING_DEFINITION_KIND_VALUES),
    identifier: z.string(),
    code: z.string().nullable(),
    name: z.string(),
    testsTechniques: z.array(z.string()).nullable(),
    testsFunction: z.enum(EXPECTATION_FUNCTION_VALUES).nullable(),
    testsFamily: z.string().nullable(),
    assets: z.number().int(),
  })),
  replacedBy: z.array(z.object({ ruleId: z.uuid().nullable(), ruleName: z.string() })),
  controls: z.array(MAPPED_VALUE_SCHEMA.extend({
    externalId: z.string(),
    name: z.string(),
    layerOf: z.string().nullable(),
    effect: z.enum(['fails', 'measures', 'votes']),
    reach: z.number().nullable(),
  })),
  techniques: z.array(MAPPED_VALUE_SCHEMA.extend({
    throughExternalId: z.string(),
    techniqueExternalId: z.string(),
    name: z.string().nullable(),
    tactics: z.array(z.string()),
    function: z.enum(CATALOGUE_EDGE_FUNCTIONS).nullable(),
    removedWithControl: z.boolean(),
  })),
  changes: z.array(z.object({
    id: z.uuid(),
    definitionId: z.uuid(),
    createdAt: z.date(),
    change: z.enum(MAPPING_CHANGE_VALUES),
    capabilityExternalId: z.string(),
    techniqueExternalId: z.string().nullable(),
    cause: z.enum(MAPPING_CHANGE_CAUSE_VALUES),
    origin: z.enum(MAPPING_ORIGIN_VALUES).nullable(),
    ruleId: z.uuid().nullable(),
    ruleName: z.string().nullable(),
    source: MAPPING_SOURCE_SCHEMA,
    userName: z.string().nullable(),
  })),
});

const withRuleErrors = <T>(fn: () => Promise<T>): Promise<T> => withNotFoundOn(MeasurementRuleNotFoundError, () =>
  withNotFoundOn(CapabilityNotFoundError, () => withBadRequestOn(MeasurementRuleRefusedError, () =>
    withConflictOn(MappingRulesBusyError, () => withBadRequestOn(MappingRuleTooSlowError, fn)))));

/** Every member reads the rules, and changing them takes the right to edit the engine settings. */
export const measurementRulesRouter = (procedure: TenantProcedure, securityProcedure: TenantSecurityProcedure) => router({
  // eslint-disable-next-line app/no-unbounded-list-query -- the few rules an administrator writes by hand
  listMeasurementRules: procedure
    .output(z.array(RULE_ROW_SCHEMA))
    .query(({ ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.listMeasurementRulesWithMatches()),

  getMeasurementRuleOptions: procedure
    .output(OPTIONS_SCHEMA)
    .query(({ ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.getMeasurementRuleOptions()),

  previewMappingRule: procedure
    .input(z.object({ condition: CONDITION_SCHEMA, limit: PREVIEW_LIMIT, mode: z.enum(MAPPING_RULE_MODES).default('add') }))
    .output(RULE_PREVIEW_SCHEMA)
    .query(({ input, ctx: { services, origin } }) =>
      withBadRequestOn(MeasurementRuleRefusedError, () =>
        withBadRequestOn(MappingRuleTooSlowError, () =>
          services.withOrigin(origin).controlPoints.previewMappingRule(input.condition, input.limit, input.mode)))),

  // bounded-by: MAPPING_RULE_SOURCE_OPTION_LIMIT pairs of a source type and sub-source, and as many registered types
  getMappingRuleSources: procedure
    .output(RULE_SOURCES_SCHEMA)
    .query(({ ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.getMappingRuleSources()),

  // bounded-by: the definitions of one unique finding, one per defence family, and the newest MAPPING_CHANGE_LIMIT changes
  getFindingMapping: procedure
    .input(FINDING_MAPPING_ADDRESS)
    .output(FINDING_MAPPING_SCHEMA)
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.getFindingMapping(input)),

  removeMappingValue: securityProcedure
    .input(MAPPING_VALUE_INPUT)
    .output(z.void())
    .mutation(({ input, ctx: { services, origin } }) =>
      withNotFoundOn(FindingDefinitionNotFoundError, () => services.withOrigin(origin).controlPoints.removeMappingValue(input))),

  restoreMappingValue: securityProcedure
    .input(MAPPING_VALUE_INPUT)
    .output(z.void())
    .mutation(({ input, ctx: { services, origin } }) =>
      withNotFoundOn(FindingDefinitionNotFoundError, () => services.withOrigin(origin).controlPoints.restoreMappingValue(input))),

  // bounded-by: the controls and layers one definition's mapping names
  getMisconfigurationTargets: procedure
    .input(z.object(CHECK_REF_FIELDS))
    .output(z.array(MISCONFIGURATION_TARGET_SCHEMA))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.getMisconfigurationTargets(checkRefOf(input))),

  // bounded-by: the catalogue edges of one control or layer
  getCapabilityTechniques: procedure
    .input(z.object({ capabilityId: z.uuid() }))
    .output(z.array(NAMED_TECHNIQUE_SCHEMA))
    .query(({ input, ctx: { services, origin } }) =>
      withNotFoundOn(CapabilityNotFoundError, () => services.withOrigin(origin).controlPoints.getCapabilityTechniques(input.capabilityId))),

  // bounded-by: the catalogue edges of the controls and layers the enabled rules of one kind target
  getMisconfigurationTechniques: procedure
    .input(z.object(CHECK_REF_FIELDS))
    .output(z.array(NAMED_TECHNIQUE_SCHEMA))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.getMisconfigurationTechniques(checkRefOf(input))),

  // bounded-by: the asset's applicable findings times the techniques the rules mapping their definitions name
  getAssetMisconfigurationTechniques: procedure
    .input(z.object({ supportingAssetId: z.uuid() }))
    .output(z.array(NAMED_TECHNIQUE_SCHEMA.extend({
      evidenceId: z.uuid(),
      check: z.enum(MISCONFIGURATION_CHECK_VALUES).nullable(),
      kind: z.enum(MISCONFIGURATION_KIND_VALUES).nullable(),
      checkName: z.string().nullable(),
      findingName: z.string(),
      /** A failed check is a compliance check, a defect a misconfiguration. */
      findingKind: z.enum(['misconfiguration', 'attack_simulation', 'compliance_check']),
      /** The reporting connectors' own slugs. */
      sources: z.array(z.string()),
    })))
    .query(({ input, ctx: { services, origin } }) =>
      services.withOrigin(origin).controlPoints.getAssetMisconfigurationTechniques(input.supportingAssetId)),

  createMappingRule: securityProcedure
    .input(RULE_INPUT)
    .output(z.object({ id: z.uuid() }))
    .mutation(({ input, ctx: { services, origin } }) => withRuleErrors(() => services.withOrigin(origin).controlPoints.createMappingRule(input))),

  updateMappingRule: securityProcedure
    .input(RULE_INPUT.extend({ id: z.uuid() }))
    .output(z.void())
    .mutation(({ input: { id, ...rule }, ctx: { services, origin } }) =>
      withRuleErrors(() => services.withOrigin(origin).controlPoints.updateMappingRule(id, rule))),

  setMeasurementRuleEnabled: securityProcedure
    .input(z.object({ id: z.uuid(), enabled: z.boolean() }))
    .output(z.void())
    .mutation(({ input, ctx: { services, origin } }) =>
      withRuleErrors(() => services.withOrigin(origin).controlPoints.setMeasurementRuleEnabled(input.id, input.enabled))),

  deleteMeasurementRules: securityProcedure
    .input(z.array(z.uuid()).max(MEASUREMENT_RULE_PREVIEW_LIMIT))
    .output(z.void())
    .mutation(({ input, ctx: { services, origin } }) => withRuleErrors(() => services.withOrigin(origin).controlPoints.deleteMeasurementRules(input))),
});
