import type { Count } from '../../services/usage-telemetry';
import type { AppRouterTelemetry } from './app-router-router';

export interface UsageTelemetryHooks {
  appRouter: AppRouterTelemetry,
  /** A sign-in, never a session renewal. */
  onSignIn: () => void,
}

/** The one place an event is tied to the series that counts it. */
export const usageTelemetryHooks = (count: Count): UsageTelemetryHooks => ({
  appRouter: {
    onRiskScenarioCreated: () => count('risk_scenarios_created_by_day'),
    onCrqSimulationLaunched: () => count('crq_simulations_launched_by_day'),
    onConnectorSyncLaunched: () => count('connector_syncs_launched_by_day'),
  },
  onSignIn: () => count('user_sign_ins_by_day'),
});
