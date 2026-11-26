/** One change of a graph's view the reader may take back. */
export interface GraphStep {
  /** The change in a few lowercase words, after "Undo: " or "Redo: ". */
  label: string,
  undo: () => void,
  redo: () => void,
  /** The browser history entry the change pushed: its undo and redo then go through the browser's Back and Forward. */
  pushedAt?: number,
}

/** The steps in the order they were made; the first `done` are in force, the rest wait for a redo. */
export interface GraphStack {
  steps: ReadonlyArray<GraphStep>,
  done: number,
}

export const EMPTY_GRAPH_STACK: GraphStack = { steps: [], done: 0 };

export const MAX_GRAPH_STEPS = 100;

/** A new step drops every step waiting for a redo, as a new history entry drops the browser's Forward. */
export const withStep = (stack: GraphStack, step: GraphStep): GraphStack => {
  const steps = [...stack.steps.slice(0, stack.done), step].slice(-MAX_GRAPH_STEPS);
  return { steps, done: steps.length };
};

export const withoutRedo = (stack: GraphStack): GraphStack => (
  stack.done === stack.steps.length ? stack : { steps: stack.steps.slice(0, stack.done), done: stack.done }
);

export const nextUndo = (stack: GraphStack): GraphStep | null => (stack.done > 0 ? stack.steps[stack.done - 1] ?? null : null);

export const nextRedo = (stack: GraphStack): GraphStep | null => stack.steps[stack.done] ?? null;

/** Several changes one gesture made, taken back and given back as one. */
export const joinSteps = (first: GraphStep, second: GraphStep): GraphStep => ({
  label: first.label,
  undo: () => {
    second.undo();
    first.undo();
  },
  redo: () => {
    first.redo();
    second.redo();
  },
});

/**
 * The browser went back to entry `index`. When it left only the last step's entry, that step waits
 * for a redo, as after the Undo button. Otherwise the steps made since that entry leave the stack:
 * the entry the browser shows holds its own state, which replaying them would overwrite.
 */
export const afterBrowserBack = (stack: GraphStack, index: number): GraphStack => {
  const earliest = stack.steps.slice(0, stack.done).findIndex((step) => step.pushedAt !== undefined && step.pushedAt > index);
  if (earliest === -1) {
    return stack;
  }
  if (earliest === stack.done - 1) {
    return { ...stack, done: earliest };
  }
  return { steps: stack.steps.slice(0, earliest), done: earliest };
};

/** The browser went forward to entry `index`: the step waiting for a redo that pushed it is given back, any other redo is dropped. */
export const afterBrowserForward = (stack: GraphStack, index: number): GraphStack => (
  nextRedo(stack)?.pushedAt === index ? { ...stack, done: stack.done + 1 } : withoutRedo(stack)
);
