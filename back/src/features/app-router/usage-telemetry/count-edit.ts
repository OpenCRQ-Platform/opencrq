import type { ActivityHooks } from '../../../services/usage-telemetry';

/**
 * Called after the write has committed, so a failed write counts nothing. The service answers for any
 * scenario the caller can read, so an edit that changes no value still counts: it is a count of
 * requests, not of changes.
 */
export const countRiskScenarioEdit = (telemetry: ActivityHooks): void => {
  try {
    telemetry.onRiskScenarioUpdated?.();
  } catch {
    // Telemetry must never break the business flow.
  }
};
