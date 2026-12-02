/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider, stripSearchParams } from '@tanstack/react-router';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GRAPH_VIEW_SEARCH_DEFAULTS, GRAPH_VIEW_SEARCH_SHAPE } from './graph-view-search';
import { useGraphSelection, useGraphView } from './use-graph-view';

const FAILING_ID = '00000000-0000-4000-8000-000000000001';

const schema = z.object({ ...GRAPH_VIEW_SEARCH_SHAPE, failing: z.array(z.uuid()).catch([]).default([]) });

const rememberView = vi.fn();

const Surface = ({ remembered, inAddress }: { remembered: 'columns' | 'layered', inAddress?: boolean }) => {
  const graph = useGraphView({ pageFocus: ['page'], remembered, rememberView, inAddress });
  return (
    <div>
      <pre data-testid="state">
        {JSON.stringify({
          layout: graph.layout,
          previousView: graph.previousView,
          centres: graph.centres,
          selection: graph.selection,
          failing: graph.failing,
          undo: graph.history.undoLabel,
          redo: graph.history.redoLabel,
        })}
      </pre>
      <button type="button" data-testid="layered" onClick={() => graph.switchView('layered')}>layered</button>
      <button type="button" data-testid="show" onClick={() => graph.show([FAILING_ID], 2)}>show</button>
      <button type="button" data-testid="leave" onClick={graph.leave}>leave</button>
      <button type="button" data-testid="select" onClick={() => graph.setSelection({ kind: 'node', id: 'n1' })}>select</button>
      <button type="button" data-testid="focus" onClick={() => graph.onFocusChange({ centreIds: ['b'], hops: 1 })}>focus</button>
      <button type="button" data-testid="unfocus" onClick={() => graph.onFocusChange(null)}>unfocus</button>
      <button type="button" data-testid="drop" onClick={() => graph.onFocusChange(null, true)}>drop</button>
      <button type="button" data-testid="undo" onClick={graph.history.undo}>undo</button>
      <button type="button" data-testid="redo" onClick={graph.history.redo}>redo</button>
    </div>
  );
};

const SelectionCard = ({ id, inAddress }: { id: string, inAddress: boolean }) => {
  const { selection, setSelection } = useGraphSelection({ inAddress });
  return (
    <div>
      <span data-testid={`selection-${id}`}>{selection === null ? 'none' : selection.id}</span>
      <button type="button" data-testid={`select-${id}`} onClick={() => setSelection({ kind: 'node', id })}>select</button>
    </div>
  );
};

