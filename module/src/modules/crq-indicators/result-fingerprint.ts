import type {
  crqBudgetReviewAnnualLosses,
  crqBudgetReviewResults,
  crqControlWhatIfResults,
  crqCveWhatIfResults,
  crqFailingFixWhatIfResults,
  crqIndicatorGroupScores,
  crqIndicatorRunAnnualLosses,
  crqIndicatorRunEntryControls,
  crqIndicatorRunEntryTechniques,
  crqIndicatorRunReachGaps,
  crqIndicatorRuns,
  crqIndicatorRunUnplayableObstacles,
  crqPlanWhatIfResults,
  crqRetentionWhatIfResults,
  crqTechniqueWhatIfResults,
  crqTopRungWhatIfResults,
} from './schema';
import { fingerprintOf } from './run-fingerprint';

/** Every row one engine run writes, before its result fingerprint is stamped on the run. */
export interface EngineRunRows {
  /** Whether the run carries a TEF and a loss estimate, so euros. */
  readonly priced: boolean,
  readonly run: Omit<typeof crqIndicatorRuns.$inferInsert, 'resultFingerprint'>,
  readonly annualLoss: typeof crqIndicatorRunAnnualLosses.$inferInsert | null,
  readonly groupScores: ReadonlyArray<typeof crqIndicatorGroupScores.$inferInsert>,
  readonly unplayableObstacles: ReadonlyArray<typeof crqIndicatorRunUnplayableObstacles.$inferInsert>,
  readonly reachGaps: ReadonlyArray<typeof crqIndicatorRunReachGaps.$inferInsert>,
  readonly planWhatIfs: ReadonlyArray<typeof crqPlanWhatIfResults.$inferInsert>,
  readonly budgetReviewResults: ReadonlyArray<typeof crqBudgetReviewResults.$inferInsert>,
  readonly budgetReviewAnnualLosses: ReadonlyArray<typeof crqBudgetReviewAnnualLosses.$inferInsert>,
  readonly controlWhatIfs: ReadonlyArray<typeof crqControlWhatIfResults.$inferInsert>,
  readonly cveWhatIfs: ReadonlyArray<typeof crqCveWhatIfResults.$inferInsert>,
  readonly failingFixWhatIfs: ReadonlyArray<typeof crqFailingFixWhatIfResults.$inferInsert>,
  readonly topRungWhatIfs: ReadonlyArray<typeof crqTopRungWhatIfResults.$inferInsert>,
  readonly retentionWhatIfs: ReadonlyArray<typeof crqRetentionWhatIfResults.$inferInsert>,
  readonly techniqueWhatIfs: ReadonlyArray<typeof crqTechniqueWhatIfResults.$inferInsert>,
  /** Written by the ransomware engine alone. */
  readonly entryTechniques?: ReadonlyArray<typeof crqIndicatorRunEntryTechniques.$inferInsert>,
  readonly entryControls?: ReadonlyArray<typeof crqIndicatorRunEntryControls.$inferInsert>,
}

/** What says when and why the run was computed, never what it answered. */
const RUN_IDENTITY = ['id', 'jobId', 'readAt', 'inputsFingerprint', 'profile'];
const ROW_IDENTITY = ['id', 'runId'];

const without = (row: object, keys: ReadonlyArray<string>) => {
  const left = new Set(keys);
  return Object.fromEntries(Object.entries(row).filter(([key]) => !left.has(key)));
};

/**
 * A digest of what a run answers: equal digests mean a reader of either run sees the same figures.
 *
 * It covers the run's figures and provenance and the rows every profile writes, read without their
 * ids, the job, the read moment and the inputs fingerprint. An attacker's key is a fresh id per run,
 * so its rows enter by the attacker's position. A priced run's what-ifs depend on what it was booked
 * for and are read from the newest run that computed them, so they stay out; a run with no price
 * computes every family whatever it was booked for, and they are part of its answer. The retention
 * what-ifs read the baseline's own worlds, so every profile writes them. The budget
 * review rows stay out: each is read under the review version it priced.
 *
 * The app version enters too: a release may price the what-ifs and the budget review figures read
 * beside a run differently at the same headline, and only a run of the new version dates them older.
 */
export const resultFingerprintOf = (rows: EngineRunRows, appVersion: string | null): string => {
  const attackerOf = new Map(rows.groupScores.map((row, index) => [row.groupKey, index]));
  const plain = (row: object) => without(row, ROW_IDENTITY);
  return fingerprintOf({
    appVersion,
    run: without(rows.run, RUN_IDENTITY),
    annualLoss: rows.annualLoss === null ? null : plain(rows.annualLoss),
    groupScores: rows.groupScores.map((row) => without(row, [...ROW_IDENTITY, 'groupKey'])),
    unplayableObstacles: rows.unplayableObstacles.map((row) => ({ ...without(row, [...ROW_IDENTITY, 'groupKey']), attacker: attackerOf.get(row.groupKey) })),
    reachGaps: rows.reachGaps.map(plain),
    retentionWhatIfs: rows.retentionWhatIfs.map(plain),
    // The ransomware engine computes its levers and plans on every run, so they are part of its answer.
    ...(rows.entryTechniques === undefined ? {} : {
      entryTechniques: rows.entryTechniques.map(plain),
      entryControls: (rows.entryControls ?? []).map(plain),
      planWhatIfs: rows.planWhatIfs.map(plain),
      controlWhatIfs: rows.controlWhatIfs.map(plain),
    }),
    ...(rows.priced ? {} : {
      planWhatIfs: rows.planWhatIfs.map(plain),
      controlWhatIfs: rows.controlWhatIfs.map(plain),
      cveWhatIfs: rows.cveWhatIfs.map(plain),
      failingFixWhatIfs: rows.failingFixWhatIfs.map(plain),
      topRungWhatIfs: rows.topRungWhatIfs.map(plain),
      techniqueWhatIfs: rows.techniqueWhatIfs.map(plain),
    }),
  });
};
