import { uuidv7 } from 'uuidv7';
import type { InferRepository } from '../../registry';
import type { MappingValueRef, MeasurementRuleRow } from './repository';
import type { ExpectationType, MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';
import type { ControlCountedKinds, MisconfigurationTarget } from './misconfiguration-rules';
import type { MappingRuleMode, MeasurementRuleTechnique, MeasurementRuleType } from './constants';
import type { MappingRuleCondition, MappingRuleText } from './mapping-rules';
import type { FindingMapping } from './definition-mapping';
import { isLockTimeout, isStatementTimeout, isUniqueViolationOf } from '../../db/pg-errors';
import { defineService } from '../../registry';
import { originUserId, requireTenantId } from '../../security';
import { measuredCheckOf } from '../controls/capability/measured-coverage';
import { isMisconfigurationDefectKind } from '../supporting-assets/constants';
import { controlMembersOf, countedDefinitionTargetsOf } from './misconfiguration-rules';
import { hasMappingRuleCondition, hasRegularExpressionBackreference, legacyPairOf } from './mapping-rules';
import { MAPPING_CHANGE_LIMIT } from './constants';
import { findingMappingOf } from './definition-mapping';
import {
  CapabilityNotFoundError,
  FindingDefinitionNotFoundError,
  MappingRulesBusyError,
  MappingRuleTooSlowError,
  MeasurementRuleNotFoundError,
  MeasurementRuleRefusedError,
} from './errors';
import { controlPointsRepository } from './repository';

type Repo = InferRepository<typeof controlPointsRepository>;

/** One control or layer a rule names, with what the rule says of it. */
export interface MappingRuleControl {
  capabilityId: string,
  /** The targeted expectations' passes speak for `reach` of their asset; null unless `measures`. */
  measures: boolean,
  reach: number | null,
  /** Among the catalogue edges of `capabilityId`, none allowed. Left out, a new control names none and a kept one keeps its own. */
  techniques?: ReadonlyArray<MeasurementRuleTechnique>,
}

export interface MappingRuleInput {
  name: string,
  enabled: boolean,
  condition: MappingRuleCondition,
  mode: MappingRuleMode,
  controls: ReadonlyArray<MappingRuleControl>,
}

/** One control of a listed rule: the row the rule keeps for it. */
export interface MeasurementRuleGroupControl {
  ruleId: string,
  capabilityId: string,
  capabilityExternalId: string,
  enabled: boolean,
  type: MeasurementRuleType,
  misconfigurationCheck: MeasurementRuleRow['misconfigurationCheck'],
  misconfigurationKind: MeasurementRuleRow['misconfigurationKind'],
  measures: boolean,
  reach: number | null,
  techniques: Array<MeasurementRuleTechnique>,
}

/** A rule as a person reads it: one condition and mode over the controls it names. */
export interface MeasurementRuleGroup {
  /** The rule's own id, its first control's row id when it was created. */
  id: string,
  name: string,
  isDefault: boolean,
  /** Whether any of its controls is, a rule being switched as a whole. */
  enabled: boolean,
  condition: MappingRuleCondition,
  mode: MappingRuleMode,
  /** Null when counting took longer than a list may wait. */
  matchCount: number | null,
  controls: Array<MeasurementRuleGroupControl>,
}

/** Where a unique finding's definitions are read from: its address on the findings pages. */
export type FindingMappingAddress =
  | { type: 'misconfiguration', check: MisconfigurationCheck, kind: MisconfigurationKind, detail: string | null }
  | { type: 'technique', externalId: string, expectationType: ExpectationType };

const MEASUREMENT_RULE_NAME_UNIQUE = 'measurement_rules_tenant_name_uq';
const MISCONFIGURATION_RULE_UNIQUE = 'measurement_rules_misconfiguration_idx';
/** How long a preview or the list's counts may evaluate the conditions on the tenant's definitions. */
const MAPPING_RULE_READ_TIMEOUT = '5s';

const conditionOfRow = (rule: MeasurementRuleRow): MappingRuleCondition => ({
  source: rule.source,
  subSource: rule.subSource,
  kind: rule.definitionKind,
  code: rule.codeMatch === null || rule.codeValue === null ? null : { match: rule.codeMatch, value: rule.codeValue },
  name: rule.nameMatch === null || rule.nameValue === null ? null : { match: rule.nameMatch, value: rule.nameValue },
  testsFamily: rule.testsFamily,
  testsFunction: rule.testsFunction,
});

const trimmedText = (text: MappingRuleText | null): MappingRuleText | null => {
  const value = text?.value.trim() ?? '';
  return text === null || value === '' ? null : { match: text.match, value };
};

const trimmedOrNull = (value: string | null): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

/** Blank values read as no condition, as the form leaves them. */
const normalisedCondition = (condition: MappingRuleCondition): MappingRuleCondition => ({
  ...condition,
  source: condition.source,
  subSource: trimmedOrNull(condition.subSource),
  code: trimmedText(condition.code),
  name: trimmedText(condition.name),
  testsFamily: trimmedOrNull(condition.testsFamily),
});

/** Refused when PostgreSQL cannot compile one of its expressions, before any rule is written. */
const checkConditionPatterns = async (repo: Repo, condition: MappingRuleCondition): Promise<void> => {
  for (const text of [condition.code, condition.name]) {
    if (text?.match === 'regex' && hasRegularExpressionBackreference(text.value)) {
      throw new MeasurementRuleRefusedError(`The pattern ${text.value} refers back to a group (\\1 to \\9), which a rule may not do`);
    }
    if (text?.match === 'regex' && !(await repo.isRegularExpressionValid(text.value))) {
      throw new MeasurementRuleRefusedError(`The pattern ${text.value} is not a valid regular expression`);
    }
  }
};

/** Any control or layer: a misconfiguration lowers what is declared, so no injector has to read it. */
const checkMappingRuleInput = async (repo: Repo, input: MappingRuleInput, ruleGroupId: string): Promise<void> => {
  const { condition } = input;
  if (input.name.trim() === '') {
    throw new MeasurementRuleRefusedError('A rule needs a name');
  }
  if (!hasMappingRuleCondition(condition)) {
    throw new MeasurementRuleRefusedError('A rule needs at least one condition');
  }
  if (condition.kind !== 'expectation' && (condition.testsFamily !== null || condition.testsFunction !== null || input.controls.some((control) => control.measures))) {
    throw new MeasurementRuleRefusedError('Only an expectation tests a defence or measures');
  }
  if (input.controls.length === 0) {
    throw new MeasurementRuleRefusedError('A rule names at least one control or layer');
  }
  if (new Set(input.controls.map((control) => control.capabilityId)).size !== input.controls.length) {
    throw new MeasurementRuleRefusedError('A rule names each control or layer once');
  }
  for (const control of input.controls) {
    if (control.measures && (control.reach === null || control.reach < 0 || control.reach > 1)) {
      throw new MeasurementRuleRefusedError('A rule that measures needs a reach between 0 and 1');
    }
    if ((await repo.findCapabilityExternalId(control.capabilityId)) === null) {
      throw new CapabilityNotFoundError(control.capabilityId);
    }
  }
  if (await repo.isRuleNameTaken(input.name.trim(), ruleGroupId)) {
    throw new MeasurementRuleRefusedError('A rule with this name already exists');
  }
};

const ruleColumnsOf = (input: MappingRuleInput, control: MappingRuleControl) => {
  const { condition } = input;
  const pair = legacyPairOf(condition);
  return {
    name: input.name.trim(),
    type: pair === null ? 'mapping' as const : 'misconfiguration' as const,
    capabilityId: control.capabilityId,
    enabled: input.enabled,
    misconfigurationCheck: pair?.check ?? null,
    misconfigurationKind: pair?.kind ?? null,
    source: condition.source,
    subSource: condition.subSource,
    definitionKind: condition.kind,
    codeMatch: condition.code?.match ?? null,
    codeValue: condition.code?.value ?? null,
    nameMatch: condition.name?.match ?? null,
    nameValue: condition.name?.value ?? null,
    testsFamily: condition.testsFamily,
    testsFunction: condition.testsFunction,
    mode: input.mode,
    measures: control.measures,
    reach: control.measures ? control.reach : null,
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

/** A timeout of a rule write or read, as the refusal its caller can explain. */
const withRuleTimeouts = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (error) {
    if (isLockTimeout(error)) {
      throw new MappingRulesBusyError();
    }
    if (isStatementTimeout(error)) {
      throw new MappingRuleTooSlowError();
    }
    throw error;
  }
};

/** The rule's rows, refused when it is gone or out of the caller's reach. */
const ruleGroupOf = async (repo: Repo, ruleGroupId: string) => {
  const rows = await repo.findMeasurementRuleGroup(ruleGroupId);
  if (rows.length === 0) {
    throw new MeasurementRuleNotFoundError(ruleGroupId);
  }
  return rows;
};

const groupsOf = (
  rules: ReadonlyArray<MeasurementRuleRow>,
  techniquesByRule: ReadonlyMap<string, ReadonlyArray<MeasurementRuleTechnique>>,
  findings: ReadonlyMap<string, number> | null,
): Array<MeasurementRuleGroup> => [...Map.groupBy(rules, (rule) => rule.ruleGroupId).values()].map((rows) => {
  const [first] = rows;
  return {
    id: first.ruleGroupId,
    name: first.name,
    isDefault: first.isDefault,
    enabled: rows.some((row) => row.enabled),
    condition: conditionOfRow(first),
    mode: first.mode,
    matchCount: findings === null ? null : Math.max(...rows.map((row) => findings.get(row.id) ?? 0)),
    controls: rows.map((row) => ({
      ruleId: row.id,
      capabilityId: row.capabilityId,
      capabilityExternalId: row.capabilityExternalId,
      enabled: row.enabled,
      type: row.type,
      misconfigurationCheck: row.misconfigurationCheck,
      misconfigurationKind: row.misconfigurationKind,
      measures: row.measures,
      reach: row.reach,
      techniques: [...(techniquesByRule.get(row.id) ?? [])],
    })),
  };
});

export const controlPointsService = defineService('controlPoints', controlPointsRepository).implement({
  /** The tenant's measurement rules, one row per control, by name. */
  listMeasurementRules: async ({ repo }): Promise<Array<MeasurementRuleRow>> => repo.listMeasurementRules(),

  /** Each rule, its controls together, with the applicable findings its condition targets, enabled or not. */
  listMeasurementRulesWithMatches: async ({ repo, atomic }): Promise<Array<MeasurementRuleGroup>> => {
    const [rules, techniques] = await Promise.all([repo.listMeasurementRules(), repo.findRuleTechniques()]);
    const techniquesByRule = new Map([...Map.groupBy(techniques, (row) => row.ruleId)]
      .map(([ruleId, rows]) => [ruleId, rows.map(({ techniqueExternalId, function: fn }) => ({ techniqueExternalId, function: fn }))]));
    let matches: Map<string, number> | null;
    try {
      matches = new Map((await atomic(async ({ repo: bounded }) => {
        await bounded.boundStatements(MAPPING_RULE_READ_TIMEOUT);
        return bounded.countRuleMatches();
      })).map((row) => [row.ruleId, row.findings]));
    } catch (error) {
      if (!isStatementTimeout(error)) {
        throw error;
      }
      matches = null;
    }
    return groupsOf(rules, techniquesByRule, matches);
  },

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

  /** Refused for a condition set a rule could not hold, or a pattern that does not compile. */
  previewMappingRule: async ({ repo, atomic }, condition: MappingRuleCondition, limit: number, mode: MappingRuleMode) => {
    const normalised = normalisedCondition(condition);
    if (!hasMappingRuleCondition(normalised)) {
      throw new MeasurementRuleRefusedError('A rule needs at least one condition');
    }
    await checkConditionPatterns(repo, normalised);
    return withRuleTimeouts(() => atomic(async ({ repo: bounded }) => {
      await bounded.boundStatements(MAPPING_RULE_READ_TIMEOUT);
      return bounded.previewMappingRule(normalised, limit, mode === 'replace');
    }));
  },

  getMappingRuleSources: async ({ repo }) => repo.findMappingRuleSources(),

  /** Any rule, a default one included, all its controls at once. */
  setMeasurementRuleEnabled: async ({ atomic, eventOrigin }, ruleGroupId: string, enabled: boolean): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await withRuleTimeouts(() => atomic(async ({ repo }) => {
      await repo.lockTenantMappingRules(tenantId);
      if (!(await repo.setRuleGroupEnabled(ruleGroupId, enabled))) {
        throw new MeasurementRuleNotFoundError(ruleGroupId);
      }
    }));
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
   * The control and its layers, and each definition the mapping decides one of them by: what a
   * control's findings are. Undefined for a capability the catalogue does not hold.
   */
  getControlCountedKinds: async ({ repo, eventOrigin }, capabilityId: string): Promise<ControlCountedKinds | undefined> => {
    requireTenantId(eventOrigin);
    const members = controlMembersOf(await repo.findCapabilities(), capabilityId);
    if (members === undefined) {
      return undefined;
    }
    const deciding = await repo.findDefinitionsDecidingCapabilities(members.map((member) => member.id));
    return { members, targets: countedDefinitionTargetsOf(members, deciding) };
  },

  /**
   * A rule holding a check and kind counts that kind from the next reading on: a measured layer's
   * verdicts from the next sync, any other control's tested efficacy from the next run of each scenario.
   */
  createMappingRule: async ({ repo: outer, atomic, eventOrigin }, rule: MappingRuleInput): Promise<{ id: string }> => {
    const tenantId = requireTenantId(eventOrigin);
    const input = { ...rule, condition: normalisedCondition(rule.condition) };
    await checkConditionPatterns(outer, input.condition);
    const ruleGroupId = uuidv7();
    return withRuleTimeouts(() => atomic(async ({ repo }) => {
      await repo.lockTenantMappingRules(tenantId);
      await checkMappingRuleInput(repo, input, ruleGroupId);
      for (const control of input.controls) {
        await checkRuleTechniques(repo, control.capabilityId, control.techniques ?? []);
      }
      await repo.withMappingCause('rule_created', async () => {
        for (const [index, control] of input.controls.entries()) {
          const id = index === 0 ? ruleGroupId : uuidv7();
          await writeRule(() => repo.insertMeasurementRule({ id, tenantId, ruleGroupId, ...ruleColumnsOf(input, control) }));
          await repo.setRuleTechniques(tenantId, id, control.techniques ?? []);
        }
      });
      return { id: ruleGroupId };
    }));
  },

  /**
   * A default rule keeps its name, condition, mode and controls; only whether it is enabled and each
   * control's techniques change. A control left out of a rule's controls leaves it, one added joins it.
   */
  updateMappingRule: async ({ repo: outer, atomic, eventOrigin }, ruleGroupId: string, rule: MappingRuleInput): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    const input = { ...rule, condition: normalisedCondition(rule.condition) };
    await checkConditionPatterns(outer, input.condition);
    await withRuleTimeouts(() => atomic(async ({ repo }) => {
      await repo.lockTenantMappingRules(tenantId);
      const rows = await ruleGroupOf(repo, ruleGroupId);
      const controls = new Map(input.controls.map((control) => [control.capabilityId, control]));
      if (rows.some((row) => row.isDefault)) {
        for (const row of rows) {
          const techniques = controls.get(row.capabilityId)?.techniques;
          if (techniques !== undefined) {
            await checkRuleTechniques(repo, row.capabilityId, techniques);
            await repo.setRuleTechniques(tenantId, row.id, techniques);
          }
        }
        await repo.setRuleGroupEnabled(ruleGroupId, input.enabled);
        return;
      }
      await checkMappingRuleInput(repo, input, ruleGroupId);
      for (const control of input.controls) {
        await checkRuleTechniques(repo, control.capabilityId, control.techniques ?? []);
      }
      const held = new Map(rows.map((row) => [row.capabilityId, row]));
      const left = rows.filter((row) => !controls.has(row.capabilityId));
      if (left.length > 0) {
        await repo.withMappingCause('rule_edited', () => repo.deleteMeasurementRules(left.map((row) => row.id)));
      }
      for (const control of input.controls) {
        const row = held.get(control.capabilityId);
        if (row === undefined) {
          const id = uuidv7();
          await repo.withMappingCause('rule_edited', async () => {
            await writeRule(() => repo.insertMeasurementRule({ id, tenantId, ruleGroupId, ...ruleColumnsOf(input, control) }));
            await repo.setRuleTechniques(tenantId, id, control.techniques ?? []);
          });
        } else {
          await writeRule(() => repo.updateMeasurementRule(row.id, ruleColumnsOf(input, control)));
          if (control.techniques !== undefined) {
            await repo.setRuleTechniques(tenantId, row.id, control.techniques);
          }
        }
      }
    }));
  },

  /** The default rules are never removed. */
  deleteMeasurementRules: async ({ atomic, eventOrigin }, ruleGroupIds: ReadonlyArray<string>): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await withRuleTimeouts(() => atomic(async ({ repo }) => {
      await repo.lockTenantMappingRules(tenantId);
      const rows = await repo.findRuleGroupRowIds(ruleGroupIds);
      await repo.deleteMeasurementRules(rows.filter((row) => !row.isDefault).map((row) => row.id));
    }));
  },

  getFindingMapping: async ({ repo, eventOrigin }, address: FindingMappingAddress): Promise<FindingMapping> => {
    requireTenantId(eventOrigin);
    const definitionIds = address.type === 'misconfiguration'
      ? await repo.findMisconfigurationDefinitionIds(address)
      : await repo.findTechniqueDefinitionIds(address.externalId, address.expectationType === 'prevention' ? 'prevent' : 'detect');
    const [definitions, values, removals, changes, replacing] = await Promise.all([
      repo.findDefinitions(definitionIds),
      repo.findMappingValues(definitionIds),
      repo.findMappingRemovals(definitionIds),
      repo.findMappingChanges(definitionIds, MAPPING_CHANGE_LIMIT),
      repo.findReplacingRules(definitionIds),
    ]);
    const sourceValues = replacing.length === 0 ? [] : await repo.findSourceEffectValues([...new Set(replacing.map((row) => row.definitionId))]);
    const techniqueIds = [...new Set([...values, ...sourceValues].flatMap((value) => (value.techniqueExternalId === null ? [] : [value.techniqueExternalId])))];
    const tactics = await repo.findTechniqueTactics(techniqueIds);
    return findingMappingOf({ definitions, replacing, values, sourceValues, removals, changes, tactics });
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
