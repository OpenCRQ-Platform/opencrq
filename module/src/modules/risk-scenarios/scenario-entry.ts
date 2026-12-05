import { StructuredError } from '@app/utils';
import type { ScenarioEntryPath, ScenarioFraming, ScenarioProposal } from '../attack-outcomes/data/attack-paths-data';
import { DEFAULT_SCENARIO_ENTRY_PATH, DEFAULT_SCENARIO_FRAMING } from '../attack-outcomes/data/attack-paths-data';

export interface ScenarioEntry {
  readonly entryPath: ScenarioEntryPath,
  readonly framing: ScenarioFraming,
  /** Set exactly when the entry path is `chosen_initial_access`. */
  readonly initialAccessTechniqueExternalId: string | null,
}

/** An entry path or a framing the scenario's outcome does not propose. */
export class ScenarioProposalRefusedError extends StructuredError {
  override readonly name: string = 'ScenarioProposalRefusedError';

  constructor(reason: string) {
    super(reason, { data: {} });
  }
}

/**
 * Refuses a choice away from the defaults that the outcome does not propose: the engine would never
 * read it, and the scenario would claim a framing its figures do not have.
 */
export const assertProposedEntry = (
  proposals: ReadonlyArray<ScenarioProposal>,
  entry: { entryPath?: ScenarioEntryPath, framing?: ScenarioFraming },
): void => {
  if (entry.entryPath !== undefined && entry.entryPath !== DEFAULT_SCENARIO_ENTRY_PATH && !proposals.includes('entry_path')) {
    throw new ScenarioProposalRefusedError('The attack outcome of this scenario proposes no entry path');
  }
  if (entry.framing !== undefined && entry.framing !== DEFAULT_SCENARIO_FRAMING && !proposals.includes('framing')) {
    throw new ScenarioProposalRefusedError('The attack outcome of this scenario proposes no framing');
  }
};

/** The columns an entry path writes: leaving a chosen initial access clears its technique. */
export const entryPathColumns = (
  entryPath: ScenarioEntryPath | undefined,
  initialAccessTechniqueExternalId: string | null | undefined,
): Partial<Pick<ScenarioEntry, 'entryPath' | 'initialAccessTechniqueExternalId'>> => {
  if (entryPath === undefined) {
    return {};
  }
  return {
    entryPath,
    initialAccessTechniqueExternalId: entryPath === 'chosen_initial_access' ? initialAccessTechniqueExternalId ?? null : null,
  };
};

/** Whether an update moves the scenario's entry, which reprices it. */
export const entryChanged = (before: ScenarioEntry, after: Partial<ScenarioEntry>): boolean =>
  (after.entryPath !== undefined && after.entryPath !== before.entryPath)
  || (after.framing !== undefined && after.framing !== before.framing)
  || (after.initialAccessTechniqueExternalId !== undefined && after.initialAccessTechniqueExternalId !== before.initialAccessTechniqueExternalId);
