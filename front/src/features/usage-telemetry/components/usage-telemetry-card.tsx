import type { ChipSeverity } from '@filigran/design-system';
import { Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent } from 'react';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { SettingsCard, SettingsField } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDateTime, formatRelativeTime } from '../../../utils';
import { USAGE_STATUS_REFRESH_MS } from '../usage-status-refresh';

// Taken from the router, so a state it gains stops these switches from compiling.
type UsageTelemetryState = inferRouterOutputs<TRPCRouter>['usageTelemetry']['getStatus']['state'];

const STATE_SEVERITY: Record<UsageTelemetryState, ChipSeverity> = {
  disabled: 'neutral',
  not_sent_yet: 'neutral',
  late: 'high',
  sending: 'low',
  collector_unreachable: 'high',
  export_failed: 'high',
};

const stateLabel = (state: UsageTelemetryState): string => {
  switch (state) {
    case 'disabled': return t`Disabled`;
    case 'not_sent_yet': return t`Not sent yet`;
    case 'late': return t`Late`;
    case 'sending': return t`Enabled`;
    case 'collector_unreachable': return t`Collector unreachable`;
    case 'export_failed': return t`Export failed`;
  }
};

const stateDescription = (state: UsageTelemetryState): string => {
  switch (state) {
    case 'disabled': return t`The configuration turns the usage telemetry off: nothing is counted or sent.`;
    case 'not_sent_yet': return t`No export has been attempted yet.`;
    case 'late': return t`No export was attempted for longer than the export interval: no process that runs jobs seems to be sending.`;
    case 'sending': return t`The last export attempt reached the collector.`;
    case 'collector_unreachable': return t`The last export attempt could not reach the collector. The next one is made an export interval later.`;
    case 'export_failed': return t`The last export failed inside OpenCRQ, not because of the collector. The next attempt is made an export interval later. The worker logs hold the error.`;
  }
};

/** The telemetry's state and the date of its last export: never a figure it counts, an identifier or a tag. */
export const UsageTelemetryCard: FunctionComponent = () => {
  const trpc = useTRPC();
  const { data: status } = useQuery(trpc.usageTelemetry.getStatus.queryOptions(undefined, {
    refetchInterval: USAGE_STATUS_REFRESH_MS,
    meta: { skipErrorToast: true },
  }));
  const lastSuccessAt = status?.lastSuccessAt != null ? new Date(status.lastSuccessAt) : null;

  return (
    <SettingsCard
      icon="activity"
      title={t`Usage telemetry`}
      chip={status ? <Chip severity={STATE_SEVERITY[status.state]} label={stateLabel(status.state)} /> : undefined}
    >
      {status && <Text as="p" variant="content-base">{stateDescription(status.state)}</Text>}
      <SettingsField label={t`Last successful export`}>
        {lastSuccessAt === null ? <EmptyValue /> : `${formatDateTime(lastSuccessAt)} (${formatRelativeTime(lastSuccessAt)})`}
      </SettingsField>
    </SettingsCard>
  );
};
