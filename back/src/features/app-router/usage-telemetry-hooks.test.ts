import { describe, expect, it, vi } from 'vitest';
import { usageTelemetryHooks } from './usage-telemetry-hooks';

describe('usageTelemetryHooks', () => {
  it.each([
    ['a risk scenario creation', (hooks: ReturnType<typeof usageTelemetryHooks>) => hooks.appRouter.onRiskScenarioCreated, 'risk_scenarios_created_by_day'],
    ['a simulation launch', (hooks: ReturnType<typeof usageTelemetryHooks>) => hooks.appRouter.onCrqSimulationLaunched, 'crq_simulations_launched_by_day'],
    ['a Sync now', (hooks: ReturnType<typeof usageTelemetryHooks>) => hooks.appRouter.onConnectorSyncLaunched, 'connector_syncs_launched_by_day'],
    ['a sign-in', (hooks: ReturnType<typeof usageTelemetryHooks>) => hooks.onSignIn, 'user_sign_ins_by_day'],
  ])('counts %s on its own series, and on no other', (_event, hookOf, series) => {
    const count = vi.fn();

    hookOf(usageTelemetryHooks(count))?.();

    expect(count).toHaveBeenCalledExactlyOnceWith(series);
  });
});
