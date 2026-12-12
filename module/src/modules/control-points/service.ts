import { newError } from '@app/utils';
import { uuidv7 } from 'uuidv7';
import type { InferRepository } from '../../registry';
import type { DependencyRuleNamePatternKind } from '../asset-dependencies/rule-matching';
import type { ControlPointInput, MeasurementRuleConditions, MeasurementRuleRow } from './repository';
import type { MisconfigurationCheck, MisconfigurationDefectKind, MisconfigurationKind } from '../supporting-assets/constants';
import type { ControlCountedKinds, MisconfigurationTarget } from './misconfiguration-rules';
import type { MeasurementRuleTechnique } from './constants';
import { isInvalidRegularExpression, isUniqueViolationOf } from '../../db/pg-errors';
import { defineService } from '../../registry';
import { requireTenantId } from '../../security';
import { firstRuleByNamePerPair } from '../asset-dependencies/rule-matching';
import { measuredCheckOf, TLS_PQC_INJECTOR_TYPE } from '../controls/capability/measured-coverage';
import { NUCLEI_INJECTOR_TYPE } from '../controls/capability/scan-reading';
import { crqIndicatorSettingsService } from '../crq-indicator-settings';
import { validityStart } from '../crq-indicator-settings/test-result-validity';
import { isMisconfigurationDefectKind } from '../supporting-assets/constants';
import { isMeasurableCapability } from './constants';
import { assetVerdictInRun, controlPointRunsOf } from './control-point-runs';
import { countedKindsOfControl } from './misconfiguration-rules';
import { nextRunOf } from './next-run';
import { CapabilityNotFoundError, CapabilityNotMeasurableError, ControlPointNotFoundError, MeasurementRuleNotFoundError, MeasurementRuleRefusedError } from './errors';
import { controlPointsRepository } from './repository';

type Repo = InferRepository<typeof controlPointsRepository>;

export interface MeasurementRuleInput {
  name: string,
  capabilityId: string,
  enabled: boolean,
  namePattern: string | null,
  namePatternKind: DependencyRuleNamePatternKind | null,
  tag: string | null,
  injectorType: string | null,
}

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

const pairOf = (controlPointId: string, capabilityId: string) => `${controlPointId}:${capabilityId}`;

const runKey = (connectorId: string, simulationId: string) => `${connectorId}:${simulationId}`;

const RUN_VERDICT_ORDER = { failed: 0, skipped: 1, passed: 2 } as const;

/** The failing assets of a run first, then the skipped and passing ones, each by name. */
const compareRunAssets = (
  one: { verdict: keyof typeof RUN_VERDICT_ORDER, name: string | null, derivedName: string | null, supportingAssetId: string },
  other: { verdict: keyof typeof RUN_VERDICT_ORDER, name: string | null, derivedName: string | null, supportingAssetId: string },
): number => RUN_VERDICT_ORDER[one.verdict] - RUN_VERDICT_ORDER[other.verdict]
  || (one.name ?? one.derivedName ?? '').localeCompare(other.name ?? other.derivedName ?? '')
  || one.supportingAssetId.localeCompare(other.supportingAssetId);

const blankToNull = (value: string | null): string | null => (value === null || value.trim() === '' ? null : value.trim());

const conditionsOf = (input: MeasurementRuleConditions): MeasurementRuleConditions => {
  const namePattern = blankToNull(input.namePattern);
  return {
    namePattern,
    namePatternKind: namePattern === null ? null : input.namePatternKind ?? 'glob',
    tag: blankToNull(input.tag),
    injectorType: blankToNull(input.injectorType),
  };
};

const assertMeasurable = async (repo: Repo, capabilityId: string): Promise<void> => {
  const externalId = await repo.findCapabilityExternalId(capabilityId);
  if (externalId === null || !isMeasurableCapability(externalId)) {
    throw new CapabilityNotMeasurableError(capabilityId);
  }
};

/** The scenarios the conditions match, a pattern Postgres refuses being a refusal of the rule. */
const matchesOf = async (repo: Repo, input: MeasurementRuleConditions) => {
  const conditions = conditionsOf(input);
  if (conditions.namePattern === null && conditions.tag === null && conditions.injectorType === null) {
    throw new MeasurementRuleRefusedError('A rule needs at least one condition');
  }
  try {
    return { conditions, matches: await repo.findMeasurementRuleMatches(conditions) };
  } catch (error) {
    if (isInvalidRegularExpression(error)) {
      throw new MeasurementRuleRefusedError('The name pattern is not a valid regular expression');
    }
    throw error;
  }
};

