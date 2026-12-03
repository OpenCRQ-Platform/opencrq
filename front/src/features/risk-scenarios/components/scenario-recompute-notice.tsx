import { Spinner, Text } from '@filigran/design-system';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';

interface ScenarioRecomputeNoticeProps {
  isRecomputing: boolean,
}

/**
 * Says the amounts below are about to be rewritten. Without it a reader cannot tell a stale figure
 * from a final one, and the questionnaire save that booked the run happened on another page. A
 * status region, since it appears on a refetch rather than on anything the reader just did here.
 */
export const ScenarioRecomputeNotice: FunctionComponent<ScenarioRecomputeNoticeProps> = ({ isRecomputing }) => {
  if (!isRecomputing) {
    return null;
  }

  return (
    <div role="status" className="flex items-center gap-2 rounded-l-sm border-l-2 bg-[var(--bg-elevation-default-layer-1)] px-4 py-3">
      <Spinner size="sm" />
      <Text variant="content-compact">
        <Trans>Recomputing from the financial questionnaire. The amounts below are the previous ones until it finishes.</Trans>
      </Text>
    </div>
  );
};
