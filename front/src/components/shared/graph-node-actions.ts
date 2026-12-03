import type { NavigateOptions } from '@tanstack/react-router';
import type { GraphEntityNode } from './graph-entity-types';
import type { AnyIconName } from '../ui/gap-icon';

/** What the page showing a graph lends the actions of its nodes, so no action reaches into a page it does not know. */
export interface GraphActionContext {
  /** Which graph the action runs on, for an action meant for some graphs alone. */
  surface: string,
  tenantId: string,
  /** The risk scope the graph draws, when it draws one. */
  organizationId?: string,
  /** The record the page is about, which an action opening its page has no reason to open. */
  currentId?: string,
  openRoute: (route: NavigateOptions, inNewTab: boolean) => void,
}

export interface GraphNodeAction {
  /** Registering the same id again replaces the action. */
  id: string,
  /** Lower comes first, before the actions the page adds. */
  order?: number,
  icon: AnyIconName,
  label: () => string,
  /** The entity types it applies to. */
  appliesTo: ReadonlyArray<string>,
  /** Soft check: whether the action applies to this node on this graph. */
  isAvailable?: (node: GraphEntityNode, context: GraphActionContext) => boolean,
  /** Why the action does nothing on this node now: it stays in the menu, greyed out. */
  disabledReason?: (node: GraphEntityNode, context: GraphActionContext) => string | undefined,
  onSelect: (node: GraphEntityNode, context: GraphActionContext) => void,
}

const actions = new Map<string, GraphNodeAction>();

/** Adds an action to the menu of the nodes of every graph; returns the function that removes it. */
export const registerGraphNodeAction = (action: GraphNodeAction): (() => void) => {
  actions.set(action.id, action);
  return () => {
    if (actions.get(action.id) === action) {
      actions.delete(action.id);
    }
  };
};

export const graphNodeActionsFor = (node: GraphEntityNode, context: GraphActionContext): Array<GraphNodeAction> => [...actions.values()]
  .filter((action) => {
    if (!action.appliesTo.includes(node.type)) {
      return false;
    }
    try {
      return action.isAvailable?.(node, context) ?? true;
    } catch {
      return false;
    }
  })
  .sort((first, second) => (first.order ?? 100) - (second.order ?? 100) || first.id.localeCompare(second.id));
