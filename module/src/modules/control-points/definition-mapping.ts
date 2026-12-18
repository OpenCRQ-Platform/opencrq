import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { ExpectationFunction, FindingDefinitionKind, ObservationSource } from '../supporting-assets/constants';
import type { MappingChange, MappingChangeCause, MappingOrigin, MappingRuleMode } from './constants';

/**
 * What a value does to its control or layer: a failure lowers it, a test whose mapping
 * measures it reads it asset by asset, and one testing a defence votes on its tested efficacy.
 */
export type MappingEffect = 'fails' | 'measures' | 'votes';

export interface MappingDefinition {
  id: string,
  kind: FindingDefinitionKind,
  identifier: string,
  code: string | null,
  name: string,
  testsTechniques: Array<string> | null,
  testsFunction: ExpectationFunction | null,
  testsFamily: string | null,
  /** The control an attack's cell tests, null on any other kind. */
  attackCapabilityId: string | null,
  /** The assets its findings sit on. */
  assets: number,
}

/**
 * A rule, by its id and mode while it exists and the name it had when an observation carrying the
 * value last entered, or a source type, whose connections assert as one.
 */
export interface MappingOriginRef {
  kind: MappingOrigin,
  ruleId: string | null,
  ruleName: string | null,
  ruleMode: MappingRuleMode | null,
  source: ObservationSource | null,
}

interface ValueRow {
  definitionId: string,
  capabilityId: string,
  capabilityExternalId: string,
  capabilityName: string,
  layerOf: string | null,
  techniqueExternalId: string | null,
  techniqueName: string | null,
  function: CatalogueEdgeFunction | null,
  measures: boolean,
  reach: number | null,
  origin: MappingOrigin,
  ruleId: string | null,
  ruleName: string | null,
  ruleMode: MappingRuleMode | null,
  source: ObservationSource | null,
  lastAssertedAt: Date,
}

/** What an open observation asserts while the `replace` rule it entered under keeps it out of the mapping. */
type SourceValueRow = Omit<ValueRow, 'origin' | 'ruleId' | 'ruleName' | 'ruleMode' | 'lastAssertedAt'> & { lastAssertedAt: Date | null };

interface ValueRef {
  definitionId: string,
  capabilityId: string,
  techniqueExternalId: string | null,
}

export interface MappingChangeRow {
  id: string,
  definitionId: string,
  createdAt: Date,
  change: MappingChange,
  capabilityExternalId: string,
  techniqueExternalId: string | null,
  cause: MappingChangeCause,
  origin: MappingOrigin | null,
  ruleId: string | null,
  ruleName: string | null,
  source: ObservationSource | null,
  userName: string | null,
}

interface MappedValue {
  definitionId: string,
  capabilityId: string,
  /** Several when more than one rule or source asserts the value. */
  origins: Array<MappingOriginRef>,
  lastAssertedAt: Date,
  removed: boolean,
  /** Asserted by an observation a `replace` rule entered on, so it counts for nothing. */
  replaced: boolean,
}

export interface MappedControl extends MappedValue {
  externalId: string,
  name: string,
  /** The control a mapped layer belongs to, null on a control. */
  layerOf: string | null,
  effect: MappingEffect,
  /** The share of the asset a pass speaks for, set only where the expectation measures. */
  reach: number | null,
}

export interface MappedTechnique extends MappedValue {
  throughExternalId: string,
  techniqueExternalId: string,
  name: string | null,
  tactics: Array<string>,
  function: CatalogueEdgeFunction | null,
  /** Removed because its control or layer is, rather than on its own. */
  removedWithControl: boolean,
}

export interface FindingMapping {
  definitions: Array<MappingDefinition>,
  /** The `replace` rules an open observation of one of the definitions entered under. */
  replacedBy: Array<{ ruleId: string | null, ruleName: string }>,
  controls: Array<MappedControl>,
  techniques: Array<MappedTechnique>,
  changes: Array<MappingChangeRow>,
}

const refKey = (ref: ValueRef): string => `${ref.definitionId}:${ref.capabilityId}:${ref.techniqueExternalId ?? ''}`;

/** Among the origins that measure, a rule's reach wins over a source's, and the lowest wins among either. */
const reachOf = (rows: ReadonlyArray<ValueRow>): number | null => {
  const measuring = rows.filter((row) => row.measures && row.reach !== null);
  const ruled = measuring.filter((row) => row.origin === 'rule');
  const reaches = (ruled.length > 0 ? ruled : measuring).flatMap((row) => (row.reach === null ? [] : [row.reach]));
  return reaches.length === 0 ? null : Math.min(...reaches);
};

