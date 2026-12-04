import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import { formatAtMost, formatFractionAsPercent, formatSignificant } from '../../utils';

export type EntryTechniqueRow = inferRouterOutputs<TRPCRouter>['crqIndicators']['getEntryTechniqueBreakdown'][number];

export type EntryControlRow = inferRouterOutputs<TRPCRouter>['crqIndicators']['getEntryControlBreakdown'][number];

export type EntryControlSource = EntryControlRow['sources'][number];

export type EntryProvenance = { kind: 'sourced', sources: Array<EntryControlSource> } | { kind: 'estimate' };

export interface EntryProtectionControl {
  controlExternalId: string,
  /** Share of the line's drop in the entry chance this control accounts for, between 0 and 1. */
  part: number,
  provenance: EntryProvenance,
}

/** `unexposed`: nothing on the estate faces the entry. `uncovered`: exposed, and no modelled control lowers it. `before` and `after` are the chance to enter with no entry control and with every control as declared. */
export type EntryProtection =
  | { kind: 'unexposed' }
  | { kind: 'uncovered' }
  | { kind: 'protected', before: number, after: number, controls: Array<EntryProtectionControl> };

export type ChainStepKey = 'enter' | 'rights' | 'reach' | 'encrypt' | 'notContained';

export interface ChainStep {
  key: ChainStepKey,
  /** The chance, per attempt, of getting through this step once the previous ones are through. */
  pass: number,
}

export interface EntryTechniqueView extends EntryTechniqueRow {
  /** Share of the run's annual loss this technique adds; null when the run priced no loss. */
  aleShare: number | null,
  /** Chance, per attempt, of going all the way to encryption. */
  encryptChance: number,
}

/** Whether the run was computed by the ransomware engine, whose screens differ from the attack run's. */
export const isRansomwareEngineRun = (run: { engine: string } | null | undefined): boolean =>
  run?.engine === 'ransomware-v4';

/** A grouped line stores both techniques under one id, `T1190+T1133`. */
export const entryLineTechniqueIds = (techniqueExternalId: string): Array<string> =>
  techniqueExternalId.split('+');

// The containment is stored as its absolute chance per attempt, so the share of the entries it stops is its ratio to them.
const notContainedPass = (row: EntryTechniqueRow): number =>
  (row.enterMean > 0 ? 1 - row.containmentMean / row.enterMean : 0);

export const chainSteps = (row: EntryTechniqueRow): Array<ChainStep> => [
  { key: 'enter', pass: row.enterMean },
  { key: 'rights', pass: row.rightsPassMean },
  { key: 'reach', pass: row.reachPassMean },
  { key: 'encrypt', pass: row.encryptPassMean },
  { key: 'notContained', pass: notContainedPass(row) },
];

/** The rows by annual loss, largest first and unpriced last, each with its loss share and its chance to reach encryption. */
export const entryTechniqueRows = (rows: ReadonlyArray<EntryTechniqueRow>): Array<EntryTechniqueView> => {
  const total = rows.reduce((sum, row) => sum + (row.aleMean ?? 0), 0);
  return rows
    .map((row) => ({
      ...row,
      aleShare: row.aleMean === null || total <= 0 ? null : row.aleMean / total,
      encryptChance: chainSteps(row).reduce((chance, step) => chance * step.pass, 1),
    }))
    .toSorted((a, b) => (b.aleMean ?? -1) - (a.aleMean ?? -1));
};

/** Attempts per year keep two significant digits below ten, so a rare technique reads "0.045" and not "0.0"; from ten up they are whole. */
export const formatAttemptsPerYear = (attempts: number): string =>
  (attempts >= 10 ? formatAtMost(attempts, 0) : formatSignificant(attempts, 2));

/** What protects one entry line: nothing to protect when no entry control's absence lets anything in, no modelled control when exposed but none lowers the chance, else its controls by part of the drop, largest first. */
export const entryProtection = (rows: ReadonlyArray<EntryControlRow>, techniqueExternalId: string, chanceToEnter: number): EntryProtection => {
  const lineRows = rows.filter((row) => row.techniqueExternalId === techniqueExternalId);
  const [first] = lineRows;
  if (first === undefined ? chanceToEnter <= 0 : first.before <= 0) {
    return { kind: 'unexposed' };
  }
  if (first === undefined) {
    return { kind: 'uncovered' };
  }
  const drop = first.before - first.after;
  const controls = lineRows
    .filter((row) => row.share > 0)
    .toSorted((a, b) => b.share - a.share)
    .map((row): EntryProtectionControl => ({
      controlExternalId: row.controlExternalId,
      part: row.share / drop,
      provenance: row.kind === 'sourced' && row.sources.length > 0
        ? { kind: 'sourced', sources: row.sources }
        : { kind: 'estimate' },
    }));
  return drop > 0 && controls.length > 0 ? { kind: 'protected', before: first.before, after: first.after, controls } : { kind: 'uncovered' };
};

/** A part of the drop in whole percent, "<1%" for a positive one that would round to zero. */
export const formatEntryPart = (part: number): string =>
  (part > 0 && part < 0.005 ? `<${formatFractionAsPercent(0.01, 0)}` : formatFractionAsPercent(part, 0));
