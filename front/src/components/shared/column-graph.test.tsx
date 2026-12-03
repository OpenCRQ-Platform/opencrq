/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { cloneElement } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FocusHops } from './column-graph-focus-hops-utils';
import type { Curve } from './column-graph-geometry';
import { focusSpacing } from './column-graph-focus-utils';

interface DrawnNode {
  id: string,
  x?: number,
  y?: number,
  fx?: number,
  fy?: number,
}

const graph = vi.hoisted(() => ({
  drawn: { nodes: [] as Array<DrawnNode> },
  paintLink: undefined as undefined | ((link: unknown, ctx: unknown, globalScale: number) => void),
  dragEnd: undefined as undefined | ((node: DrawnNode) => void),
  paintAbove: undefined as undefined | ((ctx: unknown, globalScale: number) => void),
  paintNode: undefined as undefined | ((node: DrawnNode, ctx: unknown, globalScale: number) => void),
  /** Ends of a link become the nodes themselves, as the library does; off, a link keeps its ids. */
  resolveLinks: false,
  handle: {
    d3Force: () => undefined,
    zoomToFit: () => undefined,
    zoom: (): number => 1,
    graph2ScreenCoords: (x: number, y: number) => ({ x, y }),
    screen2GraphCoords: (x: number, y: number) => ({ x, y }),
    centerAt: () => undefined,
    d3ReheatSimulation: () => undefined,
  },
}));

/**
 * Stands in for the simulation: every node settles where its pins put it, a free one where it starts,
 * at a zoom of one with the origin at the canvas corner.
 */
vi.mock('react-force-graph-2d', async () => {
  const { useEffect } = await import('react');
  interface Props {
    ref: (handle: unknown) => void,
    graphData: { nodes: Array<DrawnNode>, links: Array<{ source: unknown, target: unknown }> },
    linkCanvasObject: (link: unknown, ctx: unknown, globalScale: number) => void,
    nodeCanvasObject: (node: DrawnNode, ctx: unknown, globalScale: number) => void,
    onNodeDragEnd: (node: DrawnNode) => void,
    onRenderFramePost: (ctx: unknown, globalScale: number) => void,
  }
  const FakeForceGraph = ({ ref, graphData, linkCanvasObject, nodeCanvasObject, onNodeDragEnd, onRenderFramePost }: Props): null => {
    useEffect(() => {
      graph.paintLink = linkCanvasObject;
      graph.paintNode = nodeCanvasObject;
      graph.dragEnd = onNodeDragEnd;
      graph.paintAbove = onRenderFramePost;
    }, [linkCanvasObject, nodeCanvasObject, onNodeDragEnd, onRenderFramePost]);
    useEffect(() => {
      graph.drawn = graphData;
      for (const node of graphData.nodes) {
        Object.assign(node, { x: node.fx ?? node.x ?? 0, y: node.fy ?? node.y ?? 0, vx: 0, vy: 0 });
      }
      if (graph.resolveLinks) {
        const byId = new Map(graphData.nodes.map((node) => [node.id, node]));
        for (const link of graphData.links) {
          Object.assign(link, {
            source: typeof link.source === 'string' ? byId.get(link.source) : link.source,
            target: typeof link.target === 'string' ? byId.get(link.target) : link.target,
          });
        }
      }
      ref(graph.handle);
    }, [ref, graphData]);
    return null;
  };
  return { default: FakeForceGraph };
});

const { ColumnGraph, columnGraphNodeItem, columnGraphPanel, toGraphData } = await import('./column-graph');
type Arrangement = NonNullable<Parameters<typeof ColumnGraph>[0]['arrangement']>;

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 460 });
  i18n.load('en', {});
  i18n.activate('en');
});

const matchMediaBefore = Object.getOwnPropertyDescriptor(window, 'matchMedia');

afterEach(() => {
  cleanup();
  if (matchMediaBefore === undefined) {
    Reflect.deleteProperty(window, 'matchMedia');
  } else {
    Object.defineProperty(window, 'matchMedia', matchMediaBefore);
  }
});

const reduceMotion = (reduced: boolean): void => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: reduced && query.includes('reduce') }),
  });
};

const NODES = [
  { id: 'left', level: 0 },
  { id: 'middle', level: 1, pinnedY: 0 },
  { id: 'right', level: 2, pinnedY: 120 },
];
const LINKS = [{ id: 'l1', source: 'left', target: 'middle' }];

interface RenderProps {
  onNodeClick?: (node: { id: string } | undefined) => void,
  card?: boolean,
  isInteractiveNode?: (node: { id: string }) => boolean,
  minZoom?: number,
  paintLink?: (link: unknown, curve: unknown, ctx: unknown, globalScale: number, hoveredNodeId: string | null) => void,
  layout?: 'columns' | 'free',
  minNodeHitPx?: (node: { id: string }) => number,
  nodeMenu?: (node: { id: string }) => { name: string, actions: Array<{ id: string, label: string, icon: null, onSelect: () => void, disabledReason?: string }> } | null,
  accessibleItems?: ReactNode,
  selection?: Parameters<typeof ColumnGraph>[0]['selection'],
}

const renderGraph = (props: RenderProps = {}): void => {
  render(
    <ColumnGraph
      nodes={NODES}
      links={LINKS}
      signature="s"
      columnGap={120}
      layout={props.layout}
      nodeReach={() => 22}
      minNodeHitPx={props.minNodeHitPx}
      paintNode={() => undefined}
      paintLink={props.paintLink ?? (() => undefined)}
      nodeMenu={props.nodeMenu}
      isInteractiveNode={props.isInteractiveNode}
      minZoom={props.minZoom}
      onNodeClick={props.onNodeClick ?? (() => undefined)}
      nodeCard={props.card === true ? (node) => <a href={`#${node.id}`}>{`Open ${node.id}`}</a> : undefined}
      fitSignal={0}
      isFullScreen={false}
      onToggleFullScreen={() => undefined}
      height={460}
      accessibleLabel="Graph"
      accessibleItems={props.accessibleItems ?? <li>Said in words</li>}
      selection={props.selection}
    />,
  );
};

const pointAt = (node: DrawnNode): { clientX: number, clientY: number } => ({ clientX: node.x ?? 0, clientY: node.y ?? 0 });