const rootRoute = createRootRoute();
const makeRoute = (path: string, remembered: 'columns' | 'layered', inAddress?: boolean) => createRoute({
  getParentRoute: () => rootRoute,
  path,
  validateSearch: schema,
  search: { middlewares: [stripSearchParams(GRAPH_VIEW_SEARCH_DEFAULTS)] },
  component: () => <Surface remembered={remembered} inAddress={inAddress} />,
});
const makePair = (path: string, inAddress: boolean) => createRoute({
  getParentRoute: () => rootRoute,
  path,
  validateSearch: schema,
  search: { middlewares: [stripSearchParams(GRAPH_VIEW_SEARCH_DEFAULTS)] },
  component: () => (
    <>
      <SelectionCard id="a" inAddress={inAddress} />
      <SelectionCard id="b" inAddress={inAddress} />
    </>
  ),
});
const routeTree = rootRoute.addChildren([
  makeRoute('/graph', 'columns'),
  makeRoute('/remembered', 'layered'),
  makeRoute('/other', 'columns'),
  makeRoute('/local', 'columns', false),
  makeRoute('/local-remembered', 'layered', false),
  makePair('/pair-local', false),
  makePair('/pair-address', true),
]);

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
  undo: z.string().nullable(),
  redo: z.string().nullable(),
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
  it('opens on the columns view, centred on the focus of the page, with nothing to undo', async () => {
    await at('/graph');

    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(state().centres).toEqual(['page']);
    expect(state().undo).toBeNull();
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
    const { actions } = await at('/graph?centres=%5B%22b%22%5D');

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
    const { router, actions } = await at('/graph?centres=%5B%22b%22%5D');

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
    expect(state().centres).toEqual(['b']);

    await act(() => router.history.back());
    await waitFor(() => expect(state().centres).toEqual(['page']));

    await act(() => router.history.forward());
    await waitFor(() => expect(state().centres).toEqual(['b']));
  });

  it('undoes a step the address pushed by going back, and redoes it by going forward', async () => {
    const { router } = await at('/graph');

    await click('layered');
    await waitFor(() => expect(state().undo).toBe('arrange in layers'));

    await click('undo');
    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(router.history.location.state.__TSR_index).toBe(0);
    expect(state().undo).toBeNull();
    expect(state().redo).toBe('arrange in layers');

    await click('redo');
    await waitFor(() => expect(state().layout).toBe('layered'));
    expect(router.history.location.state.__TSR_index).toBe(1);
    expect(state().redo).toBeNull();
  });

  it('walks the same steps with Back as with Undo, so that one never repeats the other', async () => {
    const { router } = await at('/graph');

    await click('layered');
    await click('show');
    await waitFor(() => expect(state().undo).toBe('show what falls'));

    await click('undo');
    await waitFor(() => expect(state().layout).toBe('layered'));
    expect(state().undo).toBe('arrange in layers');

    await act(() => router.history.back());
    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(state().undo).toBeNull();
    expect(state().redo).toBe('arrange in layers');

    await act(() => router.history.forward());
    await waitFor(() => expect(state().layout).toBe('layered'));
    expect(state().redo).toBe('show what falls');
  });

  it('drops the steps a page left for another one pushed, and keeps nothing to undo past its first entry', async () => {
    const { router } = await at('/other');

    await act(() => router.history.push('/graph'));
    await waitFor(() => expect(screen.queryByTestId('state')).not.toBeNull());
    await click('layered');

    await waitFor(() => expect(state().undo).toBe('arrange in layers'));
    await act(() => router.history.back());
    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(state().undo).toBeNull();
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

  it('opens the graph on an address naming the blast radius as a view, which only failing assets open', async () => {
    await at('/graph?view=blast');

    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(state().previousView).toBeNull();
  });

  it('keeps the focus the blast radius was opened from when it is left', async () => {
    await at('/local');

    await click('focus');
    await click('show');
    await waitFor(() => expect(state().layout).toBe('blast'));

    await click('leave');
    await waitFor(() => expect(state().layout).toBe('columns'));
    expect(state().centres).toEqual(['b']);
  });

  describe('with its state out of the address', () => {
    it('keeps the view, the failing set, the focus and the selection in the hook, writing nothing to the address', async () => {
      const { router, actions } = await at('/local');

      await click('layered');
      await waitFor(() => expect(state().layout).toBe('layered'));
      await click('focus');
      await click('select');
      await click('show');

      await waitFor(() => expect(state().layout).toBe('blast'));
      expect(state().failing).toEqual([FAILING_ID]);
      expect(state().centres).toEqual(['b']);
      expect(state().selection).toBeNull();
      expect(actions).toEqual([]);
      expect(params(router).has('view')).toBe(false);
      expect(params(router).has('selected')).toBe(false);
      expect(params(router).has('centres')).toBe(false);
      expect(rememberView).toHaveBeenCalledWith('layered');
    });

    it('keeps a selection and ends it with a new view as the address would', async () => {
      await at('/local');

      await click('select');
      await waitFor(() => expect(state().selection).toEqual({ kind: 'node', id: 'n1' }));

      await click('layered');
      await waitFor(() => expect(state().selection).toBeNull());
    });

    it('undoes and redoes a view switch in its own stack, writing nothing to the address', async () => {
      const { actions } = await at('/local');

      await click('layered');
      await waitFor(() => expect(state().undo).toBe('arrange in layers'));
      await click('undo');
      await waitFor(() => expect(state().layout).toBe('columns'));
      await click('redo');
      await waitFor(() => expect(state().layout).toBe('layered'));
      expect(actions).toEqual([]);
    });

    it('leaves a blast radius opened from a view by writing the view it came from', async () => {
      const { actions } = await at('/local');

      await click('layered');
      await click('show');
      await waitFor(() => expect(state().layout).toBe('blast'));
      expect(state().previousView).toBe('layered');

      await click('leave');
      await waitFor(() => expect(state().layout).toBe('layered'));
      expect(state().failing).toEqual([]);
      expect(actions).toEqual([]);
    });

    it('opens on the remembered view without writing it to the address', async () => {
      const { router, actions } = await at('/local-remembered');

      await waitFor(() => expect(state().layout).toBe('layered'));
      expect(actions).toEqual([]);
      expect(params(router).has('view')).toBe(false);
    });

    it('ignores the view of the address', async () => {
      await at('/local?view=layered');

      await waitFor(() => expect(state().layout).toBe('columns'));
    });
  });

  describe('useGraphSelection', () => {
    it('shares the selection through the address by default', async () => {
      const { router } = await at('/pair-address');

      await click('select-a');

      await waitFor(() => expect(screen.getByTestId('selection-b').textContent).toBe('a'));
      expect(params(router).get('selected')).toBe('node:a');
    });

    it('keeps the selection of each hook apart with its state out of the address', async () => {
      const { router, actions } = await at('/pair-local');

      await click('select-a');
      await waitFor(() => expect(screen.getByTestId('selection-a').textContent).toBe('a'));
      expect(screen.getByTestId('selection-b').textContent).toBe('none');

      await click('select-b');
      await waitFor(() => expect(screen.getByTestId('selection-b').textContent).toBe('b'));
      expect(screen.getByTestId('selection-a').textContent).toBe('a');
      expect(actions).toEqual([]);
      expect(params(router).has('selected')).toBe(false);
    });
  });
});
