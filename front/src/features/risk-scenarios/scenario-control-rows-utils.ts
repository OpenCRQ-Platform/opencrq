import type {
  CoverageBucket, CrqControlWhatIfDimension, CrqControlWhatIfKind, CrqControlWhatIfZeroReason, StrengthRung,
} from '@app/module/client';
import type { NamedRungs } from '../controls/capability/utils/named-rungs-utils';

export interface LeverStep {
  dimension: CrqControlWhatIfDimension,
  currentStrength: StrengthRung,
  upgradedStrength: StrengthRung,
  currentCoverage: CoverageBucket,
  upgradedCoverage: CoverageBucket,
}

/** One lever of one control, as the run priced it: the mean delta ALE and its spread over the worlds. */
export interface WhatIfEntry extends LeverStep {
  controlKind: CrqControlWhatIfKind,
  aleReductionMean: number | null,
  aleReductionP10: number | null,
  aleReductionP90: number | null,
  zeroReason: CrqControlWhatIfZeroReason | null,
}

/** A lever only a measured control has: its step reads the control's posture, the move itself is named here. */
export type MeasuredMove = { kind: 'fix-failing', failingAssets: number } | { kind: 'top-rung' };

export interface TopControlToImprove extends LeverStep {
  controlId: string,
  externalId: string,
  name: string,
  controlKind: CrqControlWhatIfKind,
  aleReduction: number,
  measured?: MeasuredMove,
  /** A layer's own level names. */
  named?: NamedRungs | null,
}

/** The priced levers of one measured control, with its posture on the scenario's scope, each null when it is not worth anything. */
export interface MeasuredLeverGains {
  controlId: string,
  externalId: string,
  name: string,
  named: NamedRungs | null,
  strengthRung: StrengthRung,
  coverageBucket: CoverageBucket,
  fixFailing: { failingAssets: number, mean: number } | null,
  topRung: { currentStrength: StrengthRung, upgradedStrength: StrengthRung, mean: number } | null,
}

export interface ScenarioControlPosture {
  id: string,
  strengthRung: StrengthRung,
  coverageBucket: CoverageBucket,
}

/** Deploy first, then the two axes: the order every table and card reads. */
const DIMENSION_ORDER: Record<CrqControlWhatIfDimension, number> = { deploy: 0, strength: 1, coverage: 2 };

/**
 * Groups the run's what-if rows by control, keeping only the controls the caller knows, in the
 * shared dimension order. `hasWhatIfData` is true once one row carries a priced delta: a run
 * without TEF or loss estimates writes rows with no euro on them.
 */
export const groupWhatIfByControl = (
  rows: ReadonlyArray<WhatIfEntry & { controlId: string }>,
  knownControlIds: ReadonlySet<string>,
): { whatIfByControl: Map<string, Array<WhatIfEntry>>, hasWhatIfData: boolean } => {
  const whatIfByControl = new Map<string, Array<WhatIfEntry>>();
  let hasWhatIfData = false;
  for (const row of rows) {
    if (!knownControlIds.has(row.controlId)) {
      continue;
    }
    if (row.aleReductionMean !== null) {
      hasWhatIfData = true;
    }
    const { controlId, ...entry } = row;
    const held = whatIfByControl.get(controlId);
    if (held) {
      held.push(entry);
    } else {
      whatIfByControl.set(controlId, [entry]);
    }
  }
  for (const entries of whatIfByControl.values()) {
    entries.sort((a, b) => DIMENSION_ORDER[a.dimension] - DIMENSION_ORDER[b.dimension]);
  }
  return { whatIfByControl, hasWhatIfData };
};

/** The best priced lever of a control, zero when none is priced or none reduces anything. */
export const bestAleReduction = (entries: ReadonlyArray<WhatIfEntry> | undefined): number =>
  Math.max(0, ...(entries ?? []).map((entry) => entry.aleReductionMean ?? 0));

