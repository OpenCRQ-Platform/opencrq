/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantProvider } from '../../../providers/tenant-provider';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { IntegrationsHero } from './integrations-hero';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const SNAPSHOT = { configuredConnectors: 1, queuedRuns: 0, runningNow: 0, streamCatchupPercent: null, workerAnswering: true };

const renderHero = (recordsAt: (call: number) => number) => {
  let recordCalls = 0;
  const rendered = renderWithTrpc(
    <TenantProvider tenantId="tenant-1">
      <IntegrationsHero />
    </TenantProvider>,
    {
      answers: {
        'connectors.getPipelineSnapshot': SNAPSHOT,
        'connectors.getRecordsIngested': () => recordsAt(recordCalls++),
      },
    },
  );
  const callsOf = (path: string) => rendered.calls.filter((call) => call.path === path).length;
  return { callsOf };
};

const advance = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

describe('IntegrationsHero', () => {
  it('should poll the records ingested every 30 s and the rest of the pipeline every 5 s', async () => {
    const { callsOf } = renderHero(() => 1_000);
    await advance(0);
    expect(callsOf('connectors.getPipelineSnapshot')).toBe(1);
    expect(callsOf('connectors.getRecordsIngested')).toBe(1);

    await advance(29_000);
    expect(callsOf('connectors.getPipelineSnapshot')).toBe(6);
    expect(callsOf('connectors.getRecordsIngested')).toBe(1);

    await advance(1_000);
    expect(callsOf('connectors.getRecordsIngested')).toBe(2);
  });

  it('should derive the ingestion rate from two samples of the records ingested, not of the snapshot', async () => {
    renderHero((call) => 1_000 + call * 300);
    await advance(0);
    expect(screen.getByText('1K')).toBeTruthy();

    // The refetch fires at 30 s, and its answer renders on a later tick.
    await advance(30_050);
    expect(screen.getByText('1.3K')).toBeTruthy();
    expect(screen.getByText('10/s')).toBeTruthy();
  });
});
