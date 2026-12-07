import { Chip, Icon } from '@filigran/design-system';
import type { ChipSeverity, IconName } from '@filigran/design-system';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactNode } from 'react';
import type { StreamRelationship, StreamVerdict } from '../opencti-stream-filter-utils';
import { cn } from '../../../utils';
import { STREAM_VERDICT_SEVERITY, streamVerdictExplanation, streamVerdictLabel } from '../connector-vocabulary';

const VERDICT_ICON: Record<StreamVerdict, IconName> = {
  delivers: 'circle-check',
  incompatible: 'circle-x',
  no_actors: 'circle-x',
  stopped: 'circle-x',
  undecidable: 'circle-question-mark',
};

/** The feedback family each chip severity paints in, so a notice matches the chip beside it. */
const SEVERITY_TOKEN: Record<ChipSeverity, string> = {
  neutral: 'neutral',
  info: 'info',
  low: 'success',
  medium: 'alert',
  high: 'warning',
  critical: 'error',
  ee: 'info',
};

/** The same families as a text colour, spelled out whole for the class scanner. */
const SEVERITY_TEXT: Record<ChipSeverity, string> = {
  neutral: 'text-feedback-neutral-primary',
  info: 'text-feedback-info-primary',
  low: 'text-feedback-success-primary',
  medium: 'text-feedback-alert-primary',
  high: 'text-feedback-warning-primary',
  critical: 'text-feedback-error-primary',
  ee: 'text-feedback-info-primary',
};

const StreamNotice: FunctionComponent<{ severity: ChipSeverity, icon: ReactNode, children: ReactNode }> = ({ severity, icon, children }) => (
  <div
    className="flex items-start gap-2.5 rounded-[var(--radius-sm)] px-5 py-3"
    style={{ background: `var(--color-feedback-${SEVERITY_TOKEN[severity]}-secondary-transparency-30)` }}
  >
    {icon}
    <span className="font-content-base text-content-base">{children}</span>
  </div>
);

export const OpenctiStreamVerdictChip: FunctionComponent<{ verdict: StreamVerdict }> = ({ verdict }) => (
  <Chip severity={STREAM_VERDICT_SEVERITY[verdict]} label={streamVerdictLabel(verdict)} />
);

export const OpenctiStreamVerdictNotice: FunctionComponent<{
  verdict: StreamVerdict,
  missingRelationships: Array<StreamRelationship>,
}> = ({ verdict, missingRelationships }) => {
  const severity = STREAM_VERDICT_SEVERITY[verdict];
  return (
    <StreamNotice
      severity={severity}
      icon={(
        <Icon name={VERDICT_ICON[verdict]} size={20} className={cn('mt-0.5', SEVERITY_TEXT[severity])} />
      )}
    >
      {streamVerdictExplanation(verdict, missingRelationships)}
    </StreamNotice>
  );
};

/**
 * Stated apart from the verdict, never merged into it: a stream can carry what the connector reads
 * and still refuse to replay any of it.
 */
export const OpenctiStreamHistoryNotice: FunctionComponent = () => (
  <StreamNotice
    severity="high"
    icon={<Icon name="triangle-alert" size={20} className="mt-0.5 text-feedback-warning-primary" />}
  >
    <Trans>
      This stream does not replay what came before. Only what OpenCTI publishes from the moment the
      connector connects will arrive, and the threat actors already in it will not.
    </Trans>
  </StreamNotice>
);
