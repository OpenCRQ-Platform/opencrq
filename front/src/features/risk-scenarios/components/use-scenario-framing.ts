import type { ScenarioEntryPath, ScenarioFraming, ScenarioProposal } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '../../../lib';
import { entryPathLabel, scenarioFramingNames } from './scenario-entry-names';

const framingQuestion = (framing: ScenarioFraming): string => {
  switch (framing) {
    case 'access_assumed':
      return t`This scenario answers “if our traffic is recorded, what is exposed?”: the capture is taken as given, so its figures are the exposure of recorded traffic, not the likelihood of an attack.`;
    case 'full_chain':
      return t`This scenario answers “how likely is an adversary to capture our traffic, then decrypt it?”: the capture is priced as an attack step, so its figures are the expected loss of the whole attack.`;
  }
};

export interface ScenarioFramingScenario {
  framing: ScenarioFraming,
  entryPath: ScenarioEntryPath,
  initialAccessTechniqueExternalId: string | null,
  scenarioProposals: ReadonlyArray<ScenarioProposal>,
}

interface ScenarioFramingReading {
  /** `null` when the scenario's attack outcome proposes no framing. */
  framing: { name: string, question: string } | null,
  /** `null` when the scenario's attack outcome proposes no entry path. */
  entryPath: string | null,
}

/** How a scenario frames its attack and where the attack enters, as far as its attack outcome proposes either. */
export const useScenarioFraming = (scenario: ScenarioFramingScenario): ScenarioFramingReading => {
  const trpc = useTRPC();
  const proposesFraming = scenario.scenarioProposals.includes('framing');
  const proposesEntryPath = scenario.scenarioProposals.includes('entry_path');
  const { data: techniques } = useQuery(trpc.riskScenarios.getEntryInitialAccessTechniques.queryOptions(
    undefined,
    { enabled: proposesEntryPath && scenario.entryPath === 'chosen_initial_access' },
  ));
  const captureGiven = proposesFraming && scenario.framing === 'access_assumed';
  return {
    framing: proposesFraming
      ? { name: scenarioFramingNames()[scenario.framing], question: framingQuestion(scenario.framing) }
      : null,
    entryPath: proposesEntryPath
      ? (captureGiven ? t`Not used, the capture is given` : entryPathLabel(scenario, techniques))
      : null,
  };
};