describe('ColumnGraph readings', () => {
  const labels = {
    nodes: (count: number) => `${count} nodes`,
    links: (count: number) => `${count} links`,
    selected: (count: number, total: number) => `${count} of ${total} selected`,
    showHidden: (count: number) => `Show ${count}`,
  };

  it('offers each reading in the Select menu with the count of what it selects, and selects exactly those nodes', () => {
    renderGraph({
      selection: { current: null, labels, readings: [{ id: 'ends', label: 'Ends', nodeIds: ['left', 'right', 'not-drawn'] }, { id: 'none', label: 'Nothing here', nodeIds: [] }] },
    });

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Select' }), { button: 0, ctrlKey: false });
    const reading = screen.getByRole('menuitem', { name: /Ends/ });
    expect(reading.textContent).toContain('2');
    expect(screen.getByRole('menuitem', { name: /Nothing here/ }).getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(reading);
    expect(screen.getByText('2 of 3 selected')).toBeTruthy();
  });
});

describe('ColumnGraph', () => {
  it('pins each node to its column, centred on the middle one, and to its row when it states one', () => {
    renderGraph();

    expect(graph.drawn.nodes.map((node) => [node.id, node.fx, node.fy])).toEqual([
      ['left', -260, undefined],
      ['middle', 0, 0],
      ['right', 260, 120],
    ]);
  });

  it('hands a click on a node to the caller, and a click on the background as nothing', () => {
    const onNodeClick = vi.fn<(node: { id: string } | undefined) => void>();
    renderGraph({ onNodeClick });
    const container = screen.getByRole('list', { name: 'Graph' }).nextElementSibling;
    if (container === null) {
      throw new Error('the canvas container is missing');
    }
    const right = graph.drawn.nodes.find((node) => node.id === 'right') ?? { id: 'missing' };

    fireEvent.click(container, pointAt(right));
    fireEvent.click(container, { clientX: 500, clientY: -400 });

    expect(onNodeClick.mock.calls.map(([node]) => node?.id)).toEqual(['right', undefined]);
  });

  it('hits a node out to the screen pixels its caller asks for, past its ink, and only that node', () => {
    const onNodeClick = vi.fn<(node: { id: string } | undefined) => void>();
    renderGraph({ onNodeClick, minNodeHitPx: (node) => (node.id === 'right' ? 40 : 0) });
    const container = screen.getByRole('list', { name: 'Graph' }).nextElementSibling;
    if (container === null) {
      throw new Error('the canvas container is missing');
    }
    const right = graph.drawn.nodes.find((node) => node.id === 'right') ?? { id: 'missing' };
    const middle = graph.drawn.nodes.find((node) => node.id === 'middle') ?? { id: 'missing' };

    fireEvent.click(container, { clientX: (right.x ?? 0) + 35, clientY: right.y ?? 0 });
    fireEvent.click(container, { clientX: (middle.x ?? 0) + 35, clientY: middle.y ?? 0 });

    expect(onNodeClick.mock.calls.map(([node]) => node?.id)).toEqual(['right', undefined]);
  });

  describe('hover card', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const containerOf = (): Element => {
      const container = screen.getByRole('list', { name: 'Graph' }).nextElementSibling;
      if (container === null) {
        throw new Error('the canvas container is missing');
      }
      return container;
    };
    const drawnNode = (id: string): DrawnNode => graph.drawn.nodes.find((node) => node.id === id) ?? { id };
    const cardOf = (): HTMLElement | null => screen.queryByRole('group', { name: 'Details on hover' });
    const wait = (ms: number): void => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    };

    it('opens once the pointer has rested on a node, not before', () => {
      renderGraph({ card: true });
      const container = containerOf();
      container.appendChild(document.createElement('canvas'));

      fireEvent.pointerMove(container, pointAt(drawnNode('middle')));
      wait(200);
      expect(cardOf()).toBeNull();
      wait(100);

      expect(cardOf()?.textContent).toContain('Open middle');
    });

    it('stays open while the pointer is over the card, and closes a while after it leaves', () => {
      renderGraph({ card: true });
      const container = containerOf();
      container.appendChild(document.createElement('canvas'));
      fireEvent.pointerMove(container, pointAt(drawnNode('middle')));
      wait(300);

      fireEvent.pointerLeave(container);
      const card = cardOf();
      if (card === null) {
        throw new Error('the card is missing');
      }
      fireEvent.pointerEnter(card);
      wait(1000);
      expect(screen.getByRole('link', { name: 'Open middle' })).toBeTruthy();

      fireEvent.pointerLeave(card);
      wait(200);
      expect(cardOf()).not.toBeNull();
      wait(30);
      expect(cardOf()).toBeNull();
    });

    it('never opens while a button is pressed, and closes on the press', () => {
      renderGraph({ card: true });
      const container = containerOf();
      const canvas = container.appendChild(document.createElement('canvas'));
      fireEvent.pointerMove(container, pointAt(drawnNode('middle')));
      wait(300);

      fireEvent.pointerDown(canvas, { button: 0, ...pointAt(drawnNode('middle')) });
      expect(cardOf()).toBeNull();
      fireEvent.pointerMove(container, { buttons: 1, ...pointAt(drawnNode('right')) });
      wait(1000);

      expect(cardOf()).toBeNull();
    });

    it('closes on Escape', () => {
      renderGraph({ card: true });
      const container = containerOf();
      container.appendChild(document.createElement('canvas'));
      fireEvent.pointerMove(container, pointAt(drawnNode('middle')));
      wait(300);

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(cardOf()).toBeNull();
    });

    it('closes when the pointer goes from a node straight onto the controls', () => {
      renderGraph({ card: true });
      const container = containerOf();
      container.appendChild(document.createElement('canvas'));
      fireEvent.pointerMove(container, pointAt(drawnNode('middle')));
      wait(300);

      fireEvent.pointerEnter(screen.getByRole('button', { name: 'Zoom in' }));
      wait(300);

      expect(cardOf()).toBeNull();
    });

    it('offers neither the pointer cursor nor the card on a node the caller marks inert', () => {
      renderGraph({ card: true, isInteractiveNode: (node) => node.id !== 'middle' });
      const container = containerOf();
      const canvas = container.appendChild(document.createElement('canvas'));

      fireEvent.pointerMove(container, pointAt(drawnNode('middle')));
      wait(300);
      expect(canvas.style.cursor).toBe('default');
      expect(cardOf()).toBeNull();

      fireEvent.pointerMove(container, pointAt(drawnNode('right')));
      wait(300);
      expect(canvas.style.cursor).toBe('pointer');
      expect(cardOf()?.textContent).toContain('Open right');
    });

    it('says the node has a menu when it has one', () => {
      renderGraph({ card: true, nodeMenu: (node) => ({ name: node.id, actions: [] }) });
      const container = containerOf();
      container.appendChild(document.createElement('canvas'));

      fireEvent.pointerMove(container, pointAt(drawnNode('middle')));
      wait(300);

      expect(cardOf()?.textContent).toContain('Right-click for its actions');
    });

    it('hands the node of the open card to the link painter as hovered, and none before it opens', () => {
      const paintLink = vi.fn();
      renderGraph({ paintLink });
      const container = containerOf();
      container.appendChild(document.createElement('canvas'));
      const [left, middle] = [drawnNode('left'), drawnNode('middle')];
      const paint = (): void => graph.paintLink?.({ id: 'l1', source: left, target: middle, link: LINKS[0] }, {}, 1);

      fireEvent.pointerMove(container, pointAt(middle));
      paint();
      expect(paintLink).toHaveBeenLastCalledWith(LINKS[0], expect.anything(), {}, 1, null, undefined, undefined, false);
      wait(300);
      paint();

      expect(paintLink).toHaveBeenLastCalledWith(LINKS[0], expect.anything(), {}, 1, 'middle', undefined, undefined, false);
    });

    it('hands the node the keyboard is on to the painters as hovered, until the keyboard leaves the list', () => {
      const paintLink = vi.fn();
      renderGraph({
        paintLink,
        accessibleItems: <li><button type="button" {...columnGraphNodeItem('middle')}>middle</button></li>,
      });
      const [left, middle] = [drawnNode('left'), drawnNode('middle')];
      const paint = (): void => graph.paintLink?.({ id: 'l1', source: left, target: middle, link: LINKS[0] }, {}, 1);

      act(() => screen.getByRole('button', { name: 'middle' }).focus());
      paint();
      expect(paintLink).toHaveBeenLastCalledWith(LINKS[0], expect.anything(), {}, 1, 'middle', undefined, undefined, false);

      act(() => screen.getByRole('button', { name: 'middle' }).blur());
      paint();
      expect(paintLink).toHaveBeenLastCalledWith(LINKS[0], expect.anything(), {}, 1, null, undefined, undefined, false);
    });
  });

  it.each([
    { floor: 'the shared floor', minZoom: undefined, reached: 0.3 },
    { floor: 'a lower floor the caller gives', minZoom: 0.1, reached: 0.3 * (1 / 1.4) },
  ])('zooms out down to $floor', ({ minZoom, reached }) => {
    const zoom = vi.spyOn(graph.handle, 'zoom').mockReturnValue(0.3);
    renderGraph({ minZoom });

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));

    expect(zoom).toHaveBeenLastCalledWith(reached, 300);
    zoom.mockRestore();
  });

  it.each([
    { view: 'framed for the panel alone', zoomFirst: false, refits: 1 },
    { view: 'zoomed by the reader since', zoomFirst: true, refits: 0 },
  ])('fits the drawing to the whole canvas again when the panel inset goes, a view $view', ({ zoomFirst, refits }) => {
    const centerAt = vi.spyOn(graph.handle, 'centerAt');
    const graphWith = (rightInset: number) => (
      <ColumnGraph
        nodes={NODES}
        links={LINKS}
        signature="s"
        columnGap={120}
        layout="free"
        nodeReach={() => 22}
        paintNode={() => undefined}
        paintLink={() => undefined}
        onNodeClick={() => undefined}
        rightInset={rightInset}
        fitSignal={0}
        isFullScreen={false}
        onToggleFullScreen={() => undefined}
        height={460}
        accessibleLabel="Graph"
        accessibleItems={<li>Said in words</li>}
      />
    );
    const { rerender } = render(graphWith(336));
    if (zoomFirst) {
      fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    }

    rerender(graphWith(0));

    expect(centerAt).toHaveBeenCalledTimes(refits);
    centerAt.mockRestore();
  });

  describe('context menu', () => {
    const canvasOf = (): HTMLCanvasElement => {
      const container = screen.getByRole('list', { name: 'Graph' }).nextElementSibling;
      if (container === null) {
        throw new Error('the canvas container is missing');
      }
      return container.appendChild(document.createElement('canvas'));
    };
    const drawnNode = (id: string): DrawnNode => graph.drawn.nodes.find((node) => node.id === id) ?? { id };
    const menuOf = (onOpen: (id: string) => void, disabledReason?: string) => (node: { id: string }) => ({
      name: node.id,
      actions: [{ id: 'open', label: `Open ${node.id}`, icon: null, onSelect: () => onOpen(node.id), disabledReason }],
    });
    /** Returns whether the browser would have shown its own menu. */
    const rightClick = (canvas: HTMLCanvasElement, at: { clientX: number, clientY: number }, releasedAt = at): boolean => {
      fireEvent.pointerDown(canvas, { button: 2, ...at });
      fireEvent.pointerMove(canvas, { button: 2, buttons: 2, ...releasedAt });
      fireEvent.pointerUp(canvas, { button: 2, ...releasedAt });
      return fireEvent.contextMenu(canvas, { button: 2, ...releasedAt });
    };

    it('opens on a node released in place with the actions of the caller, which run on a click', () => {
      const onOpen = vi.fn<(id: string) => void>();
      renderGraph({ nodeMenu: menuOf(onOpen) });

      const browserMenu = rightClick(canvasOf(), pointAt(drawnNode('right')));
      expect(browserMenu).toBe(false);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Open right' }));

      expect(onOpen).toHaveBeenCalledWith('right');
      expect(screen.queryByRole('menu')).toBeNull();
    });

    it('takes a right press moved past the tolerance for a drag, and opens nothing', () => {
      renderGraph({ nodeMenu: menuOf(() => undefined) });
      const at = pointAt(drawnNode('right'));

      rightClick(canvasOf(), at, { clientX: at.clientX + 5, clientY: at.clientY });

      expect(screen.queryByRole('menu')).toBeNull();
    });

    it('keeps an action the node cannot take, greyed out with its reason', () => {
      renderGraph({ nodeMenu: menuOf(() => undefined, 'Not on this node') });

      rightClick(canvasOf(), pointAt(drawnNode('right')));

      const action = screen.getByRole('menuitem', { name: /Open right/ });
      expect(action.getAttribute('aria-disabled')).toBe('true');
      expect(action.textContent).toContain('Not on this node');
    });

    it('opens the graph menu on the background, recentring the graph', () => {
      const centerAt = vi.spyOn(graph.handle, 'centerAt');
      renderGraph({ layout: 'free', nodeMenu: menuOf(() => undefined) });

      rightClick(canvasOf(), { clientX: 500, clientY: -400 });
      expect(screen.getByRole('menuitem', { name: /Release the nodes and re-apply the forces/ }).getAttribute('aria-disabled')).toBeNull();
      fireEvent.click(screen.getByRole('menuitem', { name: /Recentre the graph/ }));

      expect(centerAt).toHaveBeenCalled();
      centerAt.mockRestore();
    });

    it('pins a node of a free layout, unpins it, and releases every pinned node from the graph menu', () => {
      reduceMotion(true);
      renderGraph({ layout: 'free', nodeMenu: menuOf(() => undefined) });
      const canvas = canvasOf();

      rightClick(canvas, pointAt(drawnNode('middle')));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Pin in place' }));
      expect([drawnNode('middle').fx, drawnNode('middle').fy]).toEqual([drawnNode('middle').x, drawnNode('middle').y]);

      rightClick(canvas, pointAt(drawnNode('middle')));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin' }));
      expect(drawnNode('middle').fx).toBeUndefined();

      rightClick(canvas, pointAt(drawnNode('left')));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Pin in place' }));
      rightClick(canvas, { clientX: 500, clientY: -400 });
      fireEvent.click(screen.getByRole('menuitem', { name: /Release the nodes and re-apply the forces/ }));
      expect(drawnNode('left').fx).toBeUndefined();
    });

    it('holds a released node where it is drawn while it glides to its place', () => {
      reduceMotion(false);
      renderGraph({ layout: 'free', nodeMenu: menuOf(() => undefined) });
      const canvas = canvasOf();
      rightClick(canvas, pointAt(drawnNode('left')));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Pin in place' }));
      const { x, y } = drawnNode('left');

      rightClick(canvas, { clientX: 500, clientY: -400 });
      fireEvent.click(screen.getByRole('menuitem', { name: /Release the nodes and re-apply the forces/ }));

      expect([drawnNode('left').fx, drawnNode('left').fy]).toEqual([x, y]);
      expect(drawnNode('right').fx).toBe(drawnNode('right').x);
    });

    it('opens from Shift+F10 on the accessible item of the node, and gives the focus back to it on Escape', async () => {
      renderGraph({
        nodeMenu: menuOf(() => undefined),
        accessibleItems: <li><button type="button" {...columnGraphNodeItem('middle')}>middle</button></li>,
      });
      const item = screen.getByRole('button', { name: 'middle' });
      item.focus();

      fireEvent.keyDown(item, { key: 'F10', shiftKey: true });
      const menu = screen.getByRole('menu', { name: 'Actions on middle' });
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Open middle' })));

      fireEvent.keyDown(menu, { key: 'Escape' });
      expect(screen.queryByRole('menu')).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(item));
    });
  });

  it('carries the text equivalent the caller gives', () => {
    renderGraph();

    expect(screen.getByRole('list', { name: 'Graph' }).textContent).toBe('Said in words');
  });
});

