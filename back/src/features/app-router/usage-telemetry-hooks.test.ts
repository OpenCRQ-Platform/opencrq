import { describe, expect, it, vi } from 'vitest';
import { usageTelemetryHooks } from './usage-telemetry-hooks';

describe('usageTelemetryHooks', () => {
  it.each([
    ['a risk scenario creation', (hooks: ReturnType<typeof usageTelemetryHooks>) => hooks.appRouter.onRiskScenarioCreated, 'risk_scenarios_created_by_day'],
    ['a simulation launch', (hooks: ReturnType<typeof usageTelemetryHooks>) => hooks.appRouter.onCrqSimulationLaunched, 'crq_simulations_launched_by_day'],
    ['a Sync now', (hooks: ReturnType<typeof usageTelemetryHooks>) => hooks.appRouter.onConnectorSyncLaunched, 'connector_syncs_launched_by_day'],
    ['a scenario edit', (hooks: ReturnType<typeof usageTelemetryHooks>) => hooks.appRouter.onRiskScenarioUpdated, 'risk_scenarios_updated_by_day'],
    ['a call authenticated by an XTM One token', (hooks: ReturnType<typeof usageTelemetryHooks>) => hooks.onXtmOneCall, 'xtm_one_calls_by_day'],
    ['a sign-in', (hooks: ReturnType<typeof usageTelemetryHooks>) => hooks.onSignIn, 'user_sign_ins_by_day'],
  ])('counts %s on its own series, and on no other', (_event, hookOf, series) => {
    const count = vi.fn();

    hookOf(usageTelemetryHooks(count))?.();

    expect(count).toHaveBeenCalledExactlyOnceWith(series);
  });

  it('counts each page of a batch under its own label, by the number of opens', () => {
    const count = vi.fn();

    usageTelemetryHooks(count).appRouter.onPagesOpened?.([{ page: '/a', count: 3 }, { page: '/b', count: 1 }]);

    expect(count.mock.calls).toEqual([
      ['pages_opened_by_day', { label: '/a', by: 3 }],
      ['pages_opened_by_day', { label: '/b', by: 1 }],
    ]);
  });
});
