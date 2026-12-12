import { uuidv7 } from 'uuidv7';
import type { InferRepository } from '../../registry';
import type { MeasurementRuleRow } from './repository';
import type { MisconfigurationCheck, MisconfigurationDefectKind, MisconfigurationKind } from '../supporting-assets/constants';
import type { ControlCountedKinds, MisconfigurationTarget } from './misconfiguration-rules';
import type { MeasurementRuleTechnique } from './constants';
import { isUniqueViolationOf } from '../../db/pg-errors';
import { defineService } from '../../registry';
import { requireTenantId } from '../../security';
import { measuredCheckOf } from '../controls/capability/measured-coverage';
import { isMisconfigurationDefectKind } from '../supporting-assets/constants';
import { countedKindsOfControl } from './misconfiguration-rules';
import { CapabilityNotFoundError, MeasurementRuleNotFoundError, MeasurementRuleRefusedError } from './errors';
import { controlPointsRepository } from './repository';

type Repo = InferRepository<typeof controlPointsRepository>;

/** A misconfiguration rule: one kind its source reports counts against the control or layer. */
export interface MisconfigurationRuleInput {
  name: string,
  capabilityId: string,
  enabled: boolean,
  check: MisconfigurationCheck,
  kind: MisconfigurationDefectKind,
  /** Among the catalogue edges of `capabilityId`, none allowed. Left out, a new rule names none and an edited one keeps its own. */
  techniques?: ReadonlyArray<MeasurementRuleTechnique>,
}

const MEASUREMENT_RULE_NAME_UNIQUE = 'measurement_rules_tenant_name_uq';
const MISCONFIGURATION_RULE_UNIQUE = 'measurement_rules_misconfiguration_idx';

const misconfigurationKey = (check: string, kind: string) => `${check}:${kind}`;

/** Any control or layer: a misconfiguration lowers what is declared, so no injector has to read it. */
const checkMisconfigurationRuleInput = async (repo: Repo, input: MisconfigurationRuleInput): Promise<void> => {
  if (input.name.trim() === '') {
    throw new MeasurementRuleRefusedError('A rule needs a name');
  }
  if ((await repo.findCapabilityExternalId(input.capabilityId)) === null) {
    throw new CapabilityNotFoundError(input.capabilityId);
  }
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
    const rules = await repo.listMeasurementRules();
    const techniquesByRule = Map.groupBy(await repo.findRuleTechniques(), (row) => row.ruleId);
    const findings = new Map((await repo.countApplicableMisconfigurations()).map((row) => [misconfigurationKey(row.check, row.kind), row.findings]));
    return rules.map((rule) => ({
      ...rule,
      matchCount: findings.get(misconfigurationKey(rule.misconfigurationCheck ?? '', rule.misconfigurationKind ?? '')) ?? 0,
      techniques: (techniquesByRule.get(rule.id) ?? []).map(({ techniqueExternalId, function: fn }) => ({ techniqueExternalId, function: fn })),
    }));
  },

  /** What a rule may name: every control and layer of the catalogue, in its order. */
  getMeasurementRuleOptions: async ({ repo }) => {
    const capabilities = await repo.findCapabilities();
    const names = new Map(capabilities.map((capability) => [capability.id, capability.name]));
    return {
      targets: capabilities.map((capability) => ({ ...capability, parentName: capability.parentId === null ? null : names.get(capability.parentId) ?? null })),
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

  /** The applicable findings a misconfiguration rule of this kind counts, the first `limit` by asset. */
  previewMisconfigurationRule: async ({ repo }, input: { check: MisconfigurationCheck, kind: MisconfigurationKind }, limit: number) => {
    const total = (await repo.countApplicableMisconfigurations())
      .find((row) => row.check === input.check && row.kind === input.kind)?.findings ?? 0;
    return { total, findings: total === 0 ? [] : await repo.findApplicableMisconfigurations(input.check, input.kind, limit) };
  },

  /** Any rule, a default one included. */
  setMeasurementRuleEnabled: async ({ atomic, eventOrigin }, id: string, enabled: boolean): Promise<void> => {
    requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      if (!(await repo.updateMeasurementRule(id, { enabled }))) {
        throw new MeasurementRuleNotFoundError(id);
      }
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
   * A kind its source reports counts against the control or layer from the next reading on: a
   * measured layer's verdicts from the next sync, any other control's tested efficacy from the next
   * run of each scenario.
   */
  createMisconfigurationRule: async ({ atomic, eventOrigin }, input: MisconfigurationRuleInput): Promise<{ id: string }> => {
    const tenantId = requireTenantId(eventOrigin);
    const id = uuidv7();
    return atomic(async ({ repo }) => {
      await checkMisconfigurationRuleInput(repo, input);
      const techniques = input.techniques ?? [];
      await checkRuleTechniques(repo, input.capabilityId, techniques);
      await writeRule(() => repo.insertMeasurementRule({
        id,
        tenantId,
        name: input.name.trim(),
        type: 'misconfiguration',
        capabilityId: input.capabilityId,
        enabled: input.enabled,
        misconfigurationCheck: input.check,
        misconfigurationKind: input.kind,
      }));
      await repo.setRuleTechniques(tenantId, id, techniques);
      return { id };
    });
  },

  /** A default rule keeps its name, kind and target; only whether it is enabled and its techniques change. */
  updateMisconfigurationRule: async ({ atomic, eventOrigin }, id: string, input: MisconfigurationRuleInput): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      const rule = await ruleOf(repo, id);
      if (rule.isDefault) {
        if (input.techniques !== undefined) {
          await checkRuleTechniques(repo, rule.capabilityId, input.techniques);
          await repo.setRuleTechniques(tenantId, id, input.techniques);
        }
        await repo.updateMeasurementRule(id, { enabled: input.enabled });
        return;
      }
      await checkMisconfigurationRuleInput(repo, input);
      // A rule moved to another target cannot keep techniques picked among the former one's edges.
      const techniques = input.techniques ?? (input.capabilityId === rule.capabilityId ? undefined : []);
      if (techniques !== undefined) {
        await checkRuleTechniques(repo, input.capabilityId, techniques);
      }
      await writeRule(() => repo.updateMeasurementRule(id, {
        name: input.name.trim(),
        capabilityId: input.capabilityId,
        enabled: input.enabled,
        misconfigurationCheck: input.check,
        misconfigurationKind: input.kind,
      }));
      if (techniques !== undefined) {
        await repo.setRuleTechniques(tenantId, id, techniques);
      }
    });
  },

  /** The default rules are never removed. */
  deleteMeasurementRules: async ({ atomic, eventOrigin }, ids: ReadonlyArray<string>): Promise<void> => {
    requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      await repo.deleteMeasurementRules(ids);
    });
  },
});
