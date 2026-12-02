import type { Count } from './create-count';

/**
 * The events the tRPC routers report, injected by the feature so the routers stay free of the
 * telemetry storage. Every hook is optional and counts an activation, never an identity or a content.
 */
export interface ActivityHooks {
  onRiskScenarioCreated?: () => void,
  /** One per edit request, wherever it changes a scenario. */
  onRiskScenarioUpdated?: () => void,
  /** Page counts the browser batched, each page already checked against the closed list. */
  onPagesOpened?: (pages: ReadonlyArray<{ page: string, count: number }>) => void,
  onCrqSimulationLaunched?: () => void,
  onConnectorSyncLaunched?: () => void,
}

export interface UsageTelemetryHooks {
  appRouter: ActivityHooks,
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
