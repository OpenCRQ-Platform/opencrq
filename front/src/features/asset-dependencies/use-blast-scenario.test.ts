/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useBlastScenario } from './use-blast-scenario';

const setup = (remembered: 'columns' | 'layered' | 'blast', failing: Array<string> = []) => {
  const rememberView = vi.fn();
  const setFailing = vi.fn();
  const hook = renderHook((props: { failing: Array<string> }) => useBlastScenario({ remembered, rememberView, failing: props.failing, setFailing }), {
    initialProps: { failing },
  });
  return { hook, rememberView, setFailing };
};

describe('useBlastScenario', () => {
  it('opens on the remembered view, never on a blast radius a past visit left', () => {
    expect(setup('layered').hook.result.current.layout).toBe('layered');
    expect(setup('blast').hook.result.current.layout).toBe('columns');
  });

  it('opens on the blast radius when the address names failing assets', () => {
    expect(setup('columns', ['a']).hook.result.current.layout).toBe('blast');
  });

  it('never remembers the blast radius as the view of the page', () => {
    const { hook, rememberView } = setup('layered');

    act(() => hook.result.current.switchView('blast'));

    expect(hook.result.current.layout).toBe('blast');
    expect(hook.result.current.previousView).toBe('layered');
    expect(rememberView).not.toHaveBeenCalled();
  });

  it('shows a scenario through the address and ends it by emptying it and resetting its reach', () => {
    const { hook, setFailing } = setup('columns');

    act(() => hook.result.current.show(['a', 'b']));
    expect(setFailing).toHaveBeenLastCalledWith(['a', 'b'], undefined);

    act(() => hook.result.current.leave());
    expect(setFailing).toHaveBeenLastCalledWith([], 'all');
    expect(hook.result.current.layout).toBe('columns');
  });

  it('carries the depth of a focus into the blast radius it opens', () => {
    const { hook, setFailing } = setup('columns');

    act(() => hook.result.current.show(['a'], 3));

    expect(setFailing).toHaveBeenLastCalledWith(['a'], 3);
  });

  it('resets the reach when a view other than the blast radius is chosen while assets are failing', () => {
    const { hook, setFailing } = setup('columns', ['a']);

    act(() => hook.result.current.switchView('layered'));

    expect(setFailing).toHaveBeenLastCalledWith([], 'all');
  });
});
