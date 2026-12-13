import { uuidv7 } from 'uuidv7';
import type { InferRepository } from '../../registry';
import type { MappingValueRef, MeasurementRuleRow } from './repository';
import type { ExpectationType, MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';
import type { ControlCountedKinds, MisconfigurationTarget } from './misconfiguration-rules';
import type { MappingChangeCause, MeasurementRuleTechnique } from './constants';
import type { MappingRuleCondition } from './mapping-rules';
import type { FindingMapping } from './definition-mapping';
import { isUniqueViolationOf } from '../../db/pg-errors';
import { defineService } from '../../registry';
import { originUserId, requireTenantId } from '../../security';
import { measuredCheckOf } from '../controls/capability/measured-coverage';
import { isMisconfigurationDefectKind } from '../supporting-assets/constants';
import { countedKindsOfControl } from './misconfiguration-rules';
import { legacyPairOf } from './mapping-rules';
import { MAPPING_CHANGE_LIMIT } from './constants';
import { findingMappingOf } from './definition-mapping';
import { CapabilityNotFoundError, FindingDefinitionNotFoundError, MeasurementRuleNotFoundError, MeasurementRuleRefusedError } from './errors';
import { controlPointsRepository } from './repository';

type Repo = InferRepository<typeof controlPointsRepository>;

/** A mapping rule: the definitions its condition targets touch the control or layer. */
export interface MappingRuleInput {
  name: string,
  capabilityId: string,
  enabled: boolean,
  condition: MappingRuleCondition,
  /** The targeted expectations' passes speak for `reach` of their asset; null unless `measures`. */
  measures: boolean,
  reach: number | null,
  /** Among the catalogue edges of `capabilityId`, none allowed. Left out, a new rule names none and an edited one keeps its own. */
  techniques?: ReadonlyArray<MeasurementRuleTechnique>,
}

/** Where a unique finding's definitions are read from: its address on the findings pages. */
export type FindingMappingAddress =
  | { type: 'misconfiguration', check: MisconfigurationCheck, kind: MisconfigurationKind, detail: string | null }
  | { type: 'technique', externalId: string, expectationType: ExpectationType };

const MEASUREMENT_RULE_NAME_UNIQUE = 'measurement_rules_tenant_name_uq';
const MISCONFIGURATION_RULE_UNIQUE = 'measurement_rules_misconfiguration_idx';

/** Any control or layer: a misconfiguration lowers what is declared, so no injector has to read it. */
const checkMappingRuleInput = async (repo: Repo, input: MappingRuleInput): Promise<void> => {
  if (input.name.trim() === '') {
    throw new MeasurementRuleRefusedError('A rule needs a name');
  }
  if (input.condition.namespace.trim() === '') {
    throw new MeasurementRuleRefusedError('A rule needs a namespace');
  }
  if (input.condition.kind !== 'expectation' && (input.condition.testsFamily !== null || input.condition.testsFunction !== null || input.measures)) {
    throw new MeasurementRuleRefusedError('Only an expectation tests a defence or measures');
  }
  if (input.measures && (input.reach === null || input.reach < 0 || input.reach > 1)) {
    throw new MeasurementRuleRefusedError('A rule that measures needs a reach between 0 and 1');
  }
  if ((await repo.findCapabilityExternalId(input.capabilityId)) === null) {
    throw new CapabilityNotFoundError(input.capabilityId);
  }
};

/** The rule's columns: its condition, and the check and kind the engine still reads it by when it has them. */
const ruleColumnsOf = (input: MappingRuleInput) => {
  const codePattern = input.condition.codePattern?.trim() ?? '';
  const condition = { ...input.condition, namespace: input.condition.namespace.trim(), codePattern: codePattern === '' ? null : codePattern };
  const pair = legacyPairOf(condition);
  return {
    name: input.name.trim(),
    type: pair === null ? 'mapping' as const : 'misconfiguration' as const,
    capabilityId: input.capabilityId,
    enabled: input.enabled,
    misconfigurationCheck: pair?.check ?? null,
    misconfigurationKind: pair?.kind ?? null,
    definitionKind: condition.kind,
    namespace: condition.namespace,
    codePattern: condition.codePattern,
    testsFamily: condition.testsFamily,
    testsFunction: condition.testsFunction,
    measures: input.measures,
    reach: input.measures ? input.reach : null,
  };
};

const techniqueKey = (technique: MeasurementRuleTechnique) => `${technique.techniqueExternalId}:${technique.function}`;

/** A misconfiguration opens only what its target could have stopped: a pair outside its edges is refused. */
const checkRuleTechniques = async (repo: Repo, capabilityId: string, techniques: ReadonlyArray<MeasurementRuleTechnique>): Promise<void> => {
  if (techniques.length === 0) {
    return;
  }
  const edges = new Set((await repo.findCapabilityEdges(capabilityId)).map(techniqueKey));
  if (techniques.some((technique) => !edges.has(techniqueKey(technique)))) {
    throw new MeasurementRuleRefusedError('A rule names only techniques its control or layer acts on');
  }
};

const writeRule = async <T>(write: () => Promise<T>): Promise<T> => {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolationOf(error, MEASUREMENT_RULE_NAME_UNIQUE)) {
      throw new MeasurementRuleRefusedError('A rule with this name already exists');
    }
    if (isUniqueViolationOf(error, MISCONFIGURATION_RULE_UNIQUE)) {
      throw new MeasurementRuleRefusedError('A rule already counts this misconfiguration against this control');
    }
    throw error;
  }
};