describe('ColumnGraph selection', () => {
  const LABELS = {
    nodes: (nodeCount: number) => `${nodeCount} nodes`,
    links: (linkCount: number) => `${linkCount} links`,
    selected: (selectedCount: number, total: number) => `${selectedCount} of ${total} selected`,
    showHidden: (hiddenCount: number) => `Show hidden (${hiddenCount})`,
  };

  const graphWith = (
    onNodeClick: (node: { id: string } | undefined) => void,
    current: string | null = null,
    actions?: (nodeIds: ReadonlyArray<string>) => ReadonlyArray<{ id: string, label: string, icon: null, onSelect: () => void, disabledReason?: string }>,
    fadedIds?: ReadonlySet<string>,
    walked?: { hideRoots?: ReadonlyArray<string>, fromQuery?: (node: { id: string }) => boolean, links: typeof LINKS },
  ) => (
    <ColumnGraph
      nodes={NODES}
      links={walked?.links ?? LINKS}
      signature="s"
      columnGap={120}
      layout="free"
      nodeReach={() => 22}
      paintNode={() => undefined}
      paintLink={() => undefined}
      onNodeClick={onNodeClick}
      fitSignal={0}
      isFullScreen={false}
      onToggleFullScreen={() => undefined}
      height={460}
      viewKey="selection-test"
      fadedIds={fadedIds}
      hideRoots={walked?.hideRoots}
      fromQuery={walked?.fromQuery}
      accessibleLabel="Graph"
      accessibleItems={<li>Said in words</li>}
      selection={{ current: current === null ? null : { kind: 'node', id: current }, labels: LABELS, actions }}
    />
  );

  const canvasOf = (): Element => {
    const container = screen.getByRole('list', { name: 'Graph' }).nextElementSibling;
    if (container === null) {
      throw new Error('the canvas container is missing');
    }
    return container;
  };

  const drawnAt = (id: string): { clientX: number, clientY: number } => pointAt(graph.drawn.nodes.find((node) => node.id === id) ?? { id });

  beforeAll(() => {
    // jsdom implements no pointer capture.
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('counts what is drawn, and adds a node to the selection on a Shift click without handing it to the caller', () => {
    const onNodeClick = vi.fn<(node: { id: string } | undefined) => void>();
    render(graphWith(onNodeClick));
    expect(screen.getByRole('button', { name: '3 nodes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1 links' })).toBeTruthy();

    fireEvent.click(canvasOf(), { ...drawnAt('left'), shiftKey: true });
    fireEvent.click(canvasOf(), { ...drawnAt('right'), shiftKey: true });

    expect(onNodeClick).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '2 of 3 selected' })).toBeTruthy();
  });

  it('leaves the nodes and links a filter fades out of what it counts', () => {
    render(graphWith(() => undefined, null, undefined, new Set(['right', 'l1'])));

    expect(screen.getByRole('button', { name: '2 nodes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '0 links' })).toBeTruthy();

    fireEvent.click(canvasOf(), { ...drawnAt('left'), shiftKey: true });

    expect(screen.getByRole('button', { name: '1 of 2 selected' })).toBeTruthy();
  });

  it('asks the caller to let go of its node once the selection grows past it', () => {
    const onNodeClick = vi.fn<(node: { id: string } | undefined) => void>();
    render(graphWith(onNodeClick, 'left'));

    fireEvent.click(canvasOf(), { ...drawnAt('right'), shiftKey: true });

    expect(onNodeClick).toHaveBeenCalledWith(undefined);
  });

  it('hands an action of the caller the selected nodes in the order they were picked, then lets go of the selection', () => {
    const run = vi.fn<(nodeIds: ReadonlyArray<string>) => void>();
    const actions = (nodeIds: ReadonlyArray<string>) => [{ id: 'act', label: 'Act on the selection', icon: null, onSelect: () => run(nodeIds) }];
    render(graphWith(() => undefined, null, actions));
    fireEvent.click(canvasOf(), { ...drawnAt('right'), shiftKey: true });
    fireEvent.click(canvasOf(), { ...drawnAt('left'), shiftKey: true });

    fireEvent.click(screen.getByRole('button', { name: 'Act on the selection' }));

    expect(run).toHaveBeenCalledWith(['right', 'left']);
    expect(screen.queryByRole('button', { name: '2 of 3 selected' })).toBeNull();
  });

  it('says what a click on the links counter selected, links alone or with nodes', () => {
    render(graphWith(() => undefined));

    fireEvent.click(screen.getByRole('button', { name: '1 links' }));
    expect(screen.getByRole('button', { name: '1 links selected' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /of 3 selected/ })).toBeNull();

    fireEvent.click(canvasOf(), { ...drawnAt('left'), shiftKey: true });
    expect(screen.getByRole('button', { name: '1 nodes and 1 links selected' })).toBeTruthy();
  });

  it('selects exactly as many nodes as the counter says', () => {
    render(graphWith(() => undefined, null, undefined, new Set(['right'])));

    fireEvent.click(screen.getByRole('button', { name: '2 nodes' }));

    expect(screen.getByRole('button', { name: '2 of 2 selected' })).toBeTruthy();
  });

  it('keeps an action of the caller greyed out, and does not run it, while it gives a reason', () => {
    const run = vi.fn<() => void>();
    const actions = () => [{ id: 'act', label: 'Act on the selection', icon: null, onSelect: run, disabledReason: 'Nothing to act on' }];
    render(graphWith(() => undefined, null, actions));
    fireEvent.click(canvasOf(), { ...drawnAt('left'), shiftKey: true });

    const button = screen.getByRole('button', { name: 'Act on the selection' });
    fireEvent.click(button);

    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(run).not.toHaveBeenCalled();
  });

  it('takes the hidden nodes and their links out of the drawing, and brings them back', () => {
    const { rerender } = render(graphWith(() => undefined));
    fireEvent.click(canvasOf(), { ...drawnAt('middle'), shiftKey: true });

    fireEvent.click(screen.getByRole('button', { name: 'Hide the selection' }));
    rerender(graphWith(() => undefined));

    expect(graph.drawn.nodes.map((node) => node.id)).toEqual(['left', 'right']);
    expect(screen.getByRole('button', { name: '2 nodes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '0 links' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show hidden (1)' }));
    rerender(graphWith(() => undefined));

    expect(graph.drawn.nodes.map((node) => node.id)).toEqual(['left', 'middle', 'right']);
  });

  it('hides what hung only on the hidden node of a graph walked from its roots, and shows it all again at once', () => {
    const walked = { hideRoots: ['left'], links: [...LINKS, { id: 'l2', source: 'middle', target: 'right' }] };
    const { rerender } = render(graphWith(() => undefined, null, undefined, undefined, walked));
    fireEvent.click(canvasOf(), { ...drawnAt('middle'), shiftKey: true });

    fireEvent.click(screen.getByRole('button', { name: 'Hide the selection' }));
    rerender(graphWith(() => undefined, null, undefined, undefined, walked));
    expect(graph.drawn.nodes.map((node) => node.id)).toEqual(['left']);
    expect(screen.getByRole('button', { name: 'Show hidden (2)' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show hidden (2)' }));
    rerender(graphWith(() => undefined, null, undefined, undefined, walked));
    expect(graph.drawn.nodes.map((node) => node.id)).toEqual(['left', 'middle', 'right']);
  });

  it('hides everything a graph walked from its start brought when the start itself is hidden', () => {
    const walked = { hideRoots: ['left'], links: [...LINKS, { id: 'l2', source: 'middle', target: 'right' }] };
    const { rerender } = render(graphWith(() => undefined, null, undefined, undefined, walked));
    fireEvent.click(canvasOf(), { ...drawnAt('left'), shiftKey: true });

    fireEvent.click(screen.getByRole('button', { name: 'Hide the selection' }));
    rerender(graphWith(() => undefined, null, undefined, undefined, walked));
    expect(graph.drawn.nodes).toEqual([]);
    expect(screen.getByRole('button', { name: 'Show hidden (3)' })).toBeTruthy();
  });

  it('hides with a node of the query the counterparts no other node of the query reaches, and never another node of the query', async () => {
    const queried = { fromQuery: (node: { id: string }) => node.id !== 'middle', links: LINKS };
    const { rerender } = render(graphWith(() => undefined, null, undefined, undefined, queried));
    fireEvent.click(canvasOf(), { ...drawnAt('left'), shiftKey: true });
    // Steps recorded in one task join as one gesture.
    await act(() => new Promise((resolve) => {
      setTimeout(resolve, 0);
    }));

    fireEvent.click(screen.getByRole('button', { name: 'Hide the selection' }));
    rerender(graphWith(() => undefined, null, undefined, undefined, queried));
    expect(graph.drawn.nodes.map((node) => node.id)).toEqual(['right']);
    expect(screen.getByRole('button', { name: 'Show hidden (2)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Undo: hide .+ and 1 node hanging on it$/ })).toBeTruthy();
  });

  it('keeps the hidden nodes for the session of the tab', () => {
    render(graphWith(() => undefined));
    fireEvent.click(canvasOf(), { ...drawnAt('right'), shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Hide the selection' }));
    cleanup();

    render(graphWith(() => undefined));

    expect(screen.getByRole('button', { name: 'Show hidden (1)' })).toBeTruthy();
  });

  it('hides the selection on H while the pointer is over the graph, and spends Escape on clearing it before the page sees it', () => {
    render(graphWith(() => undefined));
    fireEvent.pointerEnter(canvasOf());
    fireEvent.click(canvasOf(), { ...drawnAt('left'), shiftKey: true });
    fireEvent.click(canvasOf(), { ...drawnAt('right'), shiftKey: true });

    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      document.body.dispatchEvent(escape);
    });
    expect(escape.defaultPrevented).toBe(true);
    expect(screen.queryByRole('button', { name: '2 of 3 selected' })).toBeNull();

    fireEvent.click(canvasOf(), { ...drawnAt('right'), shiftKey: true });
    fireEvent.keyDown(document.body, { key: 'h' });

    expect(screen.getByRole('button', { name: 'Show hidden (1)' })).toBeTruthy();
  });

  it('lets the caller go of a selected link on Escape, as it does of a selected node', () => {
    const onNodeClick = vi.fn<(node: { id: string } | undefined) => void>();
    render(
      <ColumnGraph
        nodes={NODES}
        links={LINKS}
        signature="s"
        columnGap={120}
        layout="free"
        nodeReach={() => 22}
        paintNode={() => undefined}
        paintLink={() => undefined}
        onNodeClick={onNodeClick}
        onLinkClick={() => undefined}
        fitSignal={0}
        isFullScreen={false}
        onToggleFullScreen={() => undefined}
        height={460}
        viewKey="selection-test"
        accessibleLabel="Graph"
        accessibleItems={<li>Said in words</li>}
        selection={{ current: { kind: 'link', id: 'l1' }, labels: LABELS }}
      />,
    );
    fireEvent.pointerEnter(canvasOf());

    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      document.body.dispatchEvent(escape);
    });

    expect(escape.defaultPrevented).toBe(true);
    expect(onNodeClick).toHaveBeenCalledWith(undefined);
  });

  it('lets go of the selection on Escape pressed from a panel laid over the graph', () => {
    const onNodeClick = vi.fn<(node: { id: string } | undefined) => void>();
    render(
      <div>
        <ColumnGraph
          nodes={NODES}
          links={LINKS}
          signature="s"
          columnGap={120}
          layout="free"
          nodeReach={() => 22}
          paintNode={() => undefined}
          paintLink={() => undefined}
          onNodeClick={onNodeClick}
          fitSignal={0}
          isFullScreen={false}
          onToggleFullScreen={() => undefined}
          height={460}
          viewKey="selection-test"
          accessibleLabel="Graph"
          accessibleItems={<li>Said in words</li>}
          selection={{ current: { kind: 'node', id: 'middle' }, labels: LABELS }}
        />
        <aside {...columnGraphPanel}><button type="button">In the panel</button></aside>
      </div>,
    );
    screen.getByRole('button', { name: 'In the panel' }).focus();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    expect(onNodeClick).toHaveBeenCalledWith(undefined);
  });

  it('answers no key once the pointer has left and the focus is elsewhere', () => {
    render(graphWith(() => undefined));
    fireEvent.pointerEnter(canvasOf());
    fireEvent.pointerLeave(canvasOf());

    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(false);
  });

  it('moves through the accessible list with the arrows, from one tab stop, and adds an item with Shift + Enter', () => {
    render(
      <ColumnGraph
        nodes={NODES}
        links={LINKS}
        signature="s"
        columnGap={120}
        layout="free"
        nodeReach={() => 22}
        paintNode={() => undefined}
        paintLink={() => undefined}
        onNodeClick={() => undefined}
        fitSignal={0}
        isFullScreen={false}
        onToggleFullScreen={() => undefined}
        height={460}
        viewKey="selection-test"
        accessibleLabel="Graph"
        accessibleItems={NODES.map((node) => (
          <li key={node.id}><button type="button" {...columnGraphNodeItem(node.id)}>{node.id}</button></li>
        ))}
        selection={{ current: null, labels: LABELS }}
      />,
    );
    const [left, middle, right] = ['left', 'middle', 'right'].map((name) => screen.getByRole('button', { name }));
    expect([left, middle, right].map((item) => item.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);

    left.focus();
    fireEvent.keyDown(left, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(middle);

    fireEvent.keyDown(middle, { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(middle, { key: 'End' });
    fireEvent.keyDown(right, { key: 'Enter', shiftKey: true });

    expect(screen.getByRole('button', { name: '2 of 3 selected' })).toBeTruthy();
  });

  it('hands the arrows to the accessible list while the pointer is over the graph, entering on the selected node', () => {
    render(
      <ColumnGraph
        nodes={NODES}
        links={LINKS}
        signature="s"
        columnGap={120}
        layout="free"
        nodeReach={() => 22}
        paintNode={() => undefined}
        paintLink={() => undefined}
        onNodeClick={() => undefined}
        fitSignal={0}
        isFullScreen={false}
        onToggleFullScreen={() => undefined}
        height={460}
        viewKey="selection-test"
        accessibleLabel="Graph"
        accessibleItems={NODES.map((node) => (
          <li key={node.id}><button type="button" {...columnGraphNodeItem(node.id)}>{node.id}</button></li>
        ))}
        selection={{ current: { kind: 'node', id: 'middle' }, labels: LABELS }}
      />,
    );
    fireEvent.pointerEnter(canvasOf());

    const arrow = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    act(() => {
      document.body.dispatchEvent(arrow);
    });

    expect(arrow.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'middle' }));
  });

  it('selects the nodes inside a box drawn with the box tool', () => {
    render(graphWith(() => undefined));
    fireEvent.click(screen.getByRole('button', { name: 'Box selection' }));
    const layer = screen.getByTestId('column-graph-selection-gesture');
    const middle = drawnAt('middle');
    const right = drawnAt('right');

    fireEvent.pointerDown(layer, { button: 0, pointerId: 1, clientX: middle.clientX - 10, clientY: middle.clientY - 10 });
    fireEvent.pointerMove(layer, { pointerId: 1, clientX: right.clientX + 10, clientY: right.clientY + 10 });
    fireEvent.pointerUp(layer, { pointerId: 1, clientX: right.clientX + 10, clientY: right.clientY + 10 });

    expect(screen.getByRole('button', { name: '2 of 3 selected' })).toBeTruthy();
  });

  it('spends the first Escape on the selection a box made, and the next on the box tool', () => {
    render(graphWith(() => undefined));
    fireEvent.pointerEnter(canvasOf());
    fireEvent.click(screen.getByRole('button', { name: 'Box selection' }));
    const layer = screen.getByTestId('column-graph-selection-gesture');
    const middle = drawnAt('middle');
    const right = drawnAt('right');
    fireEvent.pointerDown(layer, { button: 0, pointerId: 1, clientX: middle.clientX - 10, clientY: middle.clientY - 10 });
    fireEvent.pointerMove(layer, { pointerId: 1, clientX: right.clientX + 10, clientY: right.clientY + 10 });
    fireEvent.pointerUp(layer, { pointerId: 1, clientX: right.clientX + 10, clientY: right.clientY + 10 });

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByRole('button', { name: '2 of 3 selected' })).toBeNull();
    expect(screen.getByTestId('column-graph-selection-gesture')).toBeTruthy();

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByTestId('column-graph-selection-gesture')).toBeNull();
  });
});

describe('ColumnGraph shortest path and links of the selection', () => {
  const LABELS = {
    nodes: (nodeCount: number) => `${nodeCount} nodes`,
    links: (linkCount: number) => `${linkCount} links`,
    selected: (selectedCount: number, total: number) => `${selectedCount} of ${total} selected`,
    showHidden: (hiddenCount: number) => `Show hidden (${hiddenCount})`,
  };
  const CHAIN = [{ id: 'l1', source: 'left', target: 'middle' }, { id: 'l2', source: 'middle', target: 'right' }];
  const LEGEND = {
    sections: [{ id: 'badges', title: 'Badges', rows: [{ id: 'exposed', label: 'Exposed', count: 2, selects: ['left', 'right'] }] }],
  };

  const renderChain = (links = CHAIN): void => {
    render(
      <ColumnGraph
        nodes={NODES}
        links={links}
        signature="s"
        columnGap={120}
        layout="free"
        nodeReach={() => 22}
        paintNode={() => undefined}
        paintLink={() => undefined}
        onNodeClick={() => undefined}
        fitSignal={0}
        isFullScreen={false}
        onToggleFullScreen={() => undefined}
        height={460}
        accessibleLabel="Graph"
        accessibleItems={<li>Said in words</li>}
        selection={{ current: null, labels: LABELS }}
        toolbar={{ legend: LEGEND }}
      />,
    );
  };

  const canvasOf = (): Element => {
    const container = screen.getByRole('list', { name: 'Graph' }).nextElementSibling;
    if (container === null) {
      throw new Error('the canvas container is missing');
    }
    return container;
  };

  const shiftClick = (id: string): void => {
    fireEvent.click(canvasOf(), { ...pointAt(graph.drawn.nodes.find((node) => node.id === id) ?? { id }), shiftKey: true });
  };

  const pathButton = (): HTMLElement => screen.getByRole('button', { name: 'Highlight the shortest path between the two selected nodes' });

  const openLinksMenu = (): void => {
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Select the links of the selected nodes' }), { button: 0, ctrlKey: false });
  };

  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
  });

  afterEach(() => {
    localStorage.clear();
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
  });

  it('greys the shortest path out until exactly two nodes are selected, lights it, turns it off by P, and drops it with one of its ends', () => {
    renderChain();
    fireEvent.pointerEnter(canvasOf());
    expect(pathButton().getAttribute('aria-disabled')).toBe('true');

    shiftClick('left');
    expect(pathButton().getAttribute('aria-disabled')).toBe('true');
    shiftClick('right');
    expect(pathButton().getAttribute('aria-disabled')).toBe('false');

    fireEvent.click(pathButton());
    expect(pathButton().getAttribute('aria-pressed')).toBe('true');

    fireEvent.keyDown(document.body, { key: 'p' });
    expect(pathButton().getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(document.body, { key: 'p' });
    expect(pathButton().getAttribute('aria-pressed')).toBe('true');

    shiftClick('middle');
    expect(pathButton().getAttribute('aria-pressed')).toBe('true');
    shiftClick('left');
    expect(pathButton().getAttribute('aria-pressed')).toBe('false');
  });

  it('lights nothing for two nodes no drawn link connects', () => {
    renderChain([CHAIN[0]]);
    shiftClick('left');
    shiftClick('right');

    fireEvent.click(pathButton());

    expect(pathButton().getAttribute('aria-pressed')).toBe('false');
  });

  it('selects the incoming, outgoing or all links of the selected nodes, then deselects them', () => {
    renderChain();
    openLinksMenu();
    expect(screen.getByRole('menuitem', { name: /All their links/ }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    shiftClick('middle');
    openLinksMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Their incoming links/ }));
    expect(screen.getByRole('button', { name: '1 nodes and 1 links selected' })).toBeTruthy();

    openLinksMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /All their links/ }));
    expect(screen.getByRole('button', { name: '1 nodes and 2 links selected' })).toBeTruthy();

    openLinksMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Deselect their links/ }));
    expect(screen.getByRole('button', { name: '1 of 3 selected' })).toBeTruthy();
  });

  it('selects the nodes carrying a badge from its legend row', () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1200 });
    renderChain();

    fireEvent.click(screen.getByRole('button', { name: 'Select the 2 nodes carrying: Exposed' }));

    expect(screen.getByRole('button', { name: '2 of 3 selected' })).toBeTruthy();
  });
});

