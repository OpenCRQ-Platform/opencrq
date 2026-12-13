import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { ExpectationFunction, FindingDefinitionKind } from '../supporting-assets/constants';
import type { MappingChange, MappingChangeCause, MappingOrigin } from './constants';

/**
 * What a value does to its control or layer: a failure lowers it, an expectation whose mapping
 * measures it reads it asset by asset, and one testing a defence votes on its tested efficacy.
 */
export type MappingEffect = 'fails' | 'measures' | 'votes';

export interface MappingDefinition {
  id: string,
  kind: FindingDefinitionKind,
  namespace: string,
  identifier: string,
  code: string | null,
  name: string,
  testsTechniques: Array<string> | null,
  testsFunction: ExpectationFunction | null,
  testsFamily: string | null,
  /** The assets its findings sit on. */
  assets: number,
}

export interface MappingOriginRef {
  ruleId: string | null,
  ruleName: string | null,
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
  lastAssertedAt: Date,
}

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
  ruleId: string | null,
  ruleName: string | null,
  userName: string | null,
}

interface MappedValue {
  definitionId: string,
  capabilityId: string,
  /** Several when more than one rule asserts the value. */
  origins: Array<MappingOriginRef>,
  lastAssertedAt: Date,
  removed: boolean,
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
  controls: Array<MappedControl>,
  techniques: Array<MappedTechnique>,
  changes: Array<MappingChangeRow>,
}

const refKey = (ref: ValueRef): string => `${ref.definitionId}:${ref.capabilityId}:${ref.techniqueExternalId ?? ''}`;

const effectOf = (definition: MappingDefinition | undefined, measures: boolean): MappingEffect => {
  if (measures) {
    return 'measures';
  }
  return definition?.kind === 'expectation' && definition.testsFamily !== null ? 'votes' : 'fails';
};

/** One row per value, a value asserted by several origins included, each with its status. */
export const findingMappingOf = (input: {
  definitions: ReadonlyArray<MappingDefinition>,
  values: ReadonlyArray<ValueRow>,
  removals: ReadonlyArray<ValueRef>,
  changes: ReadonlyArray<MappingChangeRow>,
  tactics: ReadonlyArray<{ techniqueExternalId: string, tactic: string }>,
}): FindingMapping => {
  const definitionById = new Map(input.definitions.map((definition) => [definition.id, definition]));
  const removed = new Set(input.removals.map(refKey));
  const tacticsOf = Map.groupBy(input.tactics, (row) => row.techniqueExternalId);
  const grouped = Map.groupBy(input.values, (value) => `${refKey(value)}:${value.function ?? ''}`);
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
      origins: rows.map(({ ruleId, ruleName }) => ({ ruleId, ruleName })),
      lastAssertedAt: new Date(Math.max(...rows.map((row) => row.lastAssertedAt.getTime()))),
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
        effect: effectOf(definitionById.get(first.definitionId), measures),
        reach: measures ? Math.max(...rows.flatMap((row) => (row.reach === null ? [] : [row.reach]))) : null,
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
  return { definitions: [...input.definitions], controls, techniques, changes: [...input.changes] };
};
