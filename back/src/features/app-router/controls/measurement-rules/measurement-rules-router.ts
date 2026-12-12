import {
  CapabilityNotFoundError,
  CATALOGUE_EDGE_FUNCTIONS,
  MEASUREMENT_RULE_NAME_MAX_LENGTH,
  MEASUREMENT_RULE_PREVIEW_LIMIT,
  MEASUREMENT_RULE_TECHNIQUE_LIMIT,
  MEASUREMENT_RULE_TYPES,
  MeasurementRuleNotFoundError,
  MeasurementRuleRefusedError,
  MISCONFIGURATION_CHECK_VALUES,
  MISCONFIGURATION_DEFECT_KIND_VALUES,
  MISCONFIGURATION_KIND_VALUES,
} from '@app/module';
import { z } from 'zod';
import type { TenantProcedure, TenantSecurityProcedure } from '../../app-router-router';
import { router } from '../../../../trpc';
import { withBadRequestOn, withNotFoundOn } from '../../structured-error-conflict';

const MISCONFIGURATION_INPUT = z.object({
  check: z.enum(MISCONFIGURATION_CHECK_VALUES),
  kind: z.enum(MISCONFIGURATION_KIND_VALUES),
});

/** A line the connector does not recognise names no defect, so no rule counts it. */
const RULE_MISCONFIGURATION_INPUT = z.object({
  check: z.enum(MISCONFIGURATION_CHECK_VALUES),
  kind: z.enum(MISCONFIGURATION_DEFECT_KIND_VALUES),
});

const TECHNIQUE_SCHEMA = z.object({
  techniqueExternalId: z.string().trim().min(1).max(32),
  function: z.enum(CATALOGUE_EDGE_FUNCTIONS),
});

const RULE_TECHNIQUES_INPUT = z.object({
  /** Among the catalogue edges of the rule's control or layer; left out, an edited rule keeps its own. */
  techniques: z.array(TECHNIQUE_SCHEMA).max(MEASUREMENT_RULE_TECHNIQUE_LIMIT).optional(),
});

const NAMED_TECHNIQUE_SCHEMA = TECHNIQUE_SCHEMA.extend({ mitreTechniqueId: z.uuid(), name: z.string() });

const RULE_INPUT = z.object({
  name: z.string().trim().min(1).max(MEASUREMENT_RULE_NAME_MAX_LENGTH),
  capabilityId: z.uuid(),
  enabled: z.boolean(),
});

const PREVIEW_LIMIT = z.number().int().min(1).max(MEASUREMENT_RULE_PREVIEW_LIMIT).default(MEASUREMENT_RULE_PREVIEW_LIMIT);

const RULE_ROW_SCHEMA = z.object({
  id: z.uuid(),
  name: z.string(),
  type: z.enum(MEASUREMENT_RULE_TYPES),
  capabilityId: z.uuid(),
  capabilityExternalId: z.string(),
  enabled: z.boolean(),
  /** A built-in rule: only whether it is enabled may change, and it is never removed. */
  isDefault: z.boolean(),
  misconfigurationCheck: z.enum(MISCONFIGURATION_CHECK_VALUES).nullable(),
  misconfigurationKind: z.enum(MISCONFIGURATION_DEFECT_KIND_VALUES).nullable(),
  /** The applicable findings of its kind. */
  matchCount: z.number().int(),
  /** The techniques the rule says its defect opens. */
  techniques: z.array(TECHNIQUE_SCHEMA),
});

const TARGET_SCHEMA = z.object({
  id: z.uuid(),
  externalId: z.string(),
  name: z.string(),
  /** Set on a layer: the control it is a layer of. */
  parentId: z.uuid().nullable(),
  parentName: z.string().nullable(),
});

const OPTIONS_SCHEMA = z.object({ targets: z.array(TARGET_SCHEMA) });

const CAPABILITY_REF_SCHEMA = z.object({ id: z.uuid(), externalId: z.string(), name: z.string() });

const MISCONFIGURATION_TARGET_SCHEMA = z.object({
  ruleId: z.uuid(),
  ruleName: z.string(),
  capability: CAPABILITY_REF_SCHEMA,
  /** Set on a layer: the control it belongs to. */
  control: CAPABILITY_REF_SCHEMA.nullable(),
  /** The kind's own check measures the target, which the misconfiguration then fails on the asset. */
  measured: z.boolean(),
});

const MISCONFIGURATION_PREVIEW_SCHEMA = z.object({
  total: z.number().int(),
  findings: z.array(z.object({
    id: z.uuid(),
    supportingAssetId: z.uuid(),
    assetName: z.string().nullable(),
    assetDerivedName: z.string().nullable(),
    port: z.number().int().nullable(),
  })),
});

