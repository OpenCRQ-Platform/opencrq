import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  stripSearchParams,
} from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import {
  RISK_SCENARIO_FINDINGS_LIST_SEARCH_DEFAULTS,
  riskScenarioFindingsListSearchSchema,
} from './risk-scenario-findings-list-search';

// Mirrors the middleware wiring of routes/.../risk-scenarios/$riskScenarioId/findings.tsx, without
// mounting the full app route tree.
const rootRoute = createRootRoute();
const findingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/findings',
  validateSearch: riskScenarioFindingsListSearchSchema,
  search: { middlewares: [stripSearchParams(RISK_SCENARIO_FINDINGS_LIST_SEARCH_DEFAULTS)] },
});
const routeTree = rootRoute.addChildren([findingsRoute]);

const at = async (pathname: string) => {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [pathname] }) });
  await router.load();
  return router;
};

describe('riskScenarioFindingsListSearchSchema', () => {
  it('should keep default values out of the address', async () => {
    const router = await at('/findings?state=dismissed&severity=critical&type=misconfiguration&operatedBy=third-party&view=fixes');

    await router.navigate({ to: '.', search: () => RISK_SCENARIO_FINDINGS_LIST_SEARCH_DEFAULTS, replace: true });

    expect(new URLSearchParams(router.history.location.href.split('?')[1] ?? '').toString()).toBe('');
  });

  it('should show the applicable and undetermined findings from a bare address', async () => {
    const router = await at('/findings');

    expect(router.state.matches.at(-1)?.search).toEqual({ state: 'applicable,undetermined', severity: 'all', type: 'all', operatedBy: 'all', view: 'all' });
  });

  it('should fall back to the default state for a value the schema rejects, without throwing', async () => {
    const router = await at('/findings?state=bogus');

    expect(router.state.matches.at(-1)?.search).toEqual({ state: 'applicable,undetermined', severity: 'all', type: 'all', operatedBy: 'all', view: 'all' });
  });

  it('should fall back to the default severity for a value the schema rejects, without throwing', async () => {
    const router = await at('/findings?severity=bogus');

    expect(router.state.matches.at(-1)?.search).toEqual({ state: 'applicable,undetermined', severity: 'all', type: 'all', operatedBy: 'all', view: 'all' });
  });

  it('should read a state written before the states split, and a severity, from the address', async () => {
    const router = await at('/findings?state=dismissed&severity=high');

    expect(router.state.matches.at(-1)?.search).toEqual({ state: 'undetermined,passed,resolved,set_aside', severity: 'high', type: 'all', operatedBy: 'all', view: 'all' });
  });

  it('should keep an explicit every-state view in the address, since it is not the default', async () => {
    const router = await at('/findings');

    await router.navigate({ to: '.', search: (prev) => ({ ...prev, state: 'all' as const }), replace: true });

    expect(new URLSearchParams(router.history.location.href.split('?')[1] ?? '').get('state')).toBe('applicable,undetermined,passed,resolved,set_aside');
  });

  it('should read the by-fix view from the address', async () => {
    const router = await at('/findings?view=fixes');

    expect(router.state.matches.at(-1)?.search).toEqual({ state: 'applicable,undetermined', severity: 'all', type: 'all', operatedBy: 'all', view: 'fixes' });
  });

  it('should read a type and an operator from the address, the default state dropping Undetermined for a type no test reports', async () => {
    const router = await at('/findings?type=misconfiguration&operatedBy=third-party');

    expect(router.state.matches.at(-1)?.search).toEqual({ state: 'applicable', severity: 'all', type: 'misconfiguration', operatedBy: 'third-party', view: 'all' });
  });

  it('should fall back to every type and every operator for values the schema rejects, without throwing', async () => {
    const router = await at('/findings?type=bogus&operatedBy=bogus');

    expect(router.state.matches.at(-1)?.search).toEqual({ state: 'applicable,undetermined', severity: 'all', type: 'all', operatedBy: 'all', view: 'all' });
  });

  it('should fall back to the every-finding view for a view the schema rejects, without throwing', async () => {
    const router = await at('/findings?view=bogus');

    expect(router.state.matches.at(-1)?.search).toEqual({ state: 'applicable,undetermined', severity: 'all', type: 'all', operatedBy: 'all', view: 'all' });
  });

  it('should strip an explicit view=all from the address, since it is the default', async () => {
    const router = await at('/findings?view=all');

    await router.navigate({ to: '.', search: (prev) => ({ ...prev, severity: 'high' as const }), replace: true });

    const params = new URLSearchParams(router.history.location.href.split('?')[1] ?? '');
    expect(params.get('view')).toBeNull();
    expect(params.get('severity')).toBe('high');
  });

  it('should keep view=fixes in the address, since it is not the default', async () => {
    const router = await at('/findings');

    await router.navigate({ to: '.', search: (prev) => ({ ...prev, view: 'fixes' as const }), replace: true });

    expect(new URLSearchParams(router.history.location.href.split('?')[1] ?? '').get('view')).toBe('fixes');
  });
});
