import { Chip } from '@filigran/design-system';
import type { ScenarioEntryPath, ScenarioFraming, ScenarioProposal } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useTRPC } from '../../../lib';
import { InfoTooltip } from '../../../components/shared/info-tooltip';
import { entryPathLabel, scenarioFramingNames } from './scenario-entry-names';

const framingQuestion = (framing: ScenarioFraming): string => {
  switch (framing) {
    case 'access_assumed':
      return t`This scenario answers “if our traffic is recorded, what is exposed?”: the capture is taken as given, so its figures are the exposure of recorded traffic, not the likelihood of an attack.`;
    case 'full_chain':
      return t`This scenario answers “how likely is an adversary to capture our traffic, then decrypt it?”: the capture is priced as an attack step, so its figures are the expected loss of the whole attack.`;
  }
};

interface ScenarioFramingSummaryProps {
  scenario: {
    framing: ScenarioFraming,
    entryPath: ScenarioEntryPath,
    initialAccessTechniqueExternalId: string | null,
    scenarioProposals: ReadonlyArray<ScenarioProposal>,
  },
}

/**
 * A scenario's framing and entry path, for an outcome proposing the framing: chips for the title
 * row, the question the figures answer in the Framing chip's tooltip, so the header gains no row.
 */
export const ScenarioFramingSummary: FunctionComponent<ScenarioFramingSummaryProps> = ({ scenario }) => {
  const trpc = useTRPC();
  const proposesFraming = scenario.scenarioProposals.includes('framing');
  const proposesEntryPath = scenario.scenarioProposals.includes('entry_path');
  const { data: techniques } = useQuery(trpc.riskScenarios.getEntryInitialAccessTechniques.queryOptions(
    undefined,
    { enabled: proposesEntryPath && scenario.entryPath === 'chosen_initial_access' },
  ));
  if (!proposesFraming) {
    return null;
  }
  const framing = scenarioFramingNames()[scenario.framing];
  const entryPath = scenario.framing === 'access_assumed'
    ? t`Not used, the capture is given`
    : entryPathLabel(scenario, techniques);
  return (
    <>
      <span className="flex shrink-0 items-center gap-1">
        <Chip className="max-w-[240px]" label={t`Framing: ${framing}`} />
        <InfoTooltip label={t`What this framing answers`} side="bottom">
          {framingQuestion(scenario.framing)}
        </InfoTooltip>
      </span>
      {proposesEntryPath && <Chip className="max-w-[320px] shrink-0" label={t`Entry path: ${entryPath}`} />}
    </>
  );
};
