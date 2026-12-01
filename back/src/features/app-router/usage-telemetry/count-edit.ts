import type { AppRouterTelemetry } from '../app-router-router';

/** Called after the write has committed, so a failed write counts nothing. */
export const countRiskScenarioEdit = (telemetry: AppRouterTelemetry): void => {
  try {
    telemetry.onRiskScenarioUpdated?.();
  } catch {
    // Telemetry must never break the business flow.
  }
};
