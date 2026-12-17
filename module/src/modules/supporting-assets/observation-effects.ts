import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { MappingRuleMode } from '../control-points/constants';
import type { IgnoredEffects, ValidObservationMessage } from './observation-message';
import { isTestFindingKind } from './constants';

/** One row of `asset_evidence_source_effects`: a control or layer, or one technique opened through it. */
export interface ObservationEffectRow {
  capabilityId: string,
  techniqueExternalId: string | null,
  function: CatalogueEdgeFunction | null,
  measures: boolean,
  reach: number | null,
}

/** What one enabled mapping rule adds to a message, under the rule's id, name and mode as they stand. */
export interface ObservationRuleEffectRow extends ObservationEffectRow {
  ruleId: string,
  ruleName: string,
  ruleMode: MappingRuleMode,
}

export interface EffectsCatalogue {
  capabilityIdByExternalId: ReadonlyMap<string, string>,
  knownTechniques: ReadonlySet<string>,
}

/** The catalogue ids a message's `effects` names, to resolve in one read per batch. */
export const effectIdsOf = (message: ValidObservationMessage): { controls: Array<string>, techniques: Array<string> } => {
  const controls = message.effects?.controls ?? [];
  return {
    controls: controls.map((control) => control.id),
    techniques: controls.flatMap((control) => (control.techniques ?? []).map((technique) => technique.id)),
  };
};

const rowKey = (row: Pick<ObservationEffectRow, 'capabilityId' | 'techniqueExternalId' | 'function'>): string =>
  `${row.capabilityId}:${row.techniqueExternalId ?? ''}:${row.function ?? ''}`;

/**
 * The rows a message's `effects` writes on its observation, and what it named that is written nowhere.
 * A pass measures only on an expectation. A control named twice is one row, measuring if either says
 * so, at the lowest reach.
 */
export const observationEffectsOf = (
  message: ValidObservationMessage,
  catalogue: EffectsCatalogue,
): { rows: Array<ObservationEffectRow>, ignored: IgnoredEffects } => {
  const rows = new Map<string, ObservationEffectRow>();
  const ignored: IgnoredEffects = { controls: [], techniques: [] };
  for (const control of message.effects?.controls ?? []) {
    const capabilityId = catalogue.capabilityIdByExternalId.get(control.id);
    if (capabilityId === undefined) {
      ignored.controls.push(control.id);
      continue;
    }
    const reach = isTestFindingKind(message.kind) ? control.measures?.reach ?? null : null;
    const own: ObservationEffectRow = { capabilityId, techniqueExternalId: null, function: null, measures: reach !== null, reach };
    const held = rows.get(rowKey(own));
    rows.set(rowKey(own), held === undefined ? own : {
      ...held,
      measures: held.measures || own.measures,
      reach: held.reach === null || own.reach === null ? held.reach ?? own.reach : Math.min(held.reach, own.reach),
    });
    for (const technique of control.techniques ?? []) {
      if (!catalogue.knownTechniques.has(technique.id)) {
        ignored.techniques.push(technique.id);
        continue;
      }
      const row: ObservationEffectRow = { capabilityId, techniqueExternalId: technique.id, function: technique.function, measures: false, reach: null };
      rows.set(rowKey(row), row);
    }
  }
  ignored.techniques.push(...(message.effects?.techniques ?? []).map((technique) => technique.id));
  return { rows: [...rows.values()], ignored };
};

export const hasIgnoredEffects = (ignored: IgnoredEffects): boolean => ignored.controls.length > 0 || ignored.techniques.length > 0;
