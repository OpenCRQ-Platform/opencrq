import type { ScenarioProposal } from '@app/module/client';
import { RadioGroup, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { ScenarioEntryDraft } from '../scenario-entry-utils';
import { RadioCard, SingleSelectField } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { DEFAULT_SCENARIO_ENTRY, isScenarioEntryPath, isScenarioFraming, lacksInitialAccessTechnique } from '../scenario-entry-utils';
import { scenarioEntryPathNames, scenarioFramingNames } from './scenario-entry-names';

interface ScenarioEntryFieldsProps {
  /** What the scenario's outcome proposes; a choice it does not propose is not asked. */
  proposals: ReadonlyArray<ScenarioProposal>,
  value: ScenarioEntryDraft,
  onChange: (next: ScenarioEntryDraft) => void,
  techniqueError?: string,
}

export const ScenarioEntryFields: FunctionComponent<ScenarioEntryFieldsProps> = ({ proposals, value, onChange, techniqueError }) => {
  const trpc = useTRPC();
  const asksEntryPath = proposals.includes('entry_path');
  const { data: techniques } = useQuery(trpc.riskScenarios.getEntryInitialAccessTechniques.queryOptions(
    undefined,
    { enabled: asksEntryPath && value.entryPath === 'chosen_initial_access' },
  ));
  const entryPathUnused = proposals.includes('framing') && value.framing === 'access_assumed';
  const framingNames = scenarioFramingNames();
  const entryPathNames = scenarioEntryPathNames();

  return (
    <div className="flex flex-col gap-6">
      {proposals.includes('framing') && (
        <div className="flex flex-col gap-3">
          <Text as="span" variant="title-xs">{t`Framing`}</Text>
          <RadioGroup
            value={value.framing}
            onValueChange={(next) => {
              if (isScenarioFraming(next)) {
                // A chosen initial access left without its technique would block the save behind a field the framing hides.
                const leavesIncompleteEntry = next === 'access_assumed' && lacksInitialAccessTechnique(value);
                onChange({ ...value, framing: next, ...(leavesIncompleteEntry ? { entryPath: DEFAULT_SCENARIO_ENTRY.entryPath } : {}) });
              }
            }}
            aria-label={t`Framing`}
            className="flex flex-col gap-3"
          >
            <RadioCard
              value="full_chain"
              title={framingNames.full_chain}
              description={t`Answers “how likely is an adversary to capture our traffic, then decrypt it?”. The capture of the traffic is attacked like any step, then the data is decrypted later.`}
            />
            <RadioCard
              value="access_assumed"
              title={framingNames.access_assumed}
              description={t`Answers “if our traffic is recorded, what is exposed?”. The capture is taken as given, whatever the entry path, and only the decrypt-later step plays. The threat event frequency starts from the suggested one and is yours to set.`}
            />
          </RadioGroup>
        </div>
      )}
      {asksEntryPath && (
        <div className="flex flex-col gap-3">
          <Text as="span" variant="title-xs">{t`Entry path`}</Text>
          {entryPathUnused && (
            <Text variant="content-compact" className="text-default-secondary">
              {t`Not used with the access to the traffic assumed: the capture is given whatever the entry path. It applies again if you choose the full chain.`}
            </Text>
          )}
          <RadioGroup
            value={value.entryPath}
            onValueChange={(next) => {
              if (isScenarioEntryPath(next)) {
                onChange({ ...value, entryPath: next });
              }
            }}
            aria-label={t`Entry path`}
            disabled={entryPathUnused}
            className="flex flex-col gap-3"
          >
            <RadioCard
              value="any_initial_access"
              title={entryPathNames.any_initial_access}
              disabled={entryPathUnused}
              description={t`The attack starts through whichever initial access the threat actors use.`}
            />
            <RadioCard
              value="chosen_initial_access"
              title={entryPathNames.chosen_initial_access}
              disabled={entryPathUnused}
              description={t`The attack starts through the one initial access technique you choose.`}
            />
            <RadioCard
              value="already_inside"
              title={entryPathNames.already_inside}
              disabled={entryPathUnused}
              description={t`The attacker starts from a foothold in the estate.`}
            />
            <RadioCard
              value="outside_perimeter"
              title={entryPathNames.outside_perimeter}
              disabled={entryPathUnused}
              description={t`The traffic is recorded on its way, outside the estate, where none of its controls applies.`}
            />
          </RadioGroup>
          {value.entryPath === 'chosen_initial_access' && !entryPathUnused && (
            <div className="max-w-lg">
              <SingleSelectField
                label={t`Initial access technique`}
                required
                clearable={false}
                options={(techniques ?? []).map((technique) => ({ value: technique.externalId, label: `${technique.externalId} ${technique.name}` }))}
                value={value.initialAccessTechniqueExternalId}
                onChange={(next) => onChange({ ...value, initialAccessTechniqueExternalId: next })}
                placeholder={t`Select an initial access technique`}
                error={techniqueError}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