/** An attack votes on the control its cell tests and on those a rule files it under; what else it names fails like a defect. */
const effectOf = (definition: MappingDefinition | undefined, rows: ReadonlyArray<Pick<ValueRow, 'capabilityId' | 'origin' | 'measures'>>): MappingEffect => {
  if (rows.some((row) => row.measures)) {
    return 'measures';
  }
  const votes = definition?.kind === 'attack_simulation'
    && rows.some((row) => row.capabilityId === definition.attackCapabilityId || row.origin === 'rule');
  return votes ? 'votes' : 'fails';
};

/**
 * One entry per rule: a live rule by its group id, whatever control rows it entered under. A row
 * deleted since, its rule's or one an edit dropped, is known by its name only and folds into a live
 * rule of that name.
 */
const replacingRulesOf = (replacing: ReadonlyArray<{ ruleId: string | null, ruleName: string }>): Array<{ ruleId: string | null, ruleName: string }> => {
  const live = new Map(replacing.flatMap(({ ruleId, ruleName }) => (ruleId === null ? [] : [[ruleId, { ruleId, ruleName }] as const])));
  const liveNames = new Set([...live.values()].map((rule) => rule.ruleName));
  const gone = new Map(replacing
    .filter(({ ruleId, ruleName }) => ruleId === null && !liveNames.has(ruleName))
    .map(({ ruleName }) => [ruleName, { ruleId: null, ruleName }] as const));
  return [...live.values(), ...gone.values()].sort((a, b) => a.ruleName.localeCompare(b.ruleName));
};

export const findingMappingOf = (input: {
  definitions: ReadonlyArray<MappingDefinition>,
  /** One row per definition and `replace` rule an open observation of it entered under. */
  replacing: ReadonlyArray<{ definitionId: string, ruleId: string | null, ruleName: string }>,
  values: ReadonlyArray<ValueRow>,
  /** What the open observations a `replace` rule entered on assert. */
  sourceValues: ReadonlyArray<SourceValueRow>,
  removals: ReadonlyArray<ValueRef>,
  changes: ReadonlyArray<MappingChangeRow>,
  tactics: ReadonlyArray<{ techniqueExternalId: string, tactic: string }>,
}): FindingMapping => {
  const definitionById = new Map(input.definitions.map((definition) => [definition.id, definition]));
  const removed = new Set(input.removals.map(refKey));
  const tacticsOf = Map.groupBy(input.tactics, (row) => row.techniqueExternalId);
  const replacingDefinitions = new Set(input.replacing.map((row) => row.definitionId));
  const replacedBy = replacingRulesOf(input.replacing);
  const replacedRows = input.sourceValues
    .filter((value) => replacingDefinitions.has(value.definitionId))
    .map((value): ValueRow & { replaced: boolean } => ({
      ...value,
      origin: 'source',
      ruleId: null,
      ruleName: null,
      ruleMode: null,
      lastAssertedAt: value.lastAssertedAt ?? new Date(0),
      replaced: true,
    }));
  const rowsOf = [...input.values.map((value) => ({ ...value, replaced: false })), ...replacedRows];
  const grouped = Map.groupBy(rowsOf, (value) => `${refKey(value)}:${value.function ?? ''}:${value.replaced ? 'replaced' : ''}`);
  const controls: Array<MappedControl> = [];
  const techniques: Array<MappedTechnique> = [];
  for (const rows of grouped.values()) {
    const [first] = rows;
    if (first === undefined) {
      continue;
    }
    const base = {
      definitionId: first.definitionId,
      capabilityId: first.capabilityId,
      origins: rows.map(({ origin, ruleId, ruleName, ruleMode, source }) => ({ kind: origin, ruleId, ruleName, ruleMode, source })),
      lastAssertedAt: new Date(Math.max(...rows.map((row) => row.lastAssertedAt.getTime()))),
      replaced: first.replaced,
    };
    const controlRemoved = removed.has(refKey({ ...first, techniqueExternalId: null }));
    if (first.techniqueExternalId === null) {
      const measures = rows.some((row) => row.measures);
      controls.push({
        ...base,
        removed: controlRemoved,
        externalId: first.capabilityExternalId,
        name: first.capabilityName,
        layerOf: first.layerOf,
        effect: effectOf(definitionById.get(first.definitionId), rows),
        reach: measures ? reachOf(rows) : null,
      });
    } else {
      const ownRemoval = removed.has(refKey(first));
      techniques.push({
        ...base,
        removed: ownRemoval || controlRemoved,
        removedWithControl: controlRemoved && !ownRemoval,
        throughExternalId: first.capabilityExternalId,
        techniqueExternalId: first.techniqueExternalId,
        name: first.techniqueName,
        tactics: (tacticsOf.get(first.techniqueExternalId) ?? []).map((row) => row.tactic),
        function: first.function,
      });
    }
  }
  return { definitions: [...input.definitions], replacedBy, controls, techniques, changes: [...input.changes] };
};
