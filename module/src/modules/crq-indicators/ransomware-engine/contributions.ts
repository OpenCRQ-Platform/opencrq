import type { EntryContribution, EntryLineId, LineEvaluation, PointEvaluation, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePoint } from './types';
import { entryCellOf } from './entry-cells';
import { evaluateAtPoint } from './evaluate';

/** The entry chance of a line, mixed over the attacker classes. */
const mixedEnter = (evaluation: PointEvaluation, technique: EntryLineId): number =>
  evaluation.classes.reduce((sum, entry) => sum + entry.share * (entry.lines.find((line) => line.technique === technique)?.enter ?? 0), 0);

const withoutControl = (point: RansomwarePoint, controlId: string): RansomwarePoint => {
  const entryStrength: Record<string, number> = {};
  for (const [key, value] of Object.entries(point.entryStrength)) {
    entryStrength[key] = key.startsWith(`${controlId}:`) ? 0 : value;
  }
  return { ...point, strength: { ...point.strength, [controlId]: 0 }, entryStrength };
};

const entryControlsOf = (lines: ReadonlyArray<LineEvaluation>): ReadonlyArray<string> =>
  lines.flatMap((line) => line.applied.filter((entry) => entry.step === 'entry').map((entry) => entry.controlId));

/**
 * What each control takes off the entry chance of each line. A control's weight is the log of the
 * drop its removal alone brings back, and the line's total drop is shared in proportion, so the
 * shares sum to the drop and do not depend on any order of the controls.
 */
export const entryContributions = (
  point: RansomwarePoint,
  inputs: RansomwareEngineInputs,
  config: RansomwareEngineConfig,
): Array<EntryContribution> => {
  const full = evaluateAtPoint(point, inputs, config);
  const techniques: Array<EntryLineId> = [];
  const actingByTechnique = new Map<EntryLineId, Set<string>>();
  for (const entry of full.classes) {
    for (const line of entry.lines) {
      if (!actingByTechnique.has(line.technique)) {
        techniques.push(line.technique);
        actingByTechnique.set(line.technique, new Set());
      }
      for (const controlId of entryControlsOf([line])) {
        actingByTechnique.get(line.technique)?.add(controlId);
      }
    }
  }
  const everyControl = [...new Set([...actingByTechnique.values()].flatMap((set) => [...set]))].sort();
  const without = new Map(everyControl.map((controlId) => [controlId, evaluateAtPoint(withoutControl(point, controlId), inputs, config)]));
  const withoutAll = evaluateAtPoint(everyControl.reduce(withoutControl, point), inputs, config);

  const contributions: Array<EntryContribution> = [];
  for (const technique of techniques) {
    const after = mixedEnter(full, technique);
    const before = mixedEnter(withoutAll, technique);
    const weights = [...(actingByTechnique.get(technique) ?? [])].sort().map((controlId) => {
      const alone = mixedEnter(without.get(controlId) ?? full, technique);
      return { controlId, weight: after > 0 && alone > after ? Math.log(alone / after) : 0 };
    });
    const total = weights.reduce((sum, entry) => sum + entry.weight, 0);
    const dropped = before - after;
    contributions.push(...weights
      .map(({ controlId, weight }) => {
        const declared = inputs.controls.find((control) => control.id === controlId)?.strengthRung ?? 'L0';
        const cell = config.departures.sourcedEntryStrength ? entryCellOf(config.constants, controlId, technique, declared) : undefined;
        return {
          technique,
          controlId,
          share: total === 0 || dropped <= 0 ? 0 : dropped * weight / total,
          before,
          after,
          sourceKey: cell?.sourceKey ?? null,
          kind: cell?.kind ?? null,
        };
      })
      .sort((left, right) => right.share - left.share || left.controlId.localeCompare(right.controlId)));
  }
  return contributions;
};
