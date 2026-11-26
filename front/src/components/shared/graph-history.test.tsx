/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { act, renderHook } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { useGraphHistory } from './graph-history';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const step = (label: string) => ({ label, undo: vi.fn(), redo: vi.fn() });

describe('useGraphHistory', () => {
  it('makes one step of the changes one gesture records, undone in reverse order', () => {
    const { result } = renderHook(() => useGraphHistory());
    const hide = step('hide Applications');
    const clear = step('clear the selection');

    act(() => {
      result.current.record(hide);
      result.current.record(clear);
    });
    act(() => result.current.undo());

    expect(clear.undo).toHaveBeenCalledBefore(hide.undo);
    expect(result.current.undoLabel).toBeNull();
    expect(result.current.redoLabel).toBe('hide Applications');
  });

  it('keeps a step the router pushed going through the browser when the handler records after the push', () => {
    const { result } = renderHook(() => useGraphHistory());
    const travel = { back: vi.fn(), forward: vi.fn() };
    const switchView = step('switch to layers');

    act(() => {
      result.current.recordPush(1, 'switch the view', travel);
      result.current.record(switchView);
    });
    expect(result.current.undoLabel).toBe('switch to layers');

    act(() => result.current.undo());
    expect(travel.back).toHaveBeenCalledOnce();
    expect(switchView.undo).not.toHaveBeenCalled();
    expect(result.current.undoLabel).toBe('switch to layers');

    act(() => result.current.browserMoved(0, false));
    expect(result.current.redoLabel).toBe('switch to layers');
  });

  it('records nothing while a step is undone', () => {
    const { result } = renderHook(() => useGraphHistory());
    const undoing = { label: 'pin Billing', undo: () => result.current.record(step('pin Billing again')), redo: vi.fn() };

    act(() => result.current.record(undoing));
    act(() => result.current.undo());

    expect(result.current.undoLabel).toBeNull();
    expect(result.current.redoLabel).toBe('pin Billing');
  });
});
