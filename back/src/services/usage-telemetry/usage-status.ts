import type { ExportOutcome, ExportStatus } from './usage-storage';
import { LATE_MARGIN_MS } from './usage-schedule';

export const USAGE_TELEMETRY_STATES = ['disabled', 'not_sent_yet', 'late', 'sending', 'collector_unreachable', 'export_failed'] as const;
export type UsageTelemetryState = (typeof USAGE_TELEMETRY_STATES)[number];

export interface UsageTelemetryStatus {
  state: UsageTelemetryState,
  /** ISO date of the last export the collector took, absent until there is one. */
  lastSuccessAt: string | null,
}

const STATE_OF_OUTCOME = {
  sent: 'sending',
  unreachable: 'collector_unreachable',
  failed: 'export_failed',
} as const satisfies Record<ExportOutcome, UsageTelemetryState>;

export interface StatusInputs {
  /** The operator's setting: the sender does not run while it is off, so storage cannot say. */
  enabled: boolean,
  stored: ExportStatus | undefined,
  now: Date,
  intervalMs: number,
}

/**
 * What an operator reads: the configuration decides `disabled`, then the sender's last attempt
 * decides the rest. An attempt older than the export interval plus a margin means no sender runs.
 */
export const usageTelemetryStatusOf = ({ enabled, stored, now, intervalMs }: StatusInputs): UsageTelemetryStatus => {
  const lastSuccessAt = stored?.lastSuccessAt ?? null;
  if (!enabled) {
    return { state: 'disabled', lastSuccessAt };
  }
  if (!stored) {
    return { state: 'not_sent_yet', lastSuccessAt };
  }
  if (now.getTime() - new Date(stored.attemptedAt).getTime() > intervalMs + LATE_MARGIN_MS) {
    return { state: 'late', lastSuccessAt };
  }
  return { state: STATE_OF_OUTCOME[stored.outcome], lastSuccessAt };
};
