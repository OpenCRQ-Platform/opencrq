import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  stripSearchParams,
} from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { FINDINGS_LIST_SEARCH_DEFAULTS, findingsListSearchSchema } from './findings-list-search';

// Mirrors the middleware wiring of routes/.../findings/index.tsx, without mounting the full app
// route tree.
const rootRoute = createRootRoute();
const findingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/findings',
  validateSearch: findingsListSearchSchema,
  search: { middlewares: [stripSearchParams(FINDINGS_LIST_SEARCH_DEFAULTS)] },
});
const routeTree = rootRoute.addChildren([findingsRoute]);

const ALL_STATES = 'applicable,undetermined,passed,resolved,set_aside';

const at = async (pathname: string) => {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [pathname] }) });
  await router.load();
  return router;
};

describe('findingsListSearchSchema', () => {
  it('should show the applicable and undetermined findings from the bare address the menu entry carries', async () => {
    const router = await at('/findings');

    expect(router.state.matches.at(-1)?.search).toEqual({ search: '', state: 'applicable,undetermined', source: 'all', type: 'all', tags: [] });
  });

  it('should keep default values out of the address', async () => {
    const router = await at('/findings?state=dismissed&source=drata');

    await router.navigate({ to: '.', search: () => FINDINGS_LIST_SEARCH_DEFAULTS, replace: true });

    expect(new URLSearchParams(router.history.location.href.split('?')[1] ?? '').toString()).toBe('');
  });

  it('should read every state from an address written before the states split, and a source', async () => {
    const router = await at('/findings?state=all&source=drata');

    expect(router.state.matches.at(-1)?.search).toEqual({ search: '', state: ALL_STATES, source: 'drata', type: 'all', tags: [] });
  });

  it('should read a numeric search back as the text that was typed', async () => {
    const router = await at('/findings?search=3389');

    expect(router.state.matches.at(-1)?.search).toEqual({ search: '3389', state: 'applicable,undetermined', source: 'all', type: 'all', tags: [] });
  });

  it('should fall back to the default state for a value the schema rejects, without throwing', async () => {
    const router = await at('/findings?state=bogus');

    expect(router.state.matches.at(-1)?.search).toEqual({ search: '', state: 'applicable,undetermined', source: 'all', type: 'all', tags: [] });
  });

  it('should carry a source the tenant may no longer have, for resolveOptionFilter to drop at render', async () => {
    const router = await at('/findings?source=cisa');

    expect(router.state.matches.at(-1)?.search).toEqual({ search: '', state: 'applicable,undetermined', source: 'cisa', type: 'all', tags: [] });
  });

  it('should carry the source type of an external connector', async () => {
    const router = await at('/findings?source=acme-scanner');

    expect(router.state.matches.at(-1)?.search).toMatchObject({ source: 'acme-scanner' });
  });

  it('should fall back to no source filter for a value that cannot name a source', async () => {
    const router = await at('/findings?source=Retired%20Connector');

    expect(router.state.matches.at(-1)?.search).toEqual({ search: '', state: 'applicable,undetermined', source: 'all', type: 'all', tags: [] });
  });

  it('should open a saved address on the technique type as the attack simulations', async () => {
    const router = await at('/findings?type=technique');

    expect(router.state.matches.at(-1)?.search).toMatchObject({ type: 'attack_simulation' });
  });

  it('should open a saved address on the former expectation type as the attack simulations', async () => {
    const router = await at('/findings?type=expectation');

    expect(router.state.matches.at(-1)?.search).toMatchObject({ type: 'attack_simulation' });
  });

  it.each(['vulnerability', 'misconfiguration'])('should open an address asking Passed of the %s type without it', async (type) => {
    expect((await at(`/findings?state=passed&type=${type}`)).state.matches.at(-1)?.search).toMatchObject({ state: 'applicable', type });
    expect((await at(`/findings?state=passed,resolved&type=${type}`)).state.matches.at(-1)?.search).toMatchObject({ state: 'resolved', type });
  });

  it('should keep Passed for the expectations and every type', async () => {
    expect((await at('/findings?state=passed&type=expectation')).state.matches.at(-1)?.search).toMatchObject({ state: 'passed' });
    expect((await at('/findings?state=passed')).state.matches.at(-1)?.search).toMatchObject({ state: 'passed', type: 'all' });
  });

  it.each(['CVE-2023-4966', 'T1059.001:detection', 'T1003:prevention'])('should read the vulnerability %j from the address', async (token) => {
    const router = await at(`/findings?state=all&vulnerability=${encodeURIComponent(token)}`);

    expect(router.state.matches.at(-1)?.search).toEqual({ search: '', state: ALL_STATES, source: 'all', type: 'all', tags: [], vulnerability: token });
  });

  it('should read a finding type from the address, the default state then dropping Undetermined for a type no test reports', async () => {
    const router = await at('/findings?type=misconfiguration');

    expect(router.state.matches.at(-1)?.search).toEqual({ search: '', state: 'applicable', source: 'all', type: 'misconfiguration', tags: [] });
  });

  it('should fall back to every type for a value that names none', async () => {
    const router = await at('/findings?type=bogus');

    expect(router.state.matches.at(-1)?.search).toEqual({ search: '', state: 'applicable,undetermined', source: 'all', type: 'all', tags: [] });
  });

  it.each(['CVE-1', 'T1003', 'T1059:response', '1234', 'x'])('should drop the vulnerability %j, which names none', async (token) => {
    const router = await at(`/findings?vulnerability=${encodeURIComponent(token)}`);

    expect(router.state.matches.at(-1)?.search).toEqual({ search: '', state: 'applicable,undetermined', source: 'all', type: 'all', tags: [] });
  });
});
