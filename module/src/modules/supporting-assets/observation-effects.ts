import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { MappingRuleMode } from '../control-points/constants';
import type { TechniqueRole } from './constants';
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

/** One row of `asset_evidence_source_techniques`: a technique the observation names and the role it takes. */
export interface ObservationTechniqueRow {
  techniqueExternalId: string,
  role: TechniqueRole,
}

/** One row of `asset_evidence_source_standards`: a recommendation of a standard a check covers. */
export interface ObservationStandardRow {
  name: string,
  standardId: string,
  version: string | null,
}

/** The standards a check's message says it covers, each named once. */
export const observationStandardsOf = (message: ValidObservationMessage): Array<ObservationStandardRow> => [
  ...new Map((message.compliance?.standards ?? []).map(({ name, id, version }) => {
    const row = { name, standardId: id, version: version ?? null };
    return [JSON.stringify([row.name, row.standardId, row.version]), row] as const;
  })).values(),
];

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

interface DegradedCell {
  control: string,
  function: CatalogueEdgeFunction | null,
  technique: string | null,
}

/**
 * The cells a message says a defect or a failure weakens, from `degrades` and from the controls of
 * the shape it replaces. A function without a technique has no row to hold it, so the cell weakens
 * its control whole.
 */
const degradedCellsOf = (message: ValidObservationMessage): Array<DegradedCell> => {
  const effects = message.effects;
  return [
    ...(effects?.degrades ?? []).map((cell) => ({ control: cell.control, function: cell.function ?? null, technique: cell.technique ?? null })),
    ...(effects?.controls ?? []).flatMap((control) => [
      { control: control.id, function: null, technique: null },
      ...(control.techniques ?? []).map((technique) => ({ control: control.id, function: technique.function, technique: technique.id })),
    ]),
  ];
};

/**
 * The controls a test says a pass credits, each with what one pass proves of its asset: a check's
 * `compliance.controls`, at a reach of 1 when it names none, and a test's controls in the shape they
 * replace.
 */
const checkedControlsOf = (message: ValidObservationMessage): Array<{ control: string, reach: number }> => [
  ...(message.compliance?.controls ?? []).map(({ control, reach }) => ({ control, reach: reach ?? 1 })),
  ...(isTestFindingKind(message.kind) ? message.effects?.controls ?? [] : [])
    .flatMap((control) => (control.measures === undefined ? [] : [{ control: control.id, reach: control.measures.reach }])),
];

/** The catalogue ids a message's `effects` and `compliance` name, to resolve in one read per batch. */
export const effectIdsOf = (message: ValidObservationMessage): { controls: Array<string>, techniques: Array<string> } => {
  const cells = degradedCellsOf(message);
  return {
    controls: [
      ...cells.map((cell) => cell.control),
      ...(message.test?.control ? [message.test.control] : []),
      ...checkedControlsOf(message).map(({ control }) => control),
    ],
    techniques: [
      ...cells.flatMap((cell) => (cell.technique === null ? [] : [cell.technique])),
      ...(message.effects?.techniques ?? []).map((technique) => technique.id),
    ],
  };
};

const rowKey = (row: Pick<ObservationEffectRow, 'capabilityId' | 'techniqueExternalId' | 'function'>): string =>
  `${row.capabilityId}:${row.techniqueExternalId ?? ''}:${row.function ?? ''}`;

const mergedControlRow = (held: ObservationEffectRow | undefined, own: ObservationEffectRow): ObservationEffectRow => (held === undefined ? own : {
  ...held,
  measures: held.measures || own.measures,
  reach: held.reach === null || own.reach === null ? held.reach ?? own.reach : Math.min(held.reach, own.reach),
});

/**
 * The rows a message's `effects` writes on its observation, and what it named that is written nowhere.
 * A cell writes its control's row and, when it names a technique, the technique's row under it. A
 * reach measures only on a test. A control named twice is one row, measuring if either says so, at
 * the lowest reach.
 */
export const observationEffectsOf = (
  message: ValidObservationMessage,
  catalogue: EffectsCatalogue,
): { rows: Array<ObservationEffectRow>, techniques: Array<ObservationTechniqueRow>, ignored: IgnoredEffects } => {
  const rows = new Map<string, ObservationEffectRow>();
  const ignored: IgnoredEffects = { controls: [], techniques: [] };
  const capabilityOf = (control: string): string | undefined => {
    const capabilityId = catalogue.capabilityIdByExternalId.get(control);
    if (capabilityId === undefined && !ignored.controls.includes(control)) {
      ignored.controls.push(control);
    }
    return capabilityId;
  };
  // An attack votes on the control its cell tests with no rule naming it.
  const testedCapabilityId = message.kind === 'attack_simulation' && message.test?.control
    ? catalogue.capabilityIdByExternalId.get(message.test.control)
    : undefined;
  if (testedCapabilityId !== undefined) {
    const own: ObservationEffectRow = { capabilityId: testedCapabilityId, techniqueExternalId: null, function: null, measures: false, reach: null };
    rows.set(rowKey(own), own);
  }
  for (const { control, reach } of checkedControlsOf(message)) {
    const capabilityId = capabilityOf(control);
    if (capabilityId !== undefined) {
      const own: ObservationEffectRow = { capabilityId, techniqueExternalId: null, function: null, measures: true, reach };
      rows.set(rowKey(own), mergedControlRow(rows.get(rowKey(own)), own));
    }
  }
  for (const cell of degradedCellsOf(message)) {
    const capabilityId = capabilityOf(cell.control);
    if (capabilityId === undefined) {
      continue;
    }
    const own: ObservationEffectRow = { capabilityId, techniqueExternalId: null, function: null, measures: false, reach: null };
    rows.set(rowKey(own), mergedControlRow(rows.get(rowKey(own)), own));
    if (cell.technique === null || cell.function === null) {
      continue;
    }
    if (!catalogue.knownTechniques.has(cell.technique)) {
      ignored.techniques.push(cell.technique);
      continue;
    }
    const row: ObservationEffectRow = { capabilityId, techniqueExternalId: cell.technique, function: cell.function, measures: false, reach: null };
    rows.set(rowKey(row), row);
  }
  const techniques = new Map<string, ObservationTechniqueRow>();
  for (const technique of message.effects?.techniques ?? []) {
    if (!catalogue.knownTechniques.has(technique.id)) {
      ignored.techniques.push(technique.id);
      continue;
    }
    techniques.set(`${technique.id}:${technique.role}`, { techniqueExternalId: technique.id, role: technique.role });
  }
  return { rows: [...rows.values()], techniques: [...techniques.values()], ignored };
};

export const hasIgnoredEffects = (ignored: IgnoredEffects): boolean => ignored.controls.length > 0 || ignored.techniques.length > 0;
