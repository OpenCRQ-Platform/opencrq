import { describe, expect, it, vi } from 'vitest';
import type { GraphStep } from './graph-history-utils';
import { afterBrowserBack, afterBrowserForward, EMPTY_GRAPH_STACK, joinSteps, MAX_GRAPH_STEPS, nextRedo, nextUndo, withoutRedo, withStep } from './graph-history-utils';

const step = (label: string, pushedAt?: number): GraphStep => ({ label, undo: vi.fn(), redo: vi.fn(), pushedAt });

const stackOf = (...steps: Array<GraphStep>) => steps.reduce(withStep, EMPTY_GRAPH_STACK);

describe('withStep', () => {
  it('drops the steps waiting for a redo', () => {
    const stack = { ...stackOf(step('a'), step('b')), done: 1 };

    const next = withStep(stack, step('c'));

    expect(next.steps.map((kept) => kept.label)).toEqual(['a', 'c']);
    expect(nextRedo(next)).toBeNull();
  });

  it('keeps the last steps only', () => {
    const stack = stackOf(...Array.from({ length: MAX_GRAPH_STEPS + 2 }, (_, index) => step(`${index}`)));

    expect(stack.steps).toHaveLength(MAX_GRAPH_STEPS);
    expect(stack.steps[0]?.label).toBe('2');
    expect(nextUndo(stack)?.label).toBe(`${MAX_GRAPH_STEPS + 1}`);
  });
});

describe('withoutRedo', () => {
  it('leaves a stack with nothing to redo as it is', () => {
    const stack = stackOf(step('a'));

    expect(withoutRedo(stack)).toBe(stack);
  });
});

describe('joinSteps', () => {
  it('undoes the later change first and redoes the earlier first, under the earlier label', () => {
    const calls: Array<string> = [];
    const first: GraphStep = { label: 'hide Applications', undo: () => calls.push('undo first'), redo: () => calls.push('redo first') };
    const second: GraphStep = { label: 'clear the selection', undo: () => calls.push('undo second'), redo: () => calls.push('redo second') };

    const joined = joinSteps(first, second);
    joined.undo();
    joined.redo();

    expect(joined.label).toBe('hide Applications');
    expect(calls).toEqual(['undo second', 'undo first', 'redo first', 'redo second']);
  });
});

describe('afterBrowserBack', () => {
  it('keeps the step whose entry the browser left for a redo when it is the last one', () => {
    const stack = stackOf(step('hide'), step('view', 1));

    const next = afterBrowserBack(stack, 0);

    expect(next.done).toBe(1);
    expect(nextRedo(next)?.label).toBe('view');
  });

  it('drops the steps made on the entry left without replaying them', () => {
    const later = step('hide');
    const stack = stackOf(step('pin'), step('view', 1), later);

    const next = afterBrowserBack(stack, 0);

    expect(next.steps.map((kept) => kept.label)).toEqual(['pin']);
    expect(nextRedo(next)).toBeNull();
    expect(later.undo).not.toHaveBeenCalled();
  });

  it('leaves the stack alone when no step pushed an entry after the one reached', () => {
    const stack = stackOf(step('view', 1), step('hide'));

    expect(afterBrowserBack(stack, 1)).toBe(stack);
  });
});

describe('afterBrowserForward', () => {
  it('gives back the step that pushed the entry reached', () => {
    const stack = { ...stackOf(step('view', 1), step('depth', 2)), done: 1 };

    expect(afterBrowserForward(stack, 2).done).toBe(2);
  });

  it('drops the redo when the entry reached is none of its steps', () => {
    const stack = { ...stackOf(step('view', 1), step('hide')), done: 1 };

    const next = afterBrowserForward(stack, 2);

    expect(next.steps).toHaveLength(1);
    expect(nextRedo(next)).toBeNull();
  });
});