const checkRuleInput = async (repo: Repo, input: MeasurementRuleInput): Promise<MeasurementRuleConditions> => {
  const { conditions } = await matchesOf(repo, input);
  if (input.name.trim() === '') {
    throw new MeasurementRuleRefusedError('A rule needs a name');
  }
  await assertMeasurable(repo, input.capabilityId);
  return conditions;
};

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

/** The rule, refused when it is of another type than the write expects. */
const ruleOfType = async (repo: Repo, id: string, type: MeasurementRuleRow['type']) => {
  const rule = await repo.findMeasurementRule(id);
  if (rule === null) {
    throw new MeasurementRuleNotFoundError(id);
  }
  if (rule.type !== type) {
    throw new MeasurementRuleRefusedError('A rule keeps its type');
  }
  return rule;
};

/**
 * Brings the rule attachments to what the enabled rules match now: a missing one inserted, one no
 * rule matches any more removed, one whose winning rule changed rewritten. A rule targeting a
 * control no injector reads attaches nothing, and a pair a person attached or detached is never
 * touched. A pass with nothing to change writes nothing.
 */
const applyRules = async (repo: Repo, tenantId: string) => {
  const rules = (await repo.listMeasurementRules())
    .filter((rule) => rule.enabled && rule.type === 'openaev_scenario' && isMeasurableCapability(rule.capabilityExternalId));
  const candidates: Array<{ ruleId: string, ruleName: string, controlPointId: string, capabilityId: string }> = [];
  for (const rule of rules) {
    for (const controlPointId of await repo.findMeasurementRuleMatchIds(rule)) {
      candidates.push({ ruleId: rule.id, ruleName: rule.name, controlPointId, capabilityId: rule.capabilityId });
    }
  }
  const attachments = await repo.findAllAttachments();
  const suppressions = await repo.findAllSuppressions();
  const manualPairs = new Set(attachments.filter((row) => row.origin === 'manual').map((row) => pairOf(row.controlPointId, row.capabilityId)));
  const suppressedPairs = new Set(suppressions.map((row) => pairOf(row.controlPointId, row.capabilityId)));
  const wanted = new Map(firstRuleByNamePerPair(candidates, (candidate) => pairOf(candidate.controlPointId, candidate.capabilityId), manualPairs, suppressedPairs)
    .map((candidate) => [pairOf(candidate.controlPointId, candidate.capabilityId), candidate]));

  let deleted = 0;
  let updated = 0;
  for (const attachment of attachments) {
    if (attachment.origin !== 'rule') {
      continue;
    }
    const pair = pairOf(attachment.controlPointId, attachment.capabilityId);
    const want = wanted.get(pair);
    wanted.delete(pair);
    if (want === undefined) {
      await repo.deleteRuleAttachment(attachment.controlPointId, attachment.capabilityId);
      deleted++;
    } else if (want.ruleId !== attachment.ruleId) {
      await repo.updateRuleAttachment(attachment.controlPointId, attachment.capabilityId, want.ruleId);
      updated++;
    }
  }
  const missing = [...wanted.values()];
  await repo.insertRuleAttachments(missing.map(({ controlPointId, capabilityId, ruleId }) => ({ tenantId, controlPointId, capabilityId, ruleId })));
  return { rules: rules.length, inserted: missing.length, updated, deleted };
};