/** The rule, refused when it is gone or out of the caller's reach. */
const ruleOf = async (repo: Repo, id: string) => {
  const rule = await repo.findMeasurementRule(id);
  if (rule === null) {
    throw new MeasurementRuleNotFoundError(id);
  }
  return rule;
};

export const controlPointsService = defineService('controlPoints', controlPointsRepository).implement({
  /** The tenant's measurement rules, by name, the order in which the first matching one wins. */
  listMeasurementRules: async ({ repo }): Promise<Array<MeasurementRuleRow>> => repo.listMeasurementRules(),

  /** Each rule with the applicable findings of its kind, enabled or not. */
  listMeasurementRulesWithMatches: async ({ repo }): Promise<Array<MeasurementRuleRow & { matchCount: number, techniques: Array<MeasurementRuleTechnique> }>> => {
    const [rules, techniques, matches] = await Promise.all([repo.listMeasurementRules(), repo.findRuleTechniques(), repo.countRuleMatches()]);
    const techniquesByRule = Map.groupBy(techniques, (row) => row.ruleId);
    const findings = new Map(matches.map((row) => [row.ruleId, row.findings]));
    return rules.map((rule) => ({
      ...rule,
      matchCount: findings.get(rule.id) ?? 0,
      techniques: (techniquesByRule.get(rule.id) ?? []).map(({ techniqueExternalId, function: fn }) => ({ techniqueExternalId, function: fn })),
    }));
  },

  /** What a rule may name: every control and layer of the catalogue, in its order, and the defence families an expectation tests. */
  getMeasurementRuleOptions: async ({ repo }) => {
    const [capabilities, families] = await Promise.all([repo.findCapabilities(), repo.findDefenceFamilies()]);
    const names = new Map(capabilities.map((capability) => [capability.id, capability.name]));
    return {
      targets: capabilities.map((capability) => ({ ...capability, parentName: capability.parentId === null ? null : names.get(capability.parentId) ?? null })),
      families,
    };
  },

  /** What a misconfiguration rule on this control or layer may name: its catalogue edges. */
  getCapabilityTechniques: async ({ repo }, capabilityId: string) => {
    if ((await repo.findCapabilityExternalId(capabilityId)) === null) {
      throw new CapabilityNotFoundError(capabilityId);
    }
    return repo.findCapabilityEdges(capabilityId);
  },

  /** The techniques the enabled rules counting one kind say it opens, once per technique and function. */
  getMisconfigurationTechniques: async ({ repo }, input: { check: MisconfigurationCheck, kind: MisconfigurationKind }) =>
    (isMisconfigurationDefectKind(input.kind) ? repo.findKindTechniques(input.check, input.kind) : []),

  /**
   * The techniques the asset's applicable misconfigurations open, one row per finding, technique and
   * function. The engine never reads them: the rule's target stays lowered on all its techniques.
   */
  getAssetMisconfigurationTechniques: async ({ repo }, supportingAssetId: string) =>
    repo.findAssetMisconfigurationTechniques(supportingAssetId),

  /** The applicable findings filed under a definition the condition targets, the first `limit` by asset. */
  previewMappingRule: async ({ repo }, condition: MappingRuleCondition, limit: number) => {
    const codePattern = condition.codePattern?.trim() ?? '';
    return repo.previewMappingRule({ ...condition, codePattern: codePattern === '' ? null : codePattern }, limit);
  },

  /** Any rule, a default one included. */
  setMeasurementRuleEnabled: async ({ atomic, eventOrigin }, id: string, enabled: boolean): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      if (!(await repo.updateMeasurementRule(id, { enabled }))) {
        throw new MeasurementRuleNotFoundError(id);
      }
      await repo.applyMappingRules({ tenantId, ruleId: id, cause: enabled ? 'rule_enabled' : 'rule_disabled' });
    });
  },

  /**
   * What one kind of `check` counts against: the control or layer of each enabled rule naming it, a
   * layer with its control, the target the check measures first. Empty when no rule attaches the kind.
   */
  getMisconfigurationTargets: async ({ repo }, input: { check: MisconfigurationCheck, kind: MisconfigurationKind }): Promise<Array<MisconfigurationTarget>> => {
    const [rules, capabilities] = await Promise.all([repo.listMeasurementRules(), repo.findCapabilities()]);
    const capabilityById = new Map(capabilities.map((capability) => [capability.id, capability]));
    const refOf = ({ id, externalId, name }: { id: string, externalId: string, name: string }) => ({ id, externalId, name });
    return rules.flatMap((rule): Array<MisconfigurationTarget> => {
      const capability = capabilityById.get(rule.capabilityId);
      if (!rule.enabled || rule.type !== 'misconfiguration' || rule.misconfigurationCheck !== input.check
        || rule.misconfigurationKind !== input.kind || capability === undefined) {
        return [];
      }
      const control = capability.parentId === null ? undefined : capabilityById.get(capability.parentId);
      return [{
        ruleId: rule.id,
        ruleName: rule.name,
        capability: refOf(capability),
        control: control === undefined ? null : refOf(control),
        measured: measuredCheckOf(capability.externalId) === input.check,
      }];
    }).sort((one, other) => Number(other.measured) - Number(one.measured));
  },

  /**
   * The control and its layers, and each kind an enabled misconfiguration rule counts against one of
   * them: what a control's findings are. Undefined for a capability the catalogue does not hold.
   */
  getControlCountedKinds: async ({ repo, eventOrigin }, capabilityId: string): Promise<ControlCountedKinds | undefined> => {
    requireTenantId(eventOrigin);
    const [rules, capabilities] = await Promise.all([repo.listMeasurementRules(), repo.findCapabilities()]);
    return countedKindsOfControl(rules, capabilities, capabilityId);
  },

  /**
   * The definitions the rule targets touch the control or layer from now on. A rule holding a check
   * and kind counts that kind against it from the next reading on: a measured layer's verdicts from
   * the next sync, any other control's tested efficacy from the next run of each scenario.
   */
  createMappingRule: async ({ atomic, eventOrigin }, input: MappingRuleInput): Promise<{ id: string }> => {
    const tenantId = requireTenantId(eventOrigin);
    const id = uuidv7();
    return atomic(async ({ repo }) => {
      await checkMappingRuleInput(repo, input);
      const techniques = input.techniques ?? [];
      await checkRuleTechniques(repo, input.capabilityId, techniques);
      await writeRule(() => repo.insertMeasurementRule({ id, tenantId, ...ruleColumnsOf(input) }));
      await repo.setRuleTechniques(tenantId, id, techniques);
      await repo.applyMappingRules({ tenantId, ruleId: id, cause: 'rule_created' });
      return { id };
    });
  },

  /** A default rule keeps its name, condition and target; only whether it is enabled and its techniques change. */
  updateMappingRule: async ({ atomic, eventOrigin }, id: string, input: MappingRuleInput): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      const rule = await ruleOf(repo, id);
      if (rule.isDefault) {
        if (input.techniques !== undefined) {
          await checkRuleTechniques(repo, rule.capabilityId, input.techniques);
          await repo.setRuleTechniques(tenantId, id, input.techniques);
        }
        await repo.updateMeasurementRule(id, { enabled: input.enabled });
      } else {
        await checkMappingRuleInput(repo, input);
        // A rule moved to another target cannot keep techniques picked among the former one's edges.
        const techniques = input.techniques ?? (input.capabilityId === rule.capabilityId ? undefined : []);
        if (techniques !== undefined) {
          await checkRuleTechniques(repo, input.capabilityId, techniques);
        }
        await writeRule(() => repo.updateMeasurementRule(id, ruleColumnsOf(input)));
        if (techniques !== undefined) {
          await repo.setRuleTechniques(tenantId, id, techniques);
        }
      }
      const cause: MappingChangeCause = rule.enabled === input.enabled ? 'rule_edited' : (input.enabled ? 'rule_enabled' : 'rule_disabled');
      await repo.applyMappingRules({ tenantId, ruleId: id, cause });
    });
  },

  /** The default rules are never removed. Each value a deleted rule asserted falls, logged, before it goes. */
  deleteMeasurementRules: async ({ atomic, eventOrigin }, ids: ReadonlyArray<string>): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      const deletable = await repo.findDeletableRules(ids);
      for (const ruleId of deletable) {
        await repo.updateMeasurementRule(ruleId, { enabled: false });
        await repo.applyMappingRules({ tenantId, ruleId, cause: 'rule_deleted' });
      }
      await repo.deleteMeasurementRules(deletable);
    });
  },

  /** A unique finding's definitions, with each value of their mappings, its origins and status, and the changes. */
  getFindingMapping: async ({ repo, eventOrigin }, address: FindingMappingAddress): Promise<FindingMapping> => {
    requireTenantId(eventOrigin);
    const definitionIds = address.type === 'misconfiguration'
      ? await repo.findMisconfigurationDefinitionIds(address)
      : await repo.findTechniqueDefinitionIds(address.externalId, address.expectationType === 'prevention' ? 'prevent' : 'detect');
    const [definitions, values, removals, changes] = await Promise.all([
      repo.findDefinitions(definitionIds),
      repo.findMappingValues(definitionIds),
      repo.findMappingRemovals(definitionIds),
      repo.findMappingChanges(definitionIds, MAPPING_CHANGE_LIMIT),
    ]);
    const techniqueIds = [...new Set(values.flatMap((value) => (value.techniqueExternalId === null ? [] : [value.techniqueExternalId])))];
    const tactics = await repo.findTechniqueTactics(techniqueIds);
    return findingMappingOf({ definitions, values, removals, changes, tactics });
  },

  /** The value stays out of the definition's mapping whatever asserts it, until restored: a control or layer takes its techniques along. */
  removeMappingValue: async ({ atomic, eventOrigin }, value: MappingValueRef): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    const userId = originUserId(eventOrigin) ?? null;
    await atomic(async ({ repo }) => {
      if ((await repo.findDefinitions([value.definitionId])).length === 0) {
        throw new FindingDefinitionNotFoundError(value.definitionId);
      }
      if (await repo.insertMappingRemoval({ id: uuidv7(), tenantId, ...value, removedBy: userId })) {
        await repo.insertMappingChange({ id: uuidv7(), tenantId, ...value, change: 'removed', cause: 'removed_by_user', userId });
      }
    });
  },

  /** Gives back what the rules assert on the value. */
  restoreMappingValue: async ({ atomic, eventOrigin }, value: MappingValueRef): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    const userId = originUserId(eventOrigin) ?? null;
    await atomic(async ({ repo }) => {
      if ((await repo.findDefinitions([value.definitionId])).length === 0) {
        throw new FindingDefinitionNotFoundError(value.definitionId);
      }
      if (await repo.deleteMappingRemoval(value)) {
        await repo.insertMappingChange({ id: uuidv7(), tenantId, ...value, change: 'restored', cause: 'restored_by_user', userId });
      }
    });
  },
});