const withRuleErrors = <T>(fn: () => Promise<T>): Promise<T> => withNotFoundOn(MeasurementRuleNotFoundError, () =>
  withNotFoundOn(CapabilityNotFoundError, () => withBadRequestOn(MeasurementRuleRefusedError, fn)));

/** Every member reads the rules, and changing them takes the right to edit the engine settings. */
export const measurementRulesRouter = (procedure: TenantProcedure, securityProcedure: TenantSecurityProcedure) => router({
  // eslint-disable-next-line app/no-unbounded-list-query -- four built-in rules and the few an administrator writes by hand
  listMeasurementRules: procedure
    .output(z.array(RULE_ROW_SCHEMA))
    .query(({ ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.listMeasurementRulesWithMatches()),

  getMeasurementRuleOptions: procedure
    .output(OPTIONS_SCHEMA)
    .query(({ ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.getMeasurementRuleOptions()),

  previewMisconfigurationRule: procedure
    .input(MISCONFIGURATION_INPUT.extend({ limit: PREVIEW_LIMIT }))
    .output(MISCONFIGURATION_PREVIEW_SCHEMA)
    .query(({ input: { limit, ...kind }, ctx: { services, origin } }) =>
      services.withOrigin(origin).controlPoints.previewMisconfigurationRule(kind, limit)),

  // bounded-by: one enabled rule per control or layer for a kind, so at most the catalogue's controls
  getMisconfigurationTargets: procedure
    .input(MISCONFIGURATION_INPUT)
    .output(z.array(MISCONFIGURATION_TARGET_SCHEMA))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.getMisconfigurationTargets(input)),

  // bounded-by: the catalogue edges of one control or layer
  getCapabilityTechniques: procedure
    .input(z.object({ capabilityId: z.uuid() }))
    .output(z.array(NAMED_TECHNIQUE_SCHEMA))
    .query(({ input, ctx: { services, origin } }) =>
      withNotFoundOn(CapabilityNotFoundError, () => services.withOrigin(origin).controlPoints.getCapabilityTechniques(input.capabilityId))),

  // bounded-by: the catalogue edges of the controls and layers the enabled rules of one kind target
  getMisconfigurationTechniques: procedure
    .input(MISCONFIGURATION_INPUT)
    .output(z.array(NAMED_TECHNIQUE_SCHEMA))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.getMisconfigurationTechniques(input)),

  // bounded-by: the asset's applicable misconfigurations times the techniques their rules name
  getAssetMisconfigurationTechniques: procedure
    .input(z.object({ supportingAssetId: z.uuid() }))
    .output(z.array(NAMED_TECHNIQUE_SCHEMA.extend({
      evidenceId: z.uuid(),
      check: z.enum(MISCONFIGURATION_CHECK_VALUES),
      kind: z.enum(MISCONFIGURATION_KIND_VALUES),
      port: z.number().int().nullable(),
      /** The reporting connectors' own slugs. */
      sources: z.array(z.string()),
    })))
    .query(({ input, ctx: { services, origin } }) =>
      services.withOrigin(origin).controlPoints.getAssetMisconfigurationTechniques(input.supportingAssetId)),

  createMisconfigurationRule: securityProcedure
    .input(RULE_INPUT.and(RULE_MISCONFIGURATION_INPUT).and(RULE_TECHNIQUES_INPUT))
    .output(z.object({ id: z.uuid() }))
    .mutation(({ input, ctx: { services, origin } }) => withRuleErrors(() => services.withOrigin(origin).controlPoints.createMisconfigurationRule(input))),

  updateMisconfigurationRule: securityProcedure
    .input(RULE_INPUT.and(RULE_MISCONFIGURATION_INPUT).and(RULE_TECHNIQUES_INPUT).and(z.object({ id: z.uuid() })))
    .output(z.void())
    .mutation(({ input: { id, ...rule }, ctx: { services, origin } }) =>
      withRuleErrors(() => services.withOrigin(origin).controlPoints.updateMisconfigurationRule(id, rule))),

  setMeasurementRuleEnabled: securityProcedure
    .input(z.object({ id: z.uuid(), enabled: z.boolean() }))
    .output(z.void())
    .mutation(({ input, ctx: { services, origin } }) =>
      withRuleErrors(() => services.withOrigin(origin).controlPoints.setMeasurementRuleEnabled(input.id, input.enabled))),

  deleteMeasurementRules: securityProcedure
    .input(z.array(z.uuid()).max(MEASUREMENT_RULE_PREVIEW_LIMIT))
    .output(z.void())
    .mutation(({ input, ctx: { services, origin } }) => services.withOrigin(origin).controlPoints.deleteMeasurementRules(input)),
});