export const controlPointsService = defineService(
  'controlPoints',
  controlPointsRepository,
).dependsOn(() => [crqIndicatorSettingsService]).implement({
  /**
   * Records the OpenAEV scenarios a sync of one OpenAEV tenant read, marks gone those OpenAEV no
   * longer has, then brings the rule attachments up to date. Throws `Access Denied` for a connector
   * the caller's tenant does not own.
   */
  recordControlPoints: async (
    { atomic, eventOrigin },
    input: { connectorId: string, openaevTenantId: string, controlPoints: ReadonlyArray<ControlPointInput>, goneScenarioIds: ReadonlyArray<string> },
  ) => {
    const tenantId = requireTenantId(eventOrigin);
    return atomic(async ({ repo }) => {
      if (!(await repo.isConnectorVisible(input.connectorId))) {
        throw newError('Access Denied');
      }
      await repo.upsertControlPoints(tenantId, input.connectorId, input.openaevTenantId, input.controlPoints.map((point) => ({ ...point, id: uuidv7() })));
      await repo.markControlPointsGone(input.connectorId, input.goneScenarioIds);
      return applyRules(repo, tenantId);
    });
  },

  /** The OpenAEV scenarios of one OpenAEV tenant a sync has to read again to tell whether they still exist. */
  listLiveControlPointScenarios: async ({ repo }, input: { connectorId: string, openaevTenantId: string }): Promise<Array<string>> =>
    repo.findLiveControlPointScenarioIds(input.connectorId, input.openaevTenantId),

  /**
   * The control points measuring a control and its layers, or a layer alone given its id, by name:
   * one row per control point and control or layer it measures, each with how it came to, the result
   * of its last run and when OpenAEV runs it next.
   */
  getControlPointsOfCapability: async ({ repo }, capabilityId: string) => {
    const members = await repo.findControlAndLayers(capabilityId);
    const points = await repo.findControlPointsOfCapabilities(members.map((member) => member.id));
    const lastRuns = points.flatMap((point) => (point.lastSimulationId === null ? [] : [{ connectorId: point.connectorId, simulationId: point.lastSimulationId }]));
    const verdictsByRun = Map.groupBy(await repo.findVerdictsOfSimulations(lastRuns), (verdict) => runKey(verdict.connectorId, verdict.simulationId));
    const now = new Date();
    return points.map(({ ruleId, ruleName, capabilityId: pointCapabilityId, capabilityExternalId, capabilityName, ...point }) => {
      const [lastRun] = point.lastSimulationId === null ? [] : controlPointRunsOf(verdictsByRun.get(runKey(point.connectorId, point.lastSimulationId)) ?? []);
      return {
        ...point,
        capability: { id: pointCapabilityId, externalId: capabilityExternalId, name: capabilityName },
        rule: ruleId === null ? null : { id: ruleId, name: ruleName ?? '' },
        lastRun: lastRun ?? null,
        nextRunAt: point.goneAt === null
          ? nextRunOf(point.recurrence, { start: point.recurrenceStart, end: point.recurrenceEnd }, now)
          : null,
      };
    });
  },

  /**
   * The runs of one control point, newest first, at most `limit`, and its latest run asset by asset
   * with what OpenAEV found on each. Null for a control point out of the caller's reach.
   */
  getControlPointRuns: async ({ repo }, controlPointId: string, limit: number) => {
    if (!(await repo.isControlPointVisible(controlPointId))) {
      return null;
    }
    const verdicts = await repo.findVerdictsOfControlPoint(controlPointId, limit);
    const runs = controlPointRunsOf(verdicts);
    const latest = runs.at(0);
    const latestVerdicts = latest === undefined ? [] : verdicts.filter((verdict) => verdict.simulationId === latest.simulationId);
    const assets = [...Map.groupBy(latestVerdicts, (verdict) => verdict.supportingAssetId).values()].flatMap((rows) => {
      const [first] = rows;
      if (first === undefined) {
        return [];
      }
      const verdict = assetVerdictInRun(rows.map((row) => row.verdict));
      const test = rows.find((row) => row.verdict === verdict) ?? first;
      const kinds = rows.flatMap((row) => row.misconfigurationKinds ?? []);
      return [{
        supportingAssetId: first.supportingAssetId,
        name: first.name,
        derivedName: first.derivedName,
        verdict,
        checkedAt: test.checkedAt,
        misconfigurationKinds: rows.every((row) => row.misconfigurationKinds === null) ? null : [...new Set(kinds)].sort(),
        injectId: test.injectId,
        simulationId: test.simulationId,
        openaevAssetId: test.openaevAssetId,
        openaevTenantId: test.openaevTenantId,
        openaevAssetIsEndpoint: test.openaevAssetIsEndpoint,
        injectGone: test.injectGone,
      }];
    });
    return { runs, lastRunAssets: assets.sort(compareRunAssets) };
  },

  /**
   * The latest one-off tests of the checks reading a control and its layers that still count, within
   * the tenant's validity of a test result, newest first, at most `limit`: the atomic testings, which
   * no OpenAEV scenario holds, each with what it found.
   */
  getOneOffTestsOfCapability: async ({ repo, deps }, capabilityId: string, limit: number) => {
    const members = await repo.findControlAndLayers(capabilityId);
    const checkNames = [...new Set(members.flatMap((member) => measuredCheckOf(member.externalId) ?? []))];
    const { measuredValidityDays } = await deps.crqIndicatorSettings.getCrqIndicatorSettings();
    const rows = await repo.findOneOffTests(checkNames, validityStart({ measuredValidityDays }, new Date()), limit);
    return [...Map.groupBy(rows, (row) => `${row.connectorId}:${row.injectId}`).values()].flatMap((verdicts) => {
      const [first] = verdicts;
      if (first === undefined) {
        return [];
      }
      const byAsset = Map.groupBy(verdicts, (row) => row.supportingAssetId);
      const counts = { passed: 0, failed: 0, skipped: 0 };
      for (const assetRows of byAsset.values()) {
        counts[assetVerdictInRun(assetRows.map((row) => row.verdict))] += 1;
      }
      const openaevAssets = [...new Map(verdicts.map((row) => [row.openaevAssetId, row])).values()];
      const [single] = openaevAssets;
      return [{
        injectId: first.injectId,
        openaevTenantId: first.openaevTenantId,
        checkedAt: new Date(Math.max(...verdicts.map((row) => row.checkedAt.getTime()))),
        injectGone: verdicts.some((row) => row.injectGone),
        assets: byAsset.size,
        ...counts,
        onlyAsset: openaevAssets.length === 1 && single !== undefined
          ? { openaevAssetId: single.openaevAssetId, openaevAssetIsEndpoint: single.openaevAssetIsEndpoint }
          : null,
      }];
    }).sort((one, other) => other.checkedAt.getTime() - one.checkedAt.getTime() || one.injectId.localeCompare(other.injectId));
  },

  /** The OpenAEV scenarios a person may attach to a control or layer, by name, at most `limit`. */
  listAttachableControlPoints: async ({ repo }, input: { capabilityId: string, search: string }, limit: number) =>
    repo.findAttachableControlPoints(input.capabilityId, input.search, limit),

  /** A person attaching a scenario to a control or layer; it wins over the rules from then on. */
  attachControlPoint: async ({ atomic, eventOrigin }, input: { controlPointId: string, capabilityId: string }): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      if (!(await repo.isControlPointVisible(input.controlPointId))) {
        throw new ControlPointNotFoundError(input.controlPointId);
      }
      await assertMeasurable(repo, input.capabilityId);
      await repo.upsertManualAttachment(tenantId, input.controlPointId, input.capabilityId);
    });
  },

  /** A person detaching a scenario from a control or layer; no rule attaches it again. */
  detachControlPoint: async ({ atomic, eventOrigin }, input: { controlPointId: string, capabilityId: string }): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      if (!(await repo.isControlPointVisible(input.controlPointId))) {
        throw new ControlPointNotFoundError(input.controlPointId);
      }
      await assertMeasurable(repo, input.capabilityId);
      await repo.detachControlPoint(tenantId, input.controlPointId, input.capabilityId);
    });
  },

  /** The tenant's measurement rules, by name, the order in which the first matching one wins. */
  listMeasurementRules: async ({ repo }): Promise<Array<MeasurementRuleRow>> => repo.listMeasurementRules(),

  /**
   * Each rule with what it matches now: the OpenAEV scenarios its conditions match, enabled or not,
   * or the applicable findings of its kind.
   */
  listMeasurementRulesWithMatches: async ({ repo }): Promise<Array<MeasurementRuleRow & { matchCount: number, techniques: Array<MeasurementRuleTechnique> }>> => {
    const rules = await repo.listMeasurementRules();
    const techniquesByRule = Map.groupBy(await repo.findRuleTechniques(), (row) => row.ruleId);
    const findings = new Map((await repo.countApplicableMisconfigurations()).map((row) => [misconfigurationKey(row.check, row.kind), row.findings]));
    const scenarios = await repo.countMeasurementRuleMatches(rules.filter((rule) => rule.type === 'openaev_scenario'));
    return rules.map((rule) => ({
      ...rule,
      matchCount: rule.type === 'openaev_scenario'
        ? scenarios.get(rule.id) ?? 0
        : findings.get(misconfigurationKey(rule.misconfigurationCheck ?? '', rule.misconfigurationKind ?? '')) ?? 0,
      techniques: (techniquesByRule.get(rule.id) ?? []).map(({ techniqueExternalId, function: fn }) => ({ techniqueExternalId, function: fn })),
    }));
  },

  /**
   * What a rule may name. The targets of each type come in the catalogue's order: an OpenAEV scenario
   * rule only a control or layer an injector reads, a misconfiguration rule any of them. The tags and
   * injector types are those of the scenarios read so far, the injectors of the default rules always among them.
   */
  getMeasurementRuleOptions: async ({ repo }) => {
    const capabilities = await repo.findCapabilities();
    const names = new Map(capabilities.map((capability) => [capability.id, capability.name]));
    const targets = capabilities.map((capability) => ({ ...capability, parentName: capability.parentId === null ? null : names.get(capability.parentId) ?? null }));
    const scenarios = await repo.findScenarioTagsAndInjectors();
    const sorted = (values: Iterable<string>) => [...new Set(values)].sort((one, other) => one.localeCompare(other));
    return {
      targets: {
        openaevScenario: targets.filter((target) => isMeasurableCapability(target.externalId)),
        misconfiguration: targets,
      },
      tags: sorted(scenarios.flatMap((scenario) => scenario.tags)),
      injectorTypes: sorted([TLS_PQC_INJECTOR_TYPE, NUCLEI_INJECTOR_TYPE, ...scenarios.flatMap((scenario) => scenario.injectorTypes)]),
    };
  },

  /**
   * The OpenAEV scenarios a rule would attach to `capabilityId` if saved now, by name: the pairs a
   * person attached or detached are counted apart, since no rule touches them.
   */
  previewMeasurementRule: async ({ repo }, input: MeasurementRuleConditions & { capabilityId: string | null }, limit: number) => {
    const { matches } = await matchesOf(repo, input);
    const byHand = input.capabilityId === null
      ? { manual: new Set<string>(), suppressed: new Set<string>() }
      : {
        manual: new Set((await repo.findAllAttachments())
          .filter((row) => row.origin === 'manual' && row.capabilityId === input.capabilityId).map((row) => row.controlPointId)),
        suppressed: new Set((await repo.findAllSuppressions())
          .filter((row) => row.capabilityId === input.capabilityId).map((row) => row.controlPointId)),
      };
    const attached = matches.filter((match) => !byHand.manual.has(match.id) && !byHand.suppressed.has(match.id));
    return {
      total: attached.length,
      alreadyManual: matches.filter((match) => byHand.manual.has(match.id)).length,
      suppressed: matches.filter((match) => byHand.suppressed.has(match.id)).length,
      scenarios: attached.slice(0, limit),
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

  /** Any rule, a default one included. A scenario rule's attachments follow at once. */
  setMeasurementRuleEnabled: async ({ atomic, eventOrigin }, id: string, enabled: boolean): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      if (!(await repo.updateMeasurementRule(id, { enabled }))) {
        throw new MeasurementRuleNotFoundError(id);
      }
      await applyRules(repo, tenantId);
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

  createMeasurementRule: async ({ atomic, eventOrigin }, input: MeasurementRuleInput): Promise<{ id: string }> => {
    const tenantId = requireTenantId(eventOrigin);
    const id = uuidv7();
    return atomic(async ({ repo }) => {
      const conditions = await checkRuleInput(repo, input);
      await writeRule(() => repo.insertMeasurementRule({
        ...conditions, id, tenantId, name: input.name.trim(), type: 'openaev_scenario', capabilityId: input.capabilityId, enabled: input.enabled,
      }));
      await applyRules(repo, tenantId);
      return { id };
    });
  },

  /** The default rule keeps its name and conditions; only whether it is enabled changes. */
  updateMeasurementRule: async ({ atomic, eventOrigin }, id: string, input: MeasurementRuleInput): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      const rule = await ruleOfType(repo, id, 'openaev_scenario');
      if (rule.isDefault) {
        await repo.updateMeasurementRule(id, { enabled: input.enabled });
      } else {
        const conditions = await checkRuleInput(repo, input);
        await writeRule(() => repo.updateMeasurementRule(id, { ...conditions, name: input.name.trim(), capabilityId: input.capabilityId, enabled: input.enabled }));
      }
      await applyRules(repo, tenantId);
    });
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
      const rule = await ruleOfType(repo, id, 'misconfiguration');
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

  /** The attachments a rule made go with it; the default rules are never removed. */
  deleteMeasurementRules: async ({ atomic, eventOrigin }, ids: ReadonlyArray<string>): Promise<void> => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      await repo.deleteMeasurementRules(ids);
      await applyRules(repo, tenantId);
    });
  },
});
