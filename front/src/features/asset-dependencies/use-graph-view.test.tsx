/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider, stripSearchParams } from '@tanstack/react-router';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GRAPH_VIEW_SEARCH_DEFAULTS, GRAPH_VIEW_SEARCH_SHAPE } from './graph-view-search';
import { useGraphView } from './use-graph-view';

const FAILING_ID = '00000000-0000-4000-8000-000000000001';

const schema = z.object({ ...GRAPH_VIEW_SEARCH_SHAPE, failing: z.array(z.uuid()).catch([]).default([]) });

const rememberView = vi.fn();

const Surface = ({ remembered }: { remembered: 'columns' | 'layered' | 'blast' }) => {
  const graph = useGraphView({ pageFocus: ['page'], remembered, rememberView });
  const previousViewReason = graph.toolbarAction.disabledReason ?? '';
  return (
    <div>
      <pre data-testid="state">
        {JSON.stringify({
          layout: graph.layout,
          previousView: graph.previousView,
          centres: graph.centres,
          selection: graph.selection,
          failing: graph.failing,
          previousViewReason,
        })}
      </pre>
      <button type="button" data-testid="layered" onClick={() => graph.switchView('layered')}>layered</button>
      <button type="button" data-testid="blast" onClick={() => graph.switchView('blast')}>blast</button>
      <button type="button" data-testid="show" onClick={() => graph.show([FAILING_ID], 2)}>show</button>
      <button type="button" data-testid="leave" onClick={graph.leave}>leave</button>
      <button type="button" data-testid="select" onClick={() => graph.setSelection({ kind: 'node', id: 'n1' })}>select</button>
      <button type="button" data-testid="focus" onClick={() => graph.onFocusChange({ centreIds: ['a', 'b'], hops: 1 })}>focus</button>
      <button type="button" data-testid="unfocus" onClick={() => graph.onFocusChange(null)}>unfocus</button>
      <button type="button" data-testid="drop" onClick={() => graph.onFocusChange(null, true)}>drop</button>
      <button type="button" data-testid="previous" onClick={graph.toolbarAction.onSelect}>previous</button>
    </div>
  );
};

const rootRoute = createRootRoute();
const makeRoute = (path: string, remembered: 'columns' | 'layered' | 'blast') => createRoute({
  getParentRoute: () => rootRoute,
  path,
  validateSearch: schema,
  search: { middlewares: [stripSearchParams(GRAPH_VIEW_SEARCH_DEFAULTS)] },
  component: () => <Surface remembered={remembered} />,
});
const routeTree = rootRoute.addChildren([makeRoute('/graph', 'columns'), makeRoute('/remembered', 'layered'), makeRoute('/other', 'columns')]);

const at = async (href: string) => {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [href] }) });
  render(<RouterProvider router={router} />);
  await router.load();
  const actions: Array<string> = [];
  router.history.subscribe(({ action }) => {
    actions.push(action.type);
  });
  return { router, actions };
};

