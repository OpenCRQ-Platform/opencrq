import { ExternalLink } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GraphActionContext, GraphNodeAction } from './graph-node-actions';
import { graphNodeActionsFor, registerGraphNodeAction } from './graph-node-actions';

const context: GraphActionContext = { surface: 'dependencies', tenantId: 'tenant-1', openRoute: vi.fn() };

const node = { id: 'n1', type: 'test-machine', data: {} };

const action = (id: string, overrides: Partial<GraphNodeAction> = {}): GraphNodeAction => ({
  id,
  icon: ExternalLink,
  label: () => id,
  appliesTo: ['test-machine'],
  onSelect: vi.fn(),
  ...overrides,
});

const cleanups: Array<() => void> = [];
const register = (registered: GraphNodeAction): void => {
  cleanups.push(registerGraphNodeAction(registered));
};

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

const idsFor = (forNode = node, forContext = context): Array<string> => graphNodeActionsFor(forNode, forContext).map((found) => found.id);

describe('graphNodeActionsFor', () => {
  it('offers only the actions of the node type', () => {
    register(action('test-open'));
    register(action('test-open-scenario', { appliesTo: ['test-scenario'] }));
    expect(idsFor()).toEqual(['test-open']);
  });

  it('orders the actions by their order, then by id', () => {
    register(action('test-b'));
    register(action('test-a'));
    register(action('test-first', { order: 1 }));
    expect(idsFor()).toEqual(['test-first', 'test-a', 'test-b']);
  });

  it('leaves out an action unavailable on this graph, and one whose check throws', () => {
    register(action('test-elsewhere', { isAvailable: (_, { surface }) => surface === 'blast-radius' }));
    register(action('test-broken', { isAvailable: () => {
      throw new Error('boom');
    } }));
    register(action('test-here', { isAvailable: (_, { surface }) => surface === 'dependencies' }));
    expect(idsFor()).toEqual(['test-here']);
  });

  it('keeps an action with a reason to be greyed out, for the menu to show it disabled', () => {
    register(action('test-open', { disabledReason: (_, { currentId }) => (currentId === node.id ? 'Already open' : undefined) }));
    const [found] = graphNodeActionsFor(node, { ...context, currentId: 'n1' });
    expect(found?.disabledReason?.(node, { ...context, currentId: 'n1' })).toBe('Already open');
  });

  it('forgets a removed action, but not the one that replaced it', () => {
    const removeFirst = registerGraphNodeAction(action('test-open', { label: () => 'Old' }));
    register(action('test-open', { label: () => 'New' }));
    removeFirst();
    expect(graphNodeActionsFor(node, context).map((found) => found.label())).toEqual(['New']);
  });
});
