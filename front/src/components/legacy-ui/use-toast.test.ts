/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast, useToast } from './use-toast';

const TOAST_REMOVE_DELAY = 1000000;

beforeEach(() => {
  vi.useFakeTimers();
});

// The store lives at module level and the worker shares its registry, so each test leaves it empty.
afterEach(() => {
  const { result } = renderHook(() => useToast());
  act(() => {
    result.current.dismiss();
    vi.runAllTimers();
  });
  cleanup();
  vi.useRealTimers();
});

describe('toast store', () => {
  it('should expose a created toast, open, to every subscriber', () => {
    const { result } = renderHook(() => useToast());

    act(() => {
      toast({ description: 'Saved.' });
    });

    expect(result.current.toasts).toHaveLength(1);
    expect(result.current.toasts[0]).toMatchObject({ description: 'Saved.', open: true });
  });

  it('should keep only the newest toast beyond the limit', () => {
    const { result } = renderHook(() => useToast());

    act(() => {
      toast({ description: 'first' });
      toast({ description: 'second' });
    });

    expect(result.current.toasts.map((item) => item.description)).toEqual(['second']);
  });

  it('should close the toast whose dismiss was called', () => {
    const { result } = renderHook(() => useToast());
    let dismiss = () => {};

    act(() => {
      ({ dismiss } = toast({ description: 'Saved.' }));
    });
    act(() => {
      dismiss();
    });

    expect(result.current.toasts[0]?.open).toBe(false);
  });

  it('should close every toast when dismiss is called without an id', () => {
    const { result } = renderHook(() => useToast());

    act(() => {
      toast({ description: 'Saved.' });
    });
    act(() => {
      result.current.dismiss();
    });

    expect(result.current.toasts.every((item) => item.open === false)).toBe(true);
  });

  it('should close only the toast named by the id given to dismiss', () => {
    const { result } = renderHook(() => useToast());
    let id = '';

    act(() => {
      ({ id } = toast({ description: 'Saved.' }));
    });
    act(() => {
      result.current.dismiss('another-id');
    });
    expect(result.current.toasts[0]?.open).toBe(true);

    act(() => {
      result.current.dismiss(id);
    });
    expect(result.current.toasts[0]?.open).toBe(false);
  });

  it('should merge the props given to update into the same toast', () => {
    const { result } = renderHook(() => useToast());
    let handle: ReturnType<typeof toast> | undefined;

    act(() => {
      handle = toast({ description: 'Saving.' });
    });
    act(() => {
      handle?.update({ id: 'ignored', description: 'Saved.' });
    });

    expect(result.current.toasts).toHaveLength(1);
    expect(result.current.toasts[0]).toMatchObject({ id: handle?.id, description: 'Saved.', open: true });
  });

  it('should dismiss through the onOpenChange callback the toast carries', () => {
    const { result } = renderHook(() => useToast());

    act(() => {
      toast({ description: 'Saved.' });
    });
    act(() => {
      result.current.toasts[0]?.onOpenChange?.(false);
    });

    expect(result.current.toasts[0]?.open).toBe(false);
  });

  it('should remove a dismissed toast once the removal delay has passed', () => {
    const { result } = renderHook(() => useToast());

    act(() => {
      toast({ description: 'Saved.' });
    });
    act(() => {
      result.current.dismiss();
    });
    act(() => {
      vi.advanceTimersByTime(TOAST_REMOVE_DELAY - 1);
    });
    expect(result.current.toasts).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.toasts).toHaveLength(0);
  });
});
