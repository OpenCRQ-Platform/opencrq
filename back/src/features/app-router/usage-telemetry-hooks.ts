import type { Count } from '../../services/usage-telemetry';
import type { AppRouterTelemetry } from './app-router-router';

export interface UsageTelemetryHooks {
  appRouter: AppRouterTelemetry,
  /** A sign-in, never a session renewal. */
  onSignIn: () => void,
  onXtmOneCall: () => void,
}

/** The one place an event is tied to the series that counts it. */
export const usageTelemetryHooks = (count: Count): UsageTelemetryHooks => ({
  appRouter: {
    onRiskScenarioCreated: () => count('risk_scenarios_created_by_day'),
    onRiskScenarioUpdated: () => count('risk_scenarios_updated_by_day'),
    onCrqSimulationLaunched: () => count('crq_simulations_launched_by_day'),
    onConnectorSyncLaunched: () => count('connector_syncs_launched_by_day'),
    onPagesOpened: (pages) => {
      for (const { page, count: opened } of pages) {
        count('pages_opened_by_day', { label: page, by: opened });
      }
    },
  },
  onSignIn: () => count('user_sign_ins_by_day'),
  onXtmOneCall: () => count('xtm_one_calls_by_day'),
});
