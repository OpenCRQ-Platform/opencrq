import type { ScenarioEntryPath, ScenarioFraming, ScenarioProposal } from '@app/module/client';
import { DEFAULT_SCENARIO_ENTRY_PATH, DEFAULT_SCENARIO_FRAMING, SCENARIO_ENTRY_PATHS, SCENARIO_FRAMINGS } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { z } from 'zod';

export interface ScenarioEntryDraft {
  entryPath: ScenarioEntryPath,
  framing: ScenarioFraming,
  initialAccessTechniqueExternalId: string | null,
}

export const DEFAULT_SCENARIO_ENTRY: ScenarioEntryDraft = {
  entryPath: DEFAULT_SCENARIO_ENTRY_PATH,
  framing: DEFAULT_SCENARIO_FRAMING,
  initialAccessTechniqueExternalId: null,
};

export const isScenarioEntryPath = (value: string): value is ScenarioEntryPath =>
  (SCENARIO_ENTRY_PATHS as ReadonlyArray<string>).includes(value);

export const isScenarioFraming = (value: string): value is ScenarioFraming =>
  (SCENARIO_FRAMINGS as ReadonlyArray<string>).includes(value);

/** A chosen initial access is complete once it names its technique. */
export const lacksInitialAccessTechnique = (draft: ScenarioEntryDraft): boolean =>
  draft.entryPath === 'chosen_initial_access' && draft.initialAccessTechniqueExternalId === null;

/** The entry as a form holds it, a chosen initial access refused until it names its technique. */
export const scenarioEntrySchema = z.object({
  entryPath: z.enum(SCENARIO_ENTRY_PATHS),
  framing: z.enum(SCENARIO_FRAMINGS),
  initialAccessTechniqueExternalId: z.string().nullable(),
}).superRefine((draft, context) => {
  if (lacksInitialAccessTechnique(draft)) {
    context.addIssue({ code: 'custom', path: ['initialAccessTechniqueExternalId'], message: t`Select an initial access technique` });
  }
});

/**
 * The entry a save sends: only what the outcome proposes, so another outcome's scenario keeps its
 * defaults, and a technique only with the chosen initial access that asks for it.
 */
export const scenarioEntryInput = (proposals: ReadonlyArray<ScenarioProposal>, draft: ScenarioEntryDraft) => ({
  ...(proposals.includes('framing') ? { framing: draft.framing } : {}),
  ...(proposals.includes('entry_path')
    ? {
      entryPath: draft.entryPath,
      initialAccessTechniqueExternalId: draft.entryPath === 'chosen_initial_access' ? draft.initialAccessTechniqueExternalId : null,
    }
    : {}),
});