/** One row of the Controls tab: a control, once per move the run priced for it. */
export interface ControlMoveRow<Control extends { id: string }> {
  /** Unique per row: `<controlId>` alone, or `<controlId>-<dimension>-<strength>-<coverage>` when it carries a move. */
  id: string,
  control: Control,
  suggestion: WhatIfEntry | null,
}

/**
 * The Controls tab's rows in its order: every priced move by its gain, largest first, the moves with
 * no gain last, a control with no priced move listed once so the inventory stays complete. Before any
 * run priced a move, the controls in their own order.
 */
export const rankControlMoves = <Control extends { id: string }>(
  controls: ReadonlyArray<Control>,
  whatIfByControl: ReadonlyMap<string, ReadonlyArray<WhatIfEntry>>,
  hasWhatIfData: boolean,
): Array<ControlMoveRow<Control>> => {
  if (!hasWhatIfData) {
    return controls.map((control) => ({ id: control.id, control, suggestion: null }));
  }
  return controls
    .flatMap((control): Array<ControlMoveRow<Control>> => {
      const entries = whatIfByControl.get(control.id) ?? [];
      return entries.length === 0
        ? [{ id: control.id, control, suggestion: null }]
        : entries.map((suggestion) => ({
          id: `${control.id}-${suggestion.dimension}-${suggestion.upgradedStrength}-${suggestion.upgradedCoverage}`,
          control,
          suggestion,
        }));
    })
    .sort((a, b) => {
      const gainA = a.suggestion?.aleReductionMean ?? null;
      const gainB = b.suggestion?.aleReductionMean ?? null;
      if (gainA === null) {
        return gainB === null ? 0 : 1;
      }
      if (gainB === null) {
        return -1;
      }
      return gainB - gainA;
    });
};

/** The first row of `rankControlMoves` whose move lowers the loss, null when none does. */
export const firstGainingMove = <Control extends { id: string }>(
  rows: ReadonlyArray<ControlMoveRow<Control>>,
): { control: Control, aleReduction: number } | null => {
  for (const { control, suggestion } of rows) {
    const gain = suggestion?.aleReductionMean ?? null;
    if (gain !== null && gain > 0) {
      return { control, aleReduction: gain };
    }
  }
  return null;
};

/**
 * A what-if is stale once a control's declared state moved since the run priced it: the rows
 * still describe the move from the old state.
 */
export const isWhatIfStale = (
  controls: ReadonlyArray<ScenarioControlPosture>,
  whatIfByControl: ReadonlyMap<string, ReadonlyArray<WhatIfEntry>>,
): boolean => controls.some((control) =>
  whatIfByControl.get(control.id)?.some((entry) =>
    entry.currentStrength !== control.strengthRung
    || entry.currentCoverage !== control.coverageBucket) === true);

export const isControlAtMaximum = (control: ScenarioControlPosture): boolean =>
  control.strengthRung === 'L3'
  && control.coverageBucket === 'L3';

/** Read from the stored step, since a lever with no gain for another reason carries that reason instead of `already-maximal`. */
export const isMaximalStep = (step: LeverStep): boolean => {
  switch (step.dimension) {
    case 'strength':
      return step.currentStrength === step.upgradedStrength;
    case 'coverage':
      return step.currentCoverage === step.upgradedCoverage;
    case 'deploy':
      return false;
  }
};

/**
 * The measured levers that reduce the loss, as top controls. The top rung reads as a strength step,
 * fixing every failing asset as the control held at its posture, the move naming what changes. The
 * control is read from the lever, never from the scenario's control list, which leaves out a control
 * acting on no technique the way the post-quantum one does.
 */