const stateSchema = z.object({
  layout: z.string(),
  previousView: z.string().nullable(),
  centres: z.array(z.string()),
  selection: z.object({ kind: z.string(), id: z.string() }).nullable(),
  failing: z.array(z.string()),
  previousViewReason: z.string(),
});
const state = () => stateSchema.parse(JSON.parse(screen.getByTestId('state').textContent ?? ''));
const click = async (id: string): Promise<void> => {
  await act(() => {
    screen.getByTestId(id).click();
  });
};
const params = (router: Awaited<ReturnType<typeof at>>['router']) => new URLSearchParams(router.history.location.href.split('?')[1] ?? '');

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useGraphView', () => {
  it('opens on the columns view, centred on the focus of the page, with no previous view', async () => {
    await at('/graph');

    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(state().centres).toEqual(['page']);
    expect(state().previousViewReason).toBe('No previous view of this graph');
  });

  it('opens a visit without a view on the remembered one and writes it to the address', async () => {
    const { router } = await at('/remembered');

    await waitFor(() => expect(params(router).get('view')).toBe('layered'));
    expect(state().layout).toBe('layered');
    expect(router.history.length).toBe(1);
  });

  it('leaves the address alone when it names a view of its own', async () => {
    const { actions } = await at('/remembered?view=columns');

    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(actions).toEqual([]);
  });

  it('pushes an entry for a view, a failing set and a focus, and replaces the entry for a selection', async () => {
    const { actions } = await at('/graph');

    await click('layered');
    await click('show');
    await click('focus');
    await click('select');

    await waitFor(() => expect(state().selection).toEqual({ kind: 'node', id: 'n1' }));
    expect(actions).toEqual(['PUSH', 'PUSH', 'PUSH', 'REPLACE']);
    expect(rememberView).toHaveBeenCalledWith('layered');
  });

  it('writes nothing for a focus the address already holds', async () => {
    const { actions } = await at('/graph?centres=%5B%22a%22%2C%22b%22%5D');

    await click('focus');

    expect(actions).toEqual([]);
  });

  it('writes that the reader left the focus the page opens on', async () => {
    const { router } = await at('/graph');

    await click('unfocus');
    await waitFor(() => expect(params(router).get('unfocused')).toBe('true'));
    expect(state().centres).toEqual([]);
  });

  it('writes nothing for a focus the drawing ended, and ends the focus with a new view in the same entry', async () => {
    const { router, actions } = await at('/graph?centres=%5B%22a%22%2C%22b%22%5D');

    await click('drop');
    expect(actions).toEqual([]);

    await click('layered');
    await waitFor(() => expect(state().layout).toBe('layered'));
    expect(actions).toEqual(['PUSH']);
    expect(params(router).has('centres')).toBe(false);
    expect(state().centres).toEqual(['page']);
  });

  it('restores each step with Back and replays it with Forward', async () => {
    const { router } = await at('/graph');

    await click('focus');
    await click('layered');
    await click('show');
    await waitFor(() => expect(state().layout).toBe('blast'));
    expect(state().failing).toEqual([FAILING_ID]);

    await act(() => router.history.back());
    await waitFor(() => expect(state().layout).toBe('layered'));
    expect(state().failing).toEqual([]);
    expect(state().centres).toEqual(['page']);

    await act(() => router.history.back());
    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(state().centres).toEqual(['a', 'b']);

    await act(() => router.history.back());
    await waitFor(() => expect(state().centres).toEqual(['page']));

    await act(() => router.history.forward());
    await waitFor(() => expect(state().centres).toEqual(['a', 'b']));
  });

  it('goes back through the toolbar action while the previous entry is the same graph, and says why it cannot otherwise', async () => {
    const { router } = await at('/graph');
    expect(state().previousViewReason).toBe('No previous view of this graph');

    await click('layered');
    await waitFor(() => expect(state().previousViewReason).toBe(''));

    await click('previous');
    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(state().previousViewReason).toBe('No previous view of this graph');
    expect(router.history.location.state.__TSR_index).toBe(0);
  });

  it('has no previous view when the entry before is another page', async () => {
    const { router } = await at('/other');

    await act(() => router.history.push('/graph'));
    await waitFor(() => expect(screen.queryByTestId('state')).not.toBeNull());
    await click('layered');

    await waitFor(() => expect(state().layout).toBe('layered'));
    expect(state().previousViewReason).toBe('');
    await act(() => router.history.back());
    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(state().previousViewReason).toBe('No previous view of this graph');
  });

  it('leaves a blast radius opened from a view by going back to it, and names it', async () => {
    const { router, actions } = await at('/graph?view=layered');

    await click('show');
    await waitFor(() => expect(state().layout).toBe('blast'));
    expect(state().previousView).toBe('layered');

    await click('leave');
    await waitFor(() => expect(state().layout).toBe('layered'));
    expect(actions).toEqual(['PUSH', 'BACK']);
    expect(router.history.location.state.__TSR_index).toBe(0);
  });

  it('leaves a blast radius a shared address opened by writing the view it came from', async () => {
    const { actions } = await at(`/graph?view=layered&failing=%5B%22${FAILING_ID}%22%5D`);

    await waitFor(() => expect(state().layout).toBe('blast'));
    expect(state().previousView).toBe('layered');

    await click('leave');
    await waitFor(() => expect(state().layout).toBe('layered'));
    expect(actions).toEqual(['PUSH']);
  });

  it('opens the blast radius without failing assets as a view of its own, from the address', async () => {
    const { router } = await at('/graph');

    await click('blast');

    await waitFor(() => expect(state().layout).toBe('blast'));
    expect(params(router).get('view')).toBe('blast');
    expect(state().failing).toEqual([]);
  });
});