describe('ColumnGraph arrangement', () => {
  const arrangementWith = (positions: Arrangement['positions']) => ({
    key: 'dependencies:subject',
    positions,
    onSave: vi.fn<Arrangement['onSave']>(),
    onReset: vi.fn<Arrangement['onReset']>(),
  });

  const graphWith = (arrangement: Arrangement, layout: 'free' | 'layered' = 'free') => (
    <I18nProvider i18n={i18n}>
      <ColumnGraph
        nodes={NODES}
        links={LINKS}
        signature="s"
        columnGap={120}
        layout={layout}
        nodeReach={() => 22}
        paintNode={() => undefined}
        paintLink={() => undefined}
        onNodeClick={() => undefined}
        fitSignal={0}
        isFullScreen={false}
        onToggleFullScreen={() => undefined}
        height={460}
        accessibleLabel="Graph"
        accessibleItems={<li>Said in words</li>}
        arrangement={arrangement}
      />
    </I18nProvider>
  );

  it('waits for the saved arrangement before drawing, then pins each saved node at its place', () => {
    graph.drawn = { nodes: [] };
    const { rerender } = render(graphWith(arrangementWith(undefined)));

    expect(graph.drawn.nodes).toEqual([]);

    rerender(graphWith(arrangementWith([{ nodeId: 'left', x: 400, y: -300 }])));

    expect(graph.drawn.nodes.find((node) => node.id === 'left')).toMatchObject({ fx: 400, fy: -300 });
    expect(graph.drawn.nodes.find((node) => node.id === 'middle')?.fx).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Release the nodes and re-apply the forces' })).toBeDefined();
  });

  it('saves the dropped node once the reader pauses, keeping a saved node the drawing leaves out', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const arrangement = arrangementWith([{ nodeId: 'elsewhere', x: 1, y: 2 }]);
      render(graphWith(arrangement));
      const middle = graph.drawn.nodes.find((node) => node.id === 'middle') ?? { id: 'missing' };
      Object.assign(middle, { x: 33.4, y: 44.6 });

      act(() => graph.dragEnd?.(middle));

      expect(arrangement.onSave).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1000));
      expect(arrangement.onSave).toHaveBeenCalledWith([{ nodeId: 'elsewhere', x: 1, y: 2 }, { nodeId: 'middle', x: 33, y: 45 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves the nodes the reader dropped in the layered view, and none of the ones the layout placed', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const arrangement = arrangementWith([]);
      render(graphWith(arrangement, 'layered'));
      const middle = graph.drawn.nodes.find((node) => node.id === 'middle') ?? { id: 'missing' };
      Object.assign(middle, { x: 33.4, y: 44.6 });

      act(() => graph.dragEnd?.(middle));
      act(() => vi.advanceTimersByTime(1000));

      expect(arrangement.onSave).toHaveBeenCalledExactlyOnceWith([{ nodeId: 'middle', x: 33, y: 45 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases every pin, the saved ones the drawing leaves out included, and empties the arrangement for everyone without asking', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const arrangement = arrangementWith([{ nodeId: 'left', x: 400, y: -300 }, { nodeId: 'elsewhere', x: 1, y: 2 }]);
      render(graphWith(arrangement));

      fireEvent.click(screen.getByRole('button', { name: 'Release the nodes and re-apply the forces' }));
      act(() => vi.advanceTimersByTime(1000));

      expect(arrangement.onReset).toHaveBeenCalledOnce();
      expect(arrangement.onSave).not.toHaveBeenCalled();
      expect(screen.queryByRole('alertdialog')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts every pin back when the release is undone, the saved ones the drawing leaves out included', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const arrangement = arrangementWith([{ nodeId: 'left', x: 400, y: -300 }, { nodeId: 'elsewhere', x: 1, y: 2 }]);
      render(graphWith(arrangement));

      fireEvent.click(screen.getByRole('button', { name: 'Release the nodes and re-apply the forces' }));
      fireEvent.click(screen.getByRole('button', { name: 'Undo: release the nodes' }));
      act(() => vi.advanceTimersByTime(1000));

      expect(graph.drawn.nodes.find((node) => node.id === 'left')).toMatchObject({ fx: 400, fy: -300 });
      expect(arrangement.onSave).toHaveBeenLastCalledWith([{ nodeId: 'elsewhere', x: 1, y: 2 }, { nodeId: 'left', x: 400, y: -300 }]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('toGraphData', () => {
  const settled = [
    { id: 'kept', level: 0, pinnedY: 0, x: 40, y: 50 },
    { id: 'held', level: 0, x: 70, y: 80, fx: 70, fy: 80 },
  ];

  it('keeps each node of a free layout that stays where it is drawn, even with a new home, and starts a new one at its home', () => {
    const data = toGraphData(
      [
        { id: 'kept', level: 0, pinnedY: 300 },
        { id: 'held', level: 0 },
        { id: 'pinned', level: 1, pinnedX: 5, pinnedY: 6 },
        { id: 'columned', level: 1 },
      ],
      [],
      settled,
      'free',
      { columnGap: 100, heldIds: new Set(['held']) },
    );

    expect(data.nodes.map((node) => [node.id, node.x, node.y, node.fx, node.fy])).toEqual([
      ['kept', 40, 50, undefined, undefined],
      ['held', 70, 80, 70, 80],
      ['pinned', 5, 6, undefined, undefined],
      ['columned', 130, 50, undefined, undefined],
    ]);
  });

  it('holds a fixed node of a free layout at its pinned point, unless the reader dropped it elsewhere', () => {
    const nodes: Array<{ id: string, level: number, pinnedX?: number, pinnedY?: number, isFixed?: boolean }> = [
      { id: 'kept', level: 0, pinnedX: 1, pinnedY: 2, isFixed: true },
      { id: 'held', level: 0, pinnedX: 3, pinnedY: 4, isFixed: true },
    ];
    const data = toGraphData(
      nodes,
      [],
      settled,
      'free',
      { columnGap: 100, heldIds: new Set(['held']) },
    );

    expect(data.nodes.map((node) => [node.id, node.x, node.y, node.fx, node.fy])).toEqual([
      ['kept', 1, 2, 1, 2],
      ['held', 70, 80, 70, 80],
    ]);
  });
});

describe('ColumnGraph loops', () => {
  const pills: Array<[number, number, number, number]> = [];
  const ctx = {
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    fillText: () => undefined,
    setLineDash: () => undefined,
    measureText: () => ({ width: 20 }),
    roundRect: (x: number, y: number, width: number, height: number) => pills.push([x + width / 2, y + height / 2, width, height]),
  };

  afterEach(() => {
    graph.resolveLinks = false;
  });

  const renderLoop = (showsLoops?: boolean): void => {
    graph.resolveLinks = true;
    reduceMotion(true);
    pills.length = 0;
    render(
      <ColumnGraph
        nodes={[{ id: 'left', level: 0 }, { id: 'middle', level: 1 }]}
        links={[{ id: 'forth', source: 'left', target: 'middle' }, { id: 'back', source: 'middle', target: 'left' }]}
        signature="s"
        columnGap={120}
        layout="layered"
        showsLoops={showsLoops}
        nodeReach={() => 22}
        nodeName={(node) => `Name of ${node.id}`}
        paintNode={() => undefined}
        paintLink={() => undefined}
        isSelectableLink={() => true}
        onNodeClick={() => undefined}
        onLinkClick={() => undefined}
        fitSignal={0}
        isFullScreen={false}
        onToggleFullScreen={() => undefined}
        height={460}
        accessibleLabel="Graph"
        accessibleItems={<li>Said in words</li>}
      />,
    );
  };

  it('names the two ends of the link and says it closes a loop when the pointer rests on its pill', () => {
    renderLoop();
    const container = screen.getByRole('list', { name: 'Graph' }).nextElementSibling;
    container?.appendChild(document.createElement('canvas'));
    act(() => graph.paintAbove?.(ctx, 1));
    expect(pills).toHaveLength(1);
    const [x, y] = pills[0];

    fireEvent.pointerMove(container ?? document.body, { clientX: x, clientY: y });

    expect(screen.getByRole('tooltip').textContent).toBe('From Name of middle to Name of left: this link closes a loop.');

    fireEvent.pointerMove(container ?? document.body, { clientX: x + 500, clientY: y + 500 });

    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('draws no pill for a link closing a loop when the graph does not show loops', () => {
    renderLoop(false);
    const container = screen.getByRole('list', { name: 'Graph' }).nextElementSibling;
    container?.appendChild(document.createElement('canvas'));
    act(() => graph.paintAbove?.(ctx, 1));
    expect(pills).toHaveLength(0);
  });
});

describe('ColumnGraph weight in the forces', () => {
  const chargesWith = (nodeWeight?: (node: { id: string }) => number): Array<unknown> => {
    const strengths: Array<unknown> = [];
    const original = graph.handle.d3Force;
    Reflect.set(graph.handle, 'd3Force', (name: string, force?: unknown) => {
      if (force !== undefined) {
        return graph.handle;
      }
      return name === 'charge' ? { strength: (value: unknown) => strengths.push(value) } : undefined;
    });
    try {
      render(
        <ColumnGraph
          nodes={NODES}
          links={LINKS}
          signature="s"
          columnGap={120}
          layout="free"
          nodeReach={() => 22}
          paintNode={() => undefined}
          paintLink={() => undefined}
          onNodeClick={() => undefined}
          fitSignal={0}
          isFullScreen={false}
          onToggleFullScreen={() => undefined}
          height={460}
          accessibleLabel="Graph"
          accessibleItems={<li>Said in words</li>}
          nodeWeight={nodeWeight}
        />,
      );
    } finally {
      Reflect.set(graph.handle, 'd3Force', original);
    }
    return strengths;
  };

  afterEach(() => {
    cleanup();
  });

  it('pushes every node alike when they weigh the same, as without a weight', () => {
    const strengths = chargesWith();

    expect(strengths.length).toBeGreaterThan(0);
    expect(strengths.every((strength) => typeof strength === 'number')).toBe(true);
  });

  it('pushes each node by its weight once the reader chose one', () => {
    const strengths = chargesWith((node) => (node.id === 'left' ? 1 : 0));

    const last = strengths.at(-1);
    expect(typeof last).toBe('function');
  });
});

describe('ColumnGraph toolbar', () => {
  interface ToolbarProps {
    layered?: { on: boolean, onChange: (on: boolean) => void },
    layout?: 'columns' | 'free' | 'layered',
    ringed?: boolean,
    isFullScreen?: boolean,
    onToggleFullScreen?: () => void,
    imageCaption?: () => never,
    instanceKey?: string,
  }

  const renderToolbar = (props: ToolbarProps = {}) => render(
    <ColumnGraph
      nodes={props.ringed === true ? NODES.map((node) => ({ ...node, ringRadius: 120 })) : NODES}
      links={LINKS}
      signature="s"
      columnGap={120}
      layout={props.layout ?? 'free'}
      nodeReach={() => 22}
      paintNode={() => undefined}
      paintLink={() => undefined}
      onNodeClick={() => undefined}
      fitSignal={0}
      isFullScreen={props.isFullScreen ?? false}
      onToggleFullScreen={props.onToggleFullScreen ?? (() => undefined)}
      height={460}
      viewKey="toolbar-test"
      accessibleLabel="Graph"
      accessibleItems={<li>Said in words</li>}
      selection={{
        current: null,
        labels: { nodes: (count: number) => `${count} nodes`, links: (count: number) => `${count} links`, selected: (count: number, total: number) => `${count} of ${total} selected`, showHidden: (count: number) => `Show ${count}` },
      }}
      toolbar={{ layered: props.layered }}
      imageCaption={props.imageCaption}
      instanceKey={props.instanceKey}
    />,
  );

  const LAYERED = { on: false, onChange: () => undefined };

  afterEach(() => {
    localStorage.clear();
  });

  it('docks one toolbar under the canvas, its groups in order and nothing left of the old rail and bars', () => {
    renderToolbar({ layered: LAYERED });

    expect(screen.getAllByRole('toolbar').map((toolbar) => toolbar.getAttribute('aria-label'))).toEqual(['Graph toolbar']);
    expect(screen.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual(['History', 'View', 'Arrange', 'Selection', 'Help']);
    const list = screen.getByRole('list', { name: 'Graph' });
    expect(list.nextElementSibling?.nextElementSibling?.contains(screen.getByRole('toolbar'))).toBe(true);
  });

  it('arranges in layers from the Arrange group, and undoes it', () => {
    const onChange = vi.fn<(on: boolean) => void>();
    renderToolbar({ layered: { on: false, onChange } });

    const layers = within(screen.getByRole('group', { name: 'Arrange' })).getByRole('button', { name: 'Arrange in layers' });
    expect(layers.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(layers);
    expect(onChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: 'Undo: arrange in layers' }));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it('offers forces and layers as one choice, each reachable from the other', () => {
    const onChange = vi.fn<(on: boolean) => void>();
    renderToolbar({ layout: 'layered', layered: { on: true, onChange } });
    const arrange = within(screen.getByRole('group', { name: 'Arrange' }));

    expect(arrange.getByRole('button', { name: 'Arrange in layers' }).getAttribute('aria-pressed')).toBe('true');
    expect(arrange.queryByRole('button', { name: 'Arrange in columns' })).toBeNull();
    fireEvent.click(arrange.getByRole('button', { name: 'Arrange by forces' }));
    expect(onChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByRole('button', { name: 'Undo: arrange by forces' }));
    expect(onChange).toHaveBeenLastCalledWith(true);
  });

  it('offers the layers on a graph drawn by forces whose page keeps no choice, and holds the choice itself', () => {
    renderToolbar({ instanceKey: 'held-layers' });
    const arrange = within(screen.getByRole('group', { name: 'Arrange' }));

    fireEvent.click(arrange.getByRole('button', { name: 'Arrange in layers' }));
    expect(arrange.getByRole('button', { name: 'Arrange in layers' }).getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('graph-layered:held-layers')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Undo: arrange in layers' }));
    expect(arrange.getByRole('button', { name: 'Arrange by forces' }).getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('graph-layered:held-layers')).toBe('false');
  });

  it('keeps the forces while rings place the nodes, saying why', () => {
    localStorage.setItem('graph-layered:ringed', 'true');
    renderToolbar({ ringed: true, instanceKey: 'ringed' });
    const arrange = within(screen.getByRole('group', { name: 'Arrange' }));

    expect(arrange.getByRole('button', { name: 'Arrange by forces' }).getAttribute('aria-pressed')).toBe('true');
    expect(arrange.getByRole('button', { name: 'Arrange in layers' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('offers no arrangement on a graph drawn in fixed columns', () => {
    renderToolbar({ layout: 'columns' });

    expect(within(screen.getByRole('group', { name: 'Arrange' })).queryByRole('button', { name: 'Arrange by forces' })).toBeNull();
  });

  it('moves a reader who kept the graph in columns to the layers, once', () => {
    localStorage.setItem('graph-left-to-right:kept-in-columns', 'true');
    const onChange = vi.fn<(on: boolean) => void>();
    renderToolbar({ layered: { on: false, onChange }, instanceKey: 'kept-in-columns' });

    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
    expect(localStorage.getItem('graph-left-to-right:kept-in-columns')).toBe('false');
  });

  it('moves a reader who kept the graph in columns to the layers the graph holds, once', () => {
    localStorage.setItem('graph-left-to-right:kept-held', 'true');
    renderToolbar({ instanceKey: 'kept-held' });

    expect(within(screen.getByRole('group', { name: 'Arrange' })).getByRole('button', { name: 'Arrange in layers' }).getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('graph-left-to-right:kept-held')).toBe('false');
  });

  it('selects what a counter counts when it is pressed', () => {
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '3 nodes' }));

    expect(screen.getByRole('button', { name: '3 of 3 selected' })).toBeTruthy();
  });

  it('undoes a change of the view from the first buttons of the toolbar, which name it, and redoes it', () => {
    renderToolbar();
    expect(screen.getByRole('button', { name: 'Undo' }).getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: '3 nodes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo: select 3 nodes' }));

    expect(screen.queryByRole('button', { name: '3 of 3 selected' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Redo: select 3 nodes' }));
    expect(screen.getByRole('button', { name: '3 of 3 selected' })).toBeTruthy();
  });

  it('gives the focus back to the toolbar item that opened the shortcuts', async () => {
    renderToolbar();
    const opener = screen.getByRole('button', { name: 'Keyboard shortcuts' });
    act(() => opener.focus());

    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    expect(screen.getByText('Zoom the graph')).toBeTruthy();
    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('is one tab stop', () => {
    renderToolbar({ layered: LAYERED });

    const stops = screen.getAllByRole('button').filter((button) => button.closest('[role="toolbar"]') !== null && button.getAttribute('tabindex') === '0');

    expect(stops).toHaveLength(1);
  });

  it('gives the reason in the hint of an action that cannot run, and keeps its stop', () => {
    renderToolbar();

    const frame = screen.getByRole('button', { name: 'Fit the selection' });

    expect(frame.getAttribute('aria-disabled')).toBe('true');
    expect(frame.hasAttribute('disabled')).toBe(false);
  });

  it('zooms on a plain wheel in full screen, and leaves the page to scroll on it otherwise', () => {
    const zoom = vi.spyOn(graph.handle, 'zoom').mockReturnValue(1);
    const { rerender } = renderToolbar();
    const container = screen.getByRole('list', { name: 'Graph' }).nextElementSibling ?? document.body;

    const plain = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    container.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);

    rerender(<></>);
    zoom.mockClear();
    renderToolbar({ isFullScreen: true });
    const full = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    (screen.getAllByRole('list', { name: 'Graph' }).at(-1)?.nextElementSibling ?? document.body).dispatchEvent(full);
    expect(full.defaultPrevented).toBe(true);
    expect(zoom).toHaveBeenCalled();
    zoom.mockRestore();
  });

  it('asks the browser for its own full screen with the card, and gives it back when the graph goes', () => {
    const request = vi.fn(() => Promise.resolve());
    const exit = vi.fn(() => Promise.resolve());
    let current: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => current });
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document.documentElement, 'requestFullscreen', { configurable: true, value: request });
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
    const { unmount } = renderToolbar({ isFullScreen: true });

    expect(request).toHaveBeenCalledOnce();

    current = document.documentElement;
    unmount();

    expect(exit).toHaveBeenCalledOnce();
    for (const name of ['fullscreenElement', 'fullscreenEnabled', 'exitFullscreen']) {
      Reflect.deleteProperty(document, name);
    }
  });
});

describe('ColumnGraph legend', () => {
  const onFade = vi.fn<() => void>();
  const onGroup = vi.fn<() => void>();
  const onHide = vi.fn<() => void>();
  const onSelectGraph = vi.fn<(node: { id: string } | undefined) => void>();
  const LEGEND = {
    sections: [
      {
        id: 'types',
        title: 'Types',
        rows: [{
          id: 'host',
          label: 'Host',
          count: 4,
          onToggleFaded: onFade,
          actions: [
            { id: 'group', label: 'Group every Host into one node', icon: null, onSelect: onGroup },
            { id: 'hide', label: 'Hide every Host', icon: null, onSelect: onHide },
          ],
        }],
      },
      { id: 'links', title: 'Links', rows: [{ id: 'ink', label: 'Ink is the strength' }] },
    ],
  };

  const legendGraph = (withLegend: boolean, rightInset?: number) => (
    <ColumnGraph
      rightInset={rightInset}
      nodes={NODES}
      links={LINKS}
      signature="s"
      columnGap={120}
      layout="free"
      nodeReach={() => 22}
      paintNode={() => undefined}
      paintLink={() => undefined}
      onNodeClick={onSelectGraph}
      fitSignal={0}
      isFullScreen={false}
      onToggleFullScreen={() => undefined}
      height={460}
      accessibleLabel="Graph"
      accessibleItems={<li>Said in words</li>}
      toolbar={withLegend ? { legend: LEGEND } : undefined}
    />
  );
  const renderLegend = (withLegend = true) => render(legendGraph(withLegend));
  const legendOf = (): HTMLElement | null => screen.queryByRole('region', { name: 'Graph legend' });
  const setCanvasWidth = (width: number): void => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
  };

  afterEach(() => {
    setCanvasWidth(800);
    vi.clearAllMocks();
  });

  it('is hidden by default on a canvas narrower than 1100 pixels, with its toggle off', () => {
    renderLegend();

    expect(legendOf()).toBeNull();
    expect(screen.getByRole('button', { name: 'Legend' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('is shown by default on a wide canvas, as a panel the framing keeps clear of', () => {
    setCanvasWidth(1200);
    renderLegend();

    const legend = legendOf();
    expect(legend?.hasAttribute('data-column-graph-panel')).toBe(true);
    expect(screen.getByRole('button', { name: 'Legend' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Ink is the strength')).toBeTruthy();
    expect(screen.queryByText('Ctrl or Cmd and the wheel zoom the graph')).toBeNull();
  });

  it('is shown or hidden by the toolbar toggle and by G, and the choice is remembered', () => {
    renderLegend();
    fireEvent.pointerEnter(screen.getByRole('list', { name: 'Graph' }).nextElementSibling ?? document.body);

    fireEvent.click(screen.getByRole('button', { name: 'Legend' }));
    expect(legendOf()).not.toBeNull();
    expect(localStorage.getItem('graph-legend-visible')).toBe('true');

    fireEvent.keyDown(document.body, { key: 'g' });
    expect(legendOf()).toBeNull();
    expect(localStorage.getItem('graph-legend-visible')).toBe('false');
  });

  it('fades a type from its row and offers the group action on it, without selecting on the canvas', () => {
    renderLegend();
    if (legendOf() === null) {
      fireEvent.click(screen.getByRole('button', { name: 'Legend' }));
    }

    fireEvent.click(screen.getByRole('button', { name: 'Host: 4' }));
    fireEvent.click(screen.getByRole('button', { name: 'Group every Host into one node' }));

    expect(onFade).toHaveBeenCalledOnce();
    expect(onGroup).toHaveBeenCalledOnce();
    expect(onSelectGraph).not.toHaveBeenCalled();
  });

  it('hides a type from its row, without selecting on the canvas', () => {
    renderLegend();
    if (legendOf() === null) {
      fireEvent.click(screen.getByRole('button', { name: 'Legend' }));
    }

    fireEvent.click(screen.getByRole('button', { name: 'Hide every Host' }));

    expect(onHide).toHaveBeenCalledOnce();
    expect(onSelectGraph).not.toHaveBeenCalled();
  });

  it('folds a section to its title, and remembers it', () => {
    localStorage.removeItem('graph-legend-folded');
    renderLegend();
    if (legendOf() === null) {
      fireEvent.click(screen.getByRole('button', { name: 'Legend' }));
    }
    const title = screen.getByRole('button', { name: 'Links' });
    expect(title.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(title);

    expect(screen.queryByText('Ink is the strength')).toBeNull();
    expect(screen.getByRole('button', { name: 'Links' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('Host')).toBeTruthy();
    expect(localStorage.getItem('graph-legend-folded')).toBe('["links"]');

    fireEvent.click(screen.getByRole('button', { name: 'Links' }));
    expect(screen.getByText('Ink is the strength')).toBeTruthy();
    expect(localStorage.getItem('graph-legend-folded')).toBe('[]');
  });

  it('folds to its toggle while a side panel leaves too little canvas clear, and returns with the choice untouched', () => {
    setCanvasWidth(900);
    localStorage.setItem('graph-legend-visible', 'true');
    const { rerender } = render(legendGraph(true));
    expect(legendOf()).not.toBeNull();

    rerender(legendGraph(true, 336));
    expect(legendOf()).toBeNull();
    expect(screen.getByRole('button', { name: 'Legend' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Legend' }).getAttribute('aria-disabled')).toBe('true');
    expect(localStorage.getItem('graph-legend-visible')).toBe('true');

    rerender(legendGraph(true, 0));
    expect(legendOf()).not.toBeNull();
  });

  it('keeps the legend beside a side panel when the canvas stays wide enough', () => {
    setCanvasWidth(1400);
    localStorage.setItem('graph-legend-visible', 'true');
    render(legendGraph(true, 336));

    expect(legendOf()).not.toBeNull();
  });

  it('offers no toggle without a legend', () => {
    renderLegend(false);

    expect(screen.queryByRole('button', { name: 'Legend' })).toBeNull();
  });
});

describe('ColumnGraph focus', () => {
  const LABELS = {
    nodes: (nodeCount: number) => `${nodeCount} nodes`,
    links: (linkCount: number) => `${linkCount} links`,
    selected: (selectedCount: number, total: number) => `${selectedCount} of ${total} selected`,
    showHidden: (hiddenCount: number) => `Show hidden (${hiddenCount})`,
  };
  const onSave = vi.fn<Arrangement['onSave']>();
  const onFocusBlastRadius = vi.fn<(nodeIds: ReadonlyArray<string>, hops: FocusHops) => void>();

  const focusGraph = (withArrangement = false) => (
    <ColumnGraph
      nodes={NODES}
      links={LINKS}
      signature="s"
      columnGap={120}
      layout="free"
      nodeReach={() => 22}
      paintNode={() => undefined}
      paintLink={() => undefined}
      onNodeClick={() => undefined}
      nodeMenu={(node) => ({ name: node.id, actions: [] })}
      fitSignal={0}
      isFullScreen={false}
      onToggleFullScreen={() => undefined}
      height={460}
      viewKey="focus-test"
      accessibleLabel="Graph"
      accessibleItems={<li>Said in words</li>}
      selection={{
        current: null,
        labels: LABELS,
        actions: (nodeIds, { hops }) => [{ id: 'falls', label: 'What falls if they fail', icon: null, onSelect: () => onFocusBlastRadius(nodeIds, hops ?? 'all') }],
      }}
      arrangement={withArrangement ? { key: 'focus', positions: [], onSave, onReset: () => undefined } : undefined}
    />
  );

  const canvasOf = (): HTMLElement => {
    const container = screen.getByRole('list', { name: 'Graph' }).nextElementSibling;
    if (!(container instanceof HTMLElement)) {
      throw new Error('the canvas container is missing');
    }
    return container;
  };
  const drawn = (id: string): DrawnNode => graph.drawn.nodes.find((node) => node.id === id) ?? { id };
  const pick = (...ids: Array<string>): void => {
    ids.forEach((id) => fireEvent.click(canvasOf(), { clientX: drawn(id).x ?? 0, clientY: drawn(id).y ?? 0, shiftKey: true }));
  };
  const placesOf = (): Array<unknown> => graph.drawn.nodes.map((node) => [node.id, node.x, node.y, node.fx, node.fy]);
  const distanceOf = (id: string): number => Math.hypot(drawn(id).x ?? 0, drawn(id).y ?? 0);
  const press = (key: string): void => {
    fireEvent.pointerEnter(canvasOf());
    fireEvent.keyDown(document.body, { key });
  };

  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
  });

  beforeEach(() => {
    reduceMotion(true);
  });

  const focusButton = (): HTMLElement => screen.getByRole('button', { name: 'Focus on the selection' });
  /** The node the focus centres, `null` out of a focus. */
  const centreChip = (): string | null => (
    focusButton().getAttribute('aria-pressed') === 'true'
      ? (graph.drawn.nodes.find((node) => node.fx !== undefined && Math.hypot(node.x ?? 1, node.y ?? 1) < 1e-6)?.id ?? null)
      : null
  );
  const leaveFocus = (): void => {
    fireEvent.click(focusButton());
  };
  const hopsNote = async (note: string): Promise<Array<HTMLElement>> => {
    const trigger = screen.getByRole('button', { name: /^Links from the centre/ });
    fireEvent.pointerLeave(trigger);
    fireEvent.blur(trigger);
    fireEvent.pointerMove(trigger, { pointerType: 'mouse' });
    fireEvent.focus(trigger);
    return screen.findAllByText(note);
  };

  afterEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('puts one selected node at the centre on C, the nodes it reaches on the ring of their distance and the rest outside', () => {
    render(focusGraph());
    pick('left');

    press('c');

    expect(drawn('left')).toMatchObject({ x: 0, y: 0, fx: 0, fy: 0 });
    expect(distanceOf('middle')).toBeCloseTo(focusSpacing([22]).ringGap);
    expect(drawn('middle')).toMatchObject({ fx: drawn('middle').x, fy: drawn('middle').y });
    expect(centreChip()).toBe('left');
    expect(screen.getByRole('button', { name: 'Focus on the selection' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('names the centre once, through the page caption at full detail, where the names of a crowd are hidden', () => {
    const paintNode = vi.fn<(node: { id: string }, ctx: unknown, scale: number, hovered: string | null, labels: { names: boolean, types: boolean }) => void>();
    const crowd = Array.from({ length: 520 }, (_, index) => ({ id: `n${index}`, level: 1 }));
    render(
      <ColumnGraph
        nodes={[{ id: 'hub', level: 0 }, ...crowd]}
        links={crowd.map((node) => ({ id: `l-${node.id}`, source: 'hub', target: node.id }))}
        signature="crowd"
        columnGap={120}
        layout="free"
        nodeReach={() => 22}
        paintNode={paintNode}
        paintLink={() => undefined}
        onNodeClick={() => undefined}
        nodeMenu={(node) => ({ name: node.id, actions: [] })}
        fitSignal={0}
        isFullScreen={false}
        onToggleFullScreen={() => undefined}
        height={460}
        viewKey="focus-test"
        accessibleLabel="Graph"
        accessibleItems={<li>Said in words</li>}
        selection={{ current: null, labels: LABELS }}
      />,
    );
    pick('hub');
    press('c');
    paintNode.mockClear();

    for (const node of graph.drawn.nodes) {
      graph.paintNode?.(node, { save: () => undefined, restore: () => undefined }, 0.2);
    }

    const detailOf = (id: string) => paintNode.mock.calls.find(([node]) => node.id === id)?.[4];
    expect(detailOf('hub')).toEqual({ names: true, types: true });
    expect(detailOf('n1')).toEqual({ names: false, types: false });
  });

  it('shows one view mode at a time: the forces and the layers are not pressed while focused', () => {
    render(focusGraph(true));
    pick('left');
    expect(screen.getByRole('button', { name: 'Arrange by forces' }).getAttribute('aria-pressed')).toBe('true');

    press('c');

    expect(focusButton().getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Arrange by forces' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Arrange in layers' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Arrange in layers' }).getAttribute('aria-disabled')).not.toBe('true');
  });

  it('leaves the centred view when the forces or the layers are chosen', () => {
    render(focusGraph(true));
    pick('left');
    press('c');

    fireEvent.click(screen.getByRole('button', { name: 'Arrange in layers' }));
    expect(centreChip()).toBeNull();
    expect(screen.getByRole('button', { name: 'Arrange in layers' }).getAttribute('aria-pressed')).toBe('true');

    press('c');
    // The arrangement store keeps its value in memory past `localStorage.clear()`, so the test ends on the default.
    fireEvent.click(screen.getByRole('button', { name: 'Arrange by forces' }));
    expect(centreChip()).toBeNull();
    expect(screen.getByRole('button', { name: 'Arrange by forces' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('draws the depth picker right after the focus button, and only while focused', () => {
    render(focusGraph());
    pick('left');
    expect(screen.queryByRole('button', { name: /^Links from the centre/ })).toBeNull();

    press('c');

    const hops = screen.getByRole('button', { name: /^Links from the centre/ });
    expect(focusButton().nextElementSibling).toBe(hops);
    expect(screen.queryByText('Centred on left')).toBeNull();
  });

  it('centres on the node picked last when several are selected, one centre at a time', () => {
    render(focusGraph());
    pick('left', 'right');

    press('c');

    expect(drawn('right')).toMatchObject({ x: 0, y: 0 });
    expect(centreChip()).toBe('right');
  });

  it('gives back the exact places and pins on Escape, the toggle and the chip', () => {
    render(focusGraph());
    const before = placesOf();
    pick('left');

    press('c');
    expect(placesOf()).not.toEqual(before);
    press('Escape');
    expect(screen.queryByRole('button', { name: '1 of 3 selected' })).toBeNull();
    expect(centreChip()).toBe('left');
    press('Escape');
    expect(placesOf()).toEqual(before);
    expect(centreChip()).toBeNull();
    pick('left');
    expect(screen.getByRole('button', { name: 'Focus on the selection' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: '1 of 3 selected' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Focus on the selection' }));
    expect(centreChip()).toBe('left');
    fireEvent.click(screen.getByRole('button', { name: 'Focus on the selection' }));
    expect(placesOf()).toEqual(before);

    press('c');
    leaveFocus();
    expect(placesOf()).toEqual(before);
  });

  it('does nothing on C while nothing is selected, and says why on the toggle', () => {
    render(focusGraph());
    const before = placesOf();

    press('c');

    expect(placesOf()).toEqual(before);
    expect(screen.getByRole('button', { name: 'Focus on the selection' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('has one button for it, which centres on the pick', () => {
    render(focusGraph());
    pick('left');

    expect(screen.queryByRole('button', { name: 'Bring the selection to the centre' })).toBeNull();
    fireEvent.click(focusButton());

    expect(drawn('left')).toMatchObject({ x: 0, y: 0 });
  });

  it('centres again on a pick other than the centre', () => {
    render(focusGraph());
    pick('left');
    press('c');
    expect(centreChip()).toBe('left');

    pick('middle');
    press('c');
    expect(centreChip()).toBe('middle');
  });

  it('leaves the centred view on the toggle once the pick is the centre', () => {
    render(focusGraph());
    pick('left');
    press('c');

    press('c');

    expect(centreChip()).toBeNull();
  });

  it('brings a node to the centre from its menu, whatever is selected', () => {
    render(focusGraph());
    const canvas = canvasOf().appendChild(document.createElement('canvas'));
    const at = { clientX: drawn('middle').x ?? 0, clientY: drawn('middle').y ?? 0 };
    fireEvent.pointerDown(canvas, { button: 2, ...at });
    fireEvent.pointerUp(canvas, { button: 2, ...at });
    fireEvent.contextMenu(canvas, { button: 2, ...at });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Bring to the centre' }));

    expect(drawn('middle')).toMatchObject({ x: 0, y: 0 });
    expect(distanceOf('left')).toBeCloseTo(focusSpacing([22]).ringGap);
  });

  it('reports the picked nodes in order and keeps the previewed one of the caller', () => {
    const onPick = vi.fn();
    const onNodeClick = vi.fn();
    const withPick = cloneElement(focusGraph(), {
      onNodeClick,
      selection: { current: { kind: 'node', id: 'left' }, labels: LABELS, onPick },
    });
    render(withPick);

    pick('right');

    expect(onPick).toHaveBeenLastCalledWith(['left', 'right']);
    expect(onNodeClick).not.toHaveBeenCalledWith(undefined);
  });

  describe('depth', () => {
    const CHAIN = ['a', 'b', 'c', 'd', 'e'].map((id, level) => ({ id, level }));
    const CHAIN_LINKS = [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e']].map(([source, target]) => ({ id: `${source}${target}`, source, target }));
    const chainGraph = (extra: Record<string, unknown> = {}) => cloneElement(focusGraph(), { nodes: CHAIN, links: CHAIN_LINKS, signature: 'chain', ...extra });
    const drawnIds = (): Array<string> => graph.drawn.nodes.map((node) => node.id).sort();
    const openDepth = (): void => {
      fireEvent.pointerDown(screen.getByRole('button', { name: /^Links from the centre/ }), { button: 0, ctrlKey: false });
    };

    it('draws only the nodes within two links of the centre by default, and says how many lie beyond', async () => {
      render(chainGraph());
      pick('a');

      press('c');

      expect(drawnIds()).toEqual(['a', 'b', 'c']);
      expect((await hopsNote('2 beyond 2 links')).length).toBeGreaterThan(0);
    });

    it('draws the part the reader picks in the menu, and the whole drawing back on leaving', async () => {
      render(chainGraph());
      pick('a');
      press('c');

      openDepth();
      fireEvent.click(screen.getByRole('menuitemradio', { name: '1 link' }));
      expect(drawnIds()).toEqual(['a', 'b']);
      expect((await hopsNote('3 beyond 1 link')).length).toBeGreaterThan(0);

      openDepth();
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'All' }));
      expect(drawnIds()).toEqual(['a', 'b', 'c', 'd', 'e']);
      expect(screen.queryByText(/beyond/)).toBeNull();

      press('Escape');
      expect(drawnIds()).toEqual(['a', 'b', 'c', 'd', 'e']);
    });

    it('draws a depth the surface owns, names its choices and reports a pick', () => {
      const onChange = vi.fn();
      const options = [
        { value: 1, label: 'Linked only', short: 'Linked' },
        { value: 2, label: 'One more', short: '+1' },
        { value: 3, label: 'Two more', short: '+2' },
        { value: 'all', label: 'Everything', short: 'All' },
      ] as const;
      render(chainGraph({ focusHops: { value: 1, onChange, options } }));
      pick('a');
      press('c');

      expect(drawnIds()).toEqual(['a', 'b']);
      openDepth();
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'Two more' }));
      expect(onChange).toHaveBeenCalledWith(3);
    });

    it('hands the depth of the focus to the selection actions of the place', () => {
      render(chainGraph());
      pick('a');
      press('c');

      openDepth();
      fireEvent.click(screen.getByRole('menuitemradio', { name: '3 links' }));
      fireEvent.click(screen.getByRole('button', { name: 'What falls if they fail' }));

      expect(onFocusBlastRadius).toHaveBeenCalledWith(['a'], 3);
    });

    it('opens centred on the nodes it is given, and stays out of the focus once the reader leaves it', async () => {
      // The framing reveals the drawing on its first animation frame, which the suite's no-op stub never runs.
      vi.stubGlobal('requestAnimationFrame', (callback: () => void) => setTimeout(callback, 0));
      try {
        render(chainGraph({ focusOn: ['b'] }));
        await waitFor(() => expect(centreChip()).toBe('b'));
        expect(drawnIds()).toEqual(['a', 'b', 'c', 'd']);

        press('Escape');
        expect(centreChip()).toBeNull();
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 50));
        });
        expect(centreChip()).toBeNull();
        expect(drawnIds()).toEqual(['a', 'b', 'c', 'd', 'e']);
      } finally {
        vi.stubGlobal('requestAnimationFrame', () => 0);
      }
    });
  });

  describe('a filter that removes the centre of a focus', () => {
    const CHAIN_NODES = ['a', 'b', 'c'].map((id, level) => ({ id, level }));
    const CHAIN_LINKS = [{ id: 'ab', source: 'a', target: 'b' }, { id: 'bc', source: 'b', target: 'c' }];
    const filtered = (nodes: typeof CHAIN_NODES, extra: Record<string, unknown> = {}) => cloneElement(focusGraph(), { nodes, links: nodes.length === 3 ? CHAIN_LINKS : [], signature: `n${nodes.length}`, ...extra });

    it('leaves an empty drawing without looping when no node is left', () => {
      const { rerender } = render(filtered(CHAIN_NODES));
      pick('a');
      press('c');
      expect(centreChip()).toBe('a');

      rerender(filtered([]));

      expect(centreChip()).toBeNull();
      expect(graph.drawn.nodes).toEqual([]);
    });

    it('draws the other nodes unfocused when only the centre is removed', () => {
      const { rerender } = render(filtered(CHAIN_NODES));
      pick('a');
      press('c');

      rerender(filtered(CHAIN_NODES.filter((node) => node.id !== 'a')));

      expect(centreChip()).toBeNull();
      expect(graph.drawn.nodes.map((node) => node.id).sort()).toEqual(['b', 'c']);
    });
  });

  describe('a focus the address holds, whose centre a filter removes and lifts', () => {
    const FIVE = ['a', 'b', 'c', 'd', 'e'].map((id, level) => ({ id, level }));
    const CHAIN_FIVE = [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e']].map(([source, target]) => ({ id: `${source}${target}`, source, target }));

    it('puts the focus back on the addressed centre once the node set returns', async () => {
      vi.stubGlobal('requestAnimationFrame', (callback: () => void) => setTimeout(callback, 0));
      try {
        const onFocusChange = vi.fn();
        const withNodes = (nodes: typeof FIVE, links: typeof CHAIN_FIVE) =>
          cloneElement(focusGraph(), { nodes, links, signature: `n${nodes.length}`, focusHops: { value: 1, centres: ['a'], onFocusChange } });
        const { rerender } = render(withNodes(FIVE, CHAIN_FIVE));
        await waitFor(() => expect(graph.drawn.nodes.map((node) => node.id).sort()).toEqual(['a', 'b']));

        rerender(withNodes(FIVE.filter((node) => node.id !== 'a'), CHAIN_FIVE.filter((link) => link.id !== 'ab')));
        await waitFor(() => expect(graph.drawn.nodes.map((node) => node.id).sort()).toEqual(['b', 'c', 'd', 'e']));

        rerender(withNodes(FIVE, CHAIN_FIVE));
        await waitFor(() => expect(graph.drawn.nodes.map((node) => node.id).sort()).toEqual(['a', 'b']));
        expect(onFocusChange).toHaveBeenLastCalledWith({ centreIds: ['a'], hops: 1 }, expect.anything());
      } finally {
        vi.stubGlobal('requestAnimationFrame', () => 0);
      }
    });
  });

  describe('context menu sections', () => {
    const openMenuOn = (id: string): void => {
      const canvas = canvasOf().appendChild(document.createElement('canvas'));
      const at = { clientX: drawn(id).x ?? 0, clientY: drawn(id).y ?? 0 };
      fireEvent.pointerDown(canvas, { button: 2, ...at });
      fireEvent.pointerUp(canvas, { button: 2, ...at });
      fireEvent.contextMenu(canvas, { button: 2, ...at });
    };
    const openCanvasMenu = (): void => {
      const canvas = canvasOf().appendChild(document.createElement('canvas'));
      const at = { clientX: -400, clientY: -400 };
      fireEvent.pointerDown(canvas, { button: 2, ...at });
      fireEvent.pointerUp(canvas, { button: 2, ...at });
      fireEvent.contextMenu(canvas, { button: 2, ...at });
    };

    it('titles a node menu by the node, then the selection', () => {
      render(focusGraph());

      openMenuOn('middle');

      const text = screen.getByRole('menu').textContent ?? '';
      expect(text.indexOf('middle')).toBeGreaterThanOrEqual(0);
      expect(text.indexOf('Selection')).toBeGreaterThan(text.indexOf('middle'));
      expect(text).not.toContain('Graph');
    });

    it('puts the selection first on a node inside a wider selection', () => {
      render(focusGraph());
      pick('left', 'middle');

      openMenuOn('middle');

      const text = screen.getByRole('menu').textContent ?? '';
      expect(text.indexOf('Selection')).toBeLessThan(text.indexOf('Copy the name'));
      expect(screen.getByRole('menuitem', { name: /Bring to the centre/ })).toBeTruthy();
    });

    it('gives the canvas menu a Selection section then a Graph section', () => {
      render(focusGraph());

      openCanvasMenu();

      const text = screen.getByRole('menu').textContent ?? '';
      expect(text.indexOf('Selection')).toBeGreaterThanOrEqual(0);
      expect(text.indexOf('Graph')).toBeGreaterThan(text.indexOf('Selection'));
    });

    it('shows a shortcut as a key cap and declares it on the entry', () => {
      render(focusGraph());

      openCanvasMenu();

      const recentre = screen.getByRole('menuitem', { name: /Recentre the graph/ });
      expect(recentre.getAttribute('aria-keyshortcuts')).toBe('F');
      expect(recentre.querySelector('kbd')?.textContent).toBe('F');
      expect(screen.getByRole('menuitem', { name: /Select all/ }).getAttribute('aria-keyshortcuts')).toBe('Control+A');
    });

    it('offers Select by type as a submenu', () => {
      render(focusGraph());

      openCanvasMenu();

      expect(screen.getByRole('menuitem', { name: /Select by type/ }).getAttribute('aria-haspopup')).toBe('menu');
    });
  });

  it('keeps the nodes draggable and writes nothing to the saved arrangement, in the focus or on leaving it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      render(focusGraph(true));
      pick('left');
      press('c');

      const middle = drawn('middle');
      Object.assign(middle, { x: 10, y: 20 });
      act(() => graph.dragEnd?.(middle));
      expect(middle).toMatchObject({ fx: 10, fy: 20 });
      expect(screen.getByRole('button', { name: 'Release the nodes and re-apply the forces' }).getAttribute('aria-disabled')).toBe('true');
      press('Escape');
      act(() => vi.advanceTimersByTime(1000));

      expect(onSave).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('centres on the same nodes again when a graph with the same key is mounted after one that was left centred', async () => {
    const kept = cloneElement(focusGraph(), { keepsStateAs: 'return-test' });
    const { unmount } = render(kept);
    pick('left', 'right');
    press('c');
    expect(centreChip()).toBe('right');

    unmount();
    // The framing reveals the drawing on its first animation frame, which the suite's no-op stub never runs.
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => setTimeout(callback, 0));
    try {
      render(kept);
      await waitFor(() => expect(centreChip()).toBe('right'));
    } finally {
      vi.stubGlobal('requestAnimationFrame', () => 0);
    }
  });

  it('keeps nothing for a graph that does not name itself', () => {
    const { unmount } = render(focusGraph());
    pick('left');
    press('c');
    unmount();
    render(focusGraph());

    expect(centreChip()).toBeNull();
  });

  it('hands the selection back to a graph mounted again after a selection action emptied it', () => {
    const onAct = vi.fn();
    const acting = cloneElement(focusGraph(), {
      keepsStateAs: 'action-test',
      selection: { current: null, labels: LABELS, actions: () => [{ id: 'act', label: 'Act on them', icon: null, onSelect: onAct }] },
    });
    const { unmount } = render(acting);
    pick('left');

    fireEvent.click(screen.getByRole('button', { name: 'Act on them' }));
    expect(onAct).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '1 of 3 selected' })).toBeNull();
    unmount();
    render(acting);

    expect(screen.getByRole('button', { name: '1 of 3 selected' })).toBeTruthy();
  });
});

describe('ColumnGraph link labels', () => {
  type PaintLink = (link: unknown, curve: Curve, ctx: unknown, scale: number, hovered: unknown, route: unknown, direction: unknown) => void;
  type LabelFn = (link: unknown, direction: 'forward' | 'backward' | undefined, hoveredNodeId: string | null) => { text: string } | null;
  const texts: Array<string> = [];
  const ctx = {
    save: () => undefined,
    restore: () => undefined,
    translate: () => undefined,
    rotate: () => undefined,
    strokeText: () => undefined,
    fillText: (text: string) => texts.push(text),
    measureText: (text: string) => ({ width: text.length * 5 }),
  };

  afterEach(() => {
    graph.resolveLinks = false;
    texts.length = 0;
  });

  const renderLabelled = (linkLabel: LabelFn, mirrored: boolean, paintLink: PaintLink = () => undefined): void => {
    graph.resolveLinks = true;
    render(
      <ColumnGraph
        nodes={[{ id: 'left', level: 0 }, { id: 'middle', level: 1 }]}
        links={[{ id: 'l1', source: 'left', target: 'middle' }]}
        signature="s"
        columnGap={120}
        layout="free"
        nodeReach={() => 22}
        paintNode={() => undefined}
        paintLink={paintLink}
        linkLabel={linkLabel}
        mirroredLink={() => mirrored}
        onNodeClick={() => undefined}
        fitSignal={0}
        isFullScreen={false}
        onToggleFullScreen={() => undefined}
        height={460}
        accessibleLabel="Graph"
        accessibleItems={<li>Said in words</li>}
      />,
    );
    const [left, middle] = graph.drawn.nodes;
    Object.assign(left, { x: 0, y: 0 });
    Object.assign(middle, { x: 400, y: 0 });
  };

  it('paints a mirrored link as two curves, one per direction, bowing to opposite sides', () => {
    const curves: Array<{ direction: unknown, midY: number }> = [];
    const paintLink: PaintLink = (_link, curve, _ctx, _scale, _hovered, _route, direction) => {
      curves.push({ direction, midY: (curve.c1.y + curve.c2.y) / 2 });
    };
    renderLabelled(() => null, true, paintLink);
    const [left, middle] = graph.drawn.nodes;

    graph.paintLink?.({ id: 'l1', source: left, target: middle }, ctx, 1);

    expect(curves.map(({ direction }) => direction)).toEqual(['forward', 'backward']);
    expect(Math.sign(curves[0].midY)).toBe(-Math.sign(curves[1].midY));
  });

  it('paints one curve for a link that is not mirrored', () => {
    const paintLink = vi.fn<PaintLink>();
    renderLabelled(() => null, false, paintLink);
    const [left, middle] = graph.drawn.nodes;

    graph.paintLink?.({ id: 'l1', source: left, target: middle }, ctx, 1);

    expect(paintLink).toHaveBeenCalledTimes(1);
  });

  it('writes the label of each curve of a mirrored link once the graph is zoomed to where it reads', () => {
    renderLabelled((_link, direction) => ({ text: direction ?? 'both' }), true);

    graph.paintAbove?.(ctx, 1);

    expect(texts).toEqual(['forward', 'backward']);
  });

  it('leaves the labels out only at a very low zoom', () => {
    renderLabelled(() => ({ text: 'depends on' }), false);

    graph.paintAbove?.(ctx, 0.4);

    expect(texts).toEqual(['depends on']);

    texts.length = 0;
    graph.paintAbove?.(ctx, 0.1);

    expect(texts).toEqual([]);
  });
});

describe('ColumnGraph notice', () => {
  type Status = NonNullable<Parameters<typeof ColumnGraph>[0]['status']>;

  const renderEmpty = (status: Status, activeFilter = false, onClear: () => void = () => undefined): void => {
    render(
      <ColumnGraph
        nodes={[]}
        links={[]}
        signature="empty"
        columnGap={120}
        nodeReach={() => 22}
        paintNode={() => undefined}
        paintLink={() => undefined}
        onNodeClick={() => undefined}
        fitSignal={0}
        isFullScreen={false}
        onToggleFullScreen={() => undefined}
        height={460}
        accessibleLabel="Graph"
        accessibleItems={null}
        toolbar={{
          filters: {
            sections: [{ kind: 'single', id: 'depth', title: 'Depth', options: [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }], value: activeFilter ? 'two' : 'one', neutral: 'one', onChange: () => undefined }],
            onClear,
          },
        }}
        status={status}
      />,
    );
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the toolbar and says the surface\'s empty state only after 600 ms', () => {
    renderEmpty({ emptyState: <p>Nothing declared</p> });

    expect(screen.getByRole('toolbar', { name: 'Graph toolbar' })).toBeTruthy();
    expect(screen.queryByText('Nothing declared')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(600);
    });

    expect(screen.getByText('Nothing declared')).toBeTruthy();
  });

  it('offers to clear the filters when they leave nothing, and hands the clear to the filters', () => {
    const onClear = vi.fn<() => void>();
    renderEmpty({ emptyState: <p>Nothing declared</p> }, true, onClear);
    act(() => {
      vi.advanceTimersByTime(600);
    });

    expect(screen.queryByText('Nothing declared')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear the filters' }));

    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('shows a progress bar on the toolbar and no notice while the data is read again', () => {
    renderEmpty({ emptyState: <p>Nothing declared</p>, refreshing: true });
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByRole('progressbar', { name: 'Updating the graph' })).toBeTruthy();
    expect(screen.queryByText('Nothing declared')).toBeNull();
  });

  it('says a failure at once, with its retry', () => {
    const onRetry = vi.fn<() => void>();
    renderEmpty({ failure: { title: 'Could not load', description: 'Try later', onRetry } });

    expect(screen.getByText('Could not load')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
