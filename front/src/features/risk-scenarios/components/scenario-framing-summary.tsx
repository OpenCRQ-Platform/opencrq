import { Chip } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { ScenarioFramingScenario } from './use-scenario-framing';
import { InfoTooltip } from '../../../components/shared/info-tooltip';
import { useScenarioFraming } from './use-scenario-framing';

/**
 * A scenario's framing and entry path, for an outcome proposing the framing: chips for the title
 * row, the question the figures answer in the Framing chip's tooltip, so the header gains no row.
 */
export const ScenarioFramingSummary: FunctionComponent<{ scenario: ScenarioFramingScenario }> = ({ scenario }) => {
  const { framing: reading, entryPath } = useScenarioFraming(scenario);
  if (reading === null) {
    return null;
  }
  const framing = reading.name;
  return (
    <>
      <span className="flex shrink-0 items-center gap-1">
        <Chip className="max-w-[240px]" label={t`Framing: ${framing}`} />
        <InfoTooltip label={t`What this framing answers`} side="bottom">
          {reading.question}
        </InfoTooltip>
      </span>
      {entryPath !== null && <Chip className="max-w-[320px] shrink-0" label={t`Entry path: ${entryPath}`} />}
    </>
  );
};