export const measuredTopControls = (levers: ReadonlyArray<MeasuredLeverGains>): Array<TopControlToImprove> =>
  levers.flatMap(({ controlId, externalId, name, named, strengthRung, coverageBucket, fixFailing, topRung }) => {
    const held = {
      controlId,
      externalId,
      name,
      named,
      controlKind: 'capability' as const,
      currentCoverage: coverageBucket,
      upgradedCoverage: coverageBucket,
    };
    return [
      ...(fixFailing === null || fixFailing.mean <= 0 ? [] : [{
        ...held,
        dimension: 'coverage' as const,
        currentStrength: strengthRung,
        upgradedStrength: strengthRung,
        aleReduction: fixFailing.mean,
        measured: { kind: 'fix-failing' as const, failingAssets: fixFailing.failingAssets },
      }]),
      ...(topRung === null || topRung.mean <= 0 ? [] : [{
        ...held,
        dimension: 'strength' as const,
        currentStrength: topRung.currentStrength,
        upgradedStrength: topRung.upgradedStrength,
        aleReduction: topRung.mean,
        measured: { kind: 'top-rung' as const },
      }]),
    ];
  });

export type TopRungLever =
  | { state: 'amount', currentStrength: StrengthRung, upgradedStrength: StrengthRung, mean: number, p10: number | null, p90: number | null }
  | { state: 'zero', currentStrength: StrengthRung, upgradedStrength: StrengthRung }
  | { state: 'not-offered' | 'no-ale' | 'not-computed' };

/**
 * A measured control's posture moves: the run's one-notch steps, then the move to the top rung,
 * which a strength step making the very same move already stands for.
 */
export const measuredPostureSteps = (
  steps: ReadonlyArray<WhatIfEntry>,
  topRung: TopRungLever | undefined,
  coverageBucket: CoverageBucket,
): Array<WhatIfEntry> => {
  if (topRung === undefined || (topRung.state !== 'amount' && topRung.state !== 'zero')) {
    return [...steps];
  }
  const { currentStrength, upgradedStrength } = topRung;
  if (steps.some((step) => step.dimension === 'strength' && step.currentStrength === currentStrength && step.upgradedStrength === upgradedStrength)) {
    return [...steps];
  }
  return [...steps, {
    dimension: 'strength',
    controlKind: 'capability',
    currentStrength,
    upgradedStrength,
    currentCoverage: coverageBucket,
    upgradedCoverage: coverageBucket,
    aleReductionMean: topRung.state === 'amount' ? topRung.mean : 0,
    aleReductionP10: topRung.state === 'amount' ? topRung.p10 : null,
    aleReductionP90: topRung.state === 'amount' ? topRung.p90 : null,
    zeroReason: null,
  }];
};

const sameStrengthStep = (one: TopControlToImprove, other: TopControlToImprove): boolean =>
  one.controlId === other.controlId
  && one.dimension === 'strength' && other.dimension === 'strength'
  && one.currentStrength === other.currentStrength && one.upgradedStrength === other.upgradedStrength;

/**
 * One entry per priced lever that reduces the loss, best first, capped. A measured lever joins them,
 * and a strength lever making the very step of a top rung lever gives way to it.
 */
export const selectTopControls = (
  whatIfByControl: ReadonlyMap<string, ReadonlyArray<WhatIfEntry>>,
  controlById: ReadonlyMap<string, { externalId: string, name: string, named?: NamedRungs | null }>,
  limit: number,
  measured: ReadonlyArray<TopControlToImprove> = [],
): Array<TopControlToImprove> => [...whatIfByControl.entries()]
  .flatMap(([controlId, entries]) => entries
    .filter((entry) => entry.aleReductionMean !== null && entry.aleReductionMean > 0 && controlById.has(controlId))
    .map((entry): TopControlToImprove => ({
      controlId,
      externalId: controlById.get(controlId)!.externalId,
      name: controlById.get(controlId)!.name,
      named: controlById.get(controlId)!.named ?? null,
      controlKind: entry.controlKind,
      dimension: entry.dimension,
      currentStrength: entry.currentStrength,
      upgradedStrength: entry.upgradedStrength,
      currentCoverage: entry.currentCoverage,
      upgradedCoverage: entry.upgradedCoverage,
      aleReduction: entry.aleReductionMean!,
    })))
  .filter((entry) => !measured.some((lever) => lever.measured?.kind === 'top-rung' && sameStrengthStep(lever, entry)))
  .concat(measured)
  .sort((a, b) => b.aleReduction - a.aleReduction)
  .slice(0, limit);
