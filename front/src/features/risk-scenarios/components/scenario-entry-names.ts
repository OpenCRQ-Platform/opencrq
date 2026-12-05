import type { ScenarioEntryPath, ScenarioFraming } from '@app/module/client';
import { t } from '@lingui/core/macro';

export const scenarioFramingNames = (): Record<ScenarioFraming, string> => ({
  full_chain: t`The full chain`,
  access_assumed: t`Access to the traffic assumed`,
});

/** The framing as the end of a scenario's default name. */
export const scenarioFramingNameSuffixes = (): Record<ScenarioFraming, string> => ({
  full_chain: t`full chain`,
  access_assumed: t`access assumed`,
});

export const scenarioEntryPathNames =(): Record<ScenarioEntryPath, string> => ({
  any_initial_access: t`Any initial access`,
  chosen_initial_access: t`A chosen initial access`,
  already_inside: t`Already inside the estate`,
  outside_perimeter: t`Outside the perimeter`,
});

/** The entry path as a reader sees it, a chosen initial access naming its technique. */
export const entryPathLabel = (
  entry: { entryPath: ScenarioEntryPath, initialAccessTechniqueExternalId: string | null },
  techniques: ReadonlyArray<{ externalId: string, name: string }> | undefined,
): string => {
  const name = scenarioEntryPathNames()[entry.entryPath];
  const externalId = entry.initialAccessTechniqueExternalId;
  if (entry.entryPath !== 'chosen_initial_access' || externalId === null) {
    return name;
  }
  const technique = techniques?.find((candidate) => candidate.externalId === externalId);
  return `${name}: ${technique === undefined ? externalId : `${technique.externalId} ${technique.name}`}`;
};
