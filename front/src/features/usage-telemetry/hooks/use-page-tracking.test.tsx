/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { act, cleanup, waitFor } from '@testing-library/react';
import type * as Router from '@tanstack/react-router';
import { StrictMode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TrpcAnswers } from '../../../providers/trpc-test-harness';

const matches: Array<{ fullPath: string }> = [];
const location = { pathname: '/platform/security' };
const listeners: Array<() => void> = [];

// The router is one object for the life of the app, as `useRouter` hands it over.
const routerStub = {
  state: { location, matches },
  subscribe: (_event: string, listener: () => void) => {
    listeners.push(listener);
    return () => undefined;
  },
};

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<typeof Router>(),
  useRouter: () => routerStub,
}));

const { FAILED, renderWithTrpc } = await import('../../../providers/trpc-test-harness');
const { UsagePageTracker } = await import('../components/usage-page-tracker');

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  listeners.length = 0;
});

const SEND_EVERY_MS = 60_000;

const status = (state: 'disabled' | 'sending') => ({ state, lastSuccessAt: null });

const render = (state: 'disabled' | 'sending' | typeof FAILED) => {
  matches.splice(0, matches.length, { fullPath: '/platform/security' });
  location.pathname = '/platform/security';
  const answers: TrpcAnswers = { 'usageTelemetry.getStatus': typeof state === 'string' ? status(state) : FAILED, 'usageTelemetry.recordPageOpens': null };
  // StrictMode runs every effect twice, as the development build does.
  return { ...renderWithTrpc(<StrictMode><UsagePageTracker /></StrictMode>, { answers }), answers };
};

const open = (pathname: string, fullPath: string) => {
  location.pathname = pathname;
  matches.splice(0, matches.length, { fullPath });
  act(() => listeners.forEach((listener) => listener()));
};

// In steps, each its own `act`: React holds the state set inside one until it ends, and the hook's
// timers are armed by that state.
const advance = async (ms: number) => {
  for (let elapsed = 0; elapsed < ms; elapsed += 10_000) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(10_000, ms - elapsed));
    });
  }
};

/** Past the first status read, which arms the timers of the hook. */
const firstReadDone = async (calls: ReturnType<typeof render>['calls']) => {
  await waitFor(() => expect(calls.some(({ path }) => path === 'usageTelemetry.getStatus')).toBe(true));
  await advance(100);
};

const batches = (calls: ReturnType<typeof render>['calls']) => calls.filter(({ path }) => path === 'usageTelemetry.recordPageOpens');

describe('usePageTracking', () => {
  it('should send the pages opened in one batch on a timer, as route identifiers only', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = render('sending');
    await waitFor(() => expect(calls.some(({ path }) => path === 'usageTelemetry.getStatus')).toBe(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    location.pathname = '/tenant-id-value/risk-scenarios/some-id';
    matches.splice(0, matches.length, { fullPath: '/platform/security/users/$userId' });
    act(() => listeners.forEach((listener) => listener()));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    });

    const [batch] = batches(calls);
    expect(batches(calls)).toHaveLength(1);
    expect(batch?.input).toEqual({ pages: [{ page: '/platform/security', count: 1 }, { page: '/platform/security/users/$userId', count: 1 }] });
    expect(JSON.stringify(batch?.input)).not.toContain('tenant-id-value');
  });

  it('should send the held pages as the page is hidden, before the timer, in a call that survives a reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = render('sending');
    await firstReadDone(calls);
    open('/tenant-id-value/risk-scenarios', '/platform/security/users/$userId');
    expect(batches(calls)).toHaveLength(0);

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(0);
      });
    } finally {
      visibility.mockRestore();
    }

    expect(batches(calls)).toHaveLength(1);
    expect(batches(calls)[0]).toMatchObject({ keepalive: true, input: { pages: [{ page: '/platform/security', count: 1 }, { page: '/platform/security/users/$userId', count: 1 }] } });
  });

  it('should send nothing while the operator has turned the telemetry off', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = render('disabled');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEND_EVERY_MS * 3);
    });

    expect(batches(calls)).toHaveLength(0);
  });

  it('should ask for the status at a bounded rate, however long the page stays open and wherever the reader goes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = render('sending');
    await waitFor(() => expect(calls.some(({ path }) => path === 'usageTelemetry.getStatus')).toBe(true));
    open('/tenant-id-value/risk-scenarios', '/platform/security/users/$userId');
    await advance(SEND_EVERY_MS * 10);

    const reads = calls.filter(({ path }) => path === 'usageTelemetry.getStatus').length;
    expect(reads).toBeGreaterThan(1);
    expect(reads).toBeLessThan(5);
  });

  it('should retry a failed status read, then send the pages held meanwhile', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls, answers } = render(FAILED);
    await firstReadDone(calls);
    await advance(SEND_EVERY_MS * 2);
    expect(batches(calls)).toHaveLength(0);

    answers['usageTelemetry.getStatus'] = status('sending');
    await advance(SEND_EVERY_MS * 3);

    expect(JSON.stringify(batches(calls).map(({ input }) => input))).toContain('/platform/security');
  });

  it('should stop sending once a later read says the operator turned the telemetry off', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls, answers } = render('sending');
    await firstReadDone(calls);
    await advance(SEND_EVERY_MS * 2);
    expect(batches(calls)).toHaveLength(1);

    answers['usageTelemetry.getStatus'] = status('disabled');
    await advance(SEND_EVERY_MS * 6);
    const before = batches(calls).length;
    open('/other', '/platform/security/users/$userId');
    await advance(SEND_EVERY_MS * 3);

    expect(batches(calls)).toHaveLength(before);
  });
});
