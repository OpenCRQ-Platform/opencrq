import { t } from '@lingui/core/macro';
import { Redo2, Undo2 } from 'lucide-react';
import { createContext, useContext, useRef, useState } from 'react';
import type { FocusHops } from './column-graph-focus-hops-utils';
import type { ToolbarAction } from './column-graph-toolbar';
import type { GraphStack, GraphStep } from './graph-history-utils';
import { afterBrowserBack, afterBrowserForward, EMPTY_GRAPH_STACK, joinSteps, nextRedo, nextUndo, withoutRedo, withStep } from './graph-history-utils';

/** The undo and redo stack of one graph: a card's, or a page's when the graph's state is in the address. */
export interface GraphHistory {
  /**
   * Records a change the reader just made, from the handler of their gesture: a change the drawing
   * makes by itself is not one. The changes of one gesture make one step. Ignored while a step is
   * being undone or redone.
   */
  record: (step: GraphStep) => void,
  /**
   * The gesture pushed browser history entry `index`: its step goes through Back and Forward. With
   * no step of the gesture recorded, one is made of `label` and `travel`.
   */
  recordPush: (index: number, label: string, travel: { back: () => void, forward: () => void }) => void,
  undo: () => void,
  redo: () => void,
  undoLabel: string | null,
  redoLabel: string | null,
  /** The browser moved to entry `index`, by its own buttons or by an addressed step's undo or redo. */
  browserMoved: (index: number, forward: boolean) => void,
  /** An entry no step made was pushed: the browser dropped its Forward, the stack drops its redo. */
  dropRedo: () => void,
}

/** Outside the hook: the React Compiler does not build a `try` without a `catch`. */
const replayWhile = (replaying: { current: boolean }, run: () => void): void => {
  replaying.current = true;
  try {
    run();
  } finally {
    replaying.current = false;
  }
};

const useOwnGraphHistory = (): GraphHistory => {
  const [stack, setStack] = useState<GraphStack>(EMPTY_GRAPH_STACK);
  const stackRef = useRef(stack);
  const replayingRef = useRef(false);
  /** Whether the last step belongs to the gesture still running: the task it was recorded in. */
  const gestureOpenRef = useRef(false);
  const commit = (next: GraphStack): void => {
    stackRef.current = next;
    setStack(next);
  };
  const openGesture = (): void => {
    gestureOpenRef.current = true;
    setTimeout(() => {
      gestureOpenRef.current = false;
    }, 0);
  };
  const replay = (run: () => void): void => replayWhile(replayingRef, run);
  const joinGesture = (step: GraphStep): void => {
    const current = stackRef.current;
    const top = nextUndo(current);
    if (gestureOpenRef.current && top !== null && current.done === current.steps.length) {
      // The router reports a push before the gesture's own handler records: the entry carries the
      // change, so the step keeps going through the browser and takes only the handler's words.
      const joined = top.pushedAt === undefined ? joinSteps(top, step) : { ...top, label: step.label };
      commit({ steps: [...current.steps.slice(0, -1), joined], done: current.done });
      return;
    }
    commit(withStep(current, step));
    openGesture();
  };
  return {
    record: (step) => {
      if (!replayingRef.current) {
        joinGesture(step);
      }
    },
    recordPush: (index, label, travel) => {
      const current = stackRef.current;
      const top = nextUndo(current);
      if (gestureOpenRef.current && top !== null && current.done === current.steps.length && top.pushedAt === undefined) {
        commit({ steps: [...current.steps.slice(0, -1), { ...top, undo: travel.back, redo: travel.forward, pushedAt: index }], done: current.done });
        return;
      }
      commit(withStep(current, { label, undo: travel.back, redo: travel.forward, pushedAt: index }));
      openGesture();
    },
    undo: () => {
      const step = nextUndo(stackRef.current);
      if (step === null) {
        return;
      }
      if (step.pushedAt !== undefined) {
        // The stack moves when the browser says it went back.
        step.undo();
        return;
      }
      commit({ ...stackRef.current, done: stackRef.current.done - 1 });
      replay(step.undo);
    },
    redo: () => {
      const step = nextRedo(stackRef.current);
      if (step === null) {
        return;
      }
      if (step.pushedAt !== undefined) {
        step.redo();
        return;
      }
      commit({ ...stackRef.current, done: stackRef.current.done + 1 });
      replay(step.redo);
    },
    undoLabel: nextUndo(stack)?.label ?? null,
    redoLabel: nextRedo(stack)?.label ?? null,
    browserMoved: (index, forward) => {
      const current = stackRef.current;
      const next = forward ? afterBrowserForward(current, index) : afterBrowserBack(current, index);
      if (next !== current) {
        commit(next);
      }
    },
    dropRedo: () => {
      const next = withoutRedo(stackRef.current);
      if (next !== stackRef.current) {
        commit(next);
      }
    },
  };
};

export const GraphHistoryContext = createContext<GraphHistory | null>(null);

/**
 * The stack of the graph this component draws or holds state for: the one an enclosing card or
 * page provides through `GraphHistoryContext`, else one of this component's own. A component that
 * provides it calls this once and hands the result down.
 */
export const useGraphHistory = (): GraphHistory => {
  const enclosing = useContext(GraphHistoryContext);
  const own = useOwnGraphHistory();
  return enclosing ?? own;
};

export const depthStepLabel = (hops: FocusHops): string => (hops === 'all' ? t`draw every link` : t`depth ${hops}`);

/** A label written as a button's, its first letter lowered to follow "Undo: ". */
export const stepLabelOf = (label: string): string => label.charAt(0).toLocaleLowerCase() + label.slice(1);

const UNDO_ACTION_ID = 'undo';
const REDO_ACTION_ID = 'redo';

export const graphHistoryActions = (history: GraphHistory): Array<ToolbarAction> => {
  const { undoLabel, redoLabel } = history;
  return [
    {
      id: UNDO_ACTION_ID,
      group: 'history',
      priority: 100,
      pinned: true,
      label: undoLabel === null ? t`Undo` : t`Undo: ${undoLabel}`,
      icon: <Undo2 className="size-4" aria-hidden />,
      shortcut: 'undo',
      disabledReason: undoLabel === null ? t`Nothing to undo` : undefined,
      onSelect: history.undo,
    },
    {
      id: REDO_ACTION_ID,
      group: 'history',
      priority: 99,
      pinned: true,
      label: redoLabel === null ? t`Redo` : t`Redo: ${redoLabel}`,
      icon: <Redo2 className="size-4" aria-hidden />,
      shortcut: 'redo',
      disabledReason: redoLabel === null ? t`Nothing to redo` : undefined,
      onSelect: history.redo,
    },
  ];
};
