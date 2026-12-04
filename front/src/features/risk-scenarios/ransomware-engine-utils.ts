import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import { formatAtMost, formatSignificant } from '../../utils';

export type EntryTechniqueRow = inferRouterOutputs<TRPCRouter>['crqIndicators']['getEntryTechniqueBreakdown'][number];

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
