import type { ActivityHooks } from '../../../services/usage-telemetry';

/** Called after the write has committed, so a failed write counts nothing. */
export const countRiskScenarioEdit = (telemetry: ActivityHooks): void => {
  try {
    telemetry.onRiskScenarioUpdated?.();
  } catch {
    // Telemetry must never break the business flow.
  }
};
