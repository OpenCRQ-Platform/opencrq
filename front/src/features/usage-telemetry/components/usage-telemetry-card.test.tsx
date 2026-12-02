/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { USAGE_STATUS_REFRESH_MS } from '../usage-status-refresh';
import { UsageTelemetryCard } from './usage-telemetry-card';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderCard = (status: { state: string, lastSuccessAt: string | null }) =>
  renderWithTrpc(<UsageTelemetryCard />, { answers: { 'usageTelemetry.getStatus': status } });

describe('UsageTelemetryCard', () => {
  it.each([
    ['disabled', 'Disabled'],
    ['not_sent_yet', 'Not sent yet'],
    ['late', 'Late'],
    ['sending', 'Enabled'],
    ['collector_unreachable', 'Collector unreachable'],
    ['export_failed', 'Export failed'],
  ])('should show the %s state as %s', async (state, label) => {
    renderCard({ state, lastSuccessAt: null });

    expect(await screen.findByText(label)).toBeDefined();
  });

  it('should say when the last export reached the collector', async () => {
    renderCard({ state: 'sending', lastSuccessAt: '2026-11-30T08:00:00.000Z' });

    expect(await screen.findByText(/2026/)).toBeDefined();
    expect(screen.queryByText('No export has reached the collector yet.')).toBeNull();
  });

  it('should leave the date empty while no export has reached the collector', async () => {
    renderCard({ state: 'collector_unreachable', lastSuccessAt: null });

    expect(await screen.findByText('Collector unreachable')).toBeDefined();
    expect(screen.queryByText(/2026/)).toBeNull();
  });

  it('should show no figure the telemetry counts, no instance identifier and no tag', async () => {
    renderCard({ state: 'sending', lastSuccessAt: '2026-11-30T08:00:00.000Z' });

    await screen.findByText('Enabled');
    expect(screen.queryByText(/_count|_by_day|instance|tag/i)).toBeNull();
  });

  it('should ask for the status again while it stays on screen, so a late export shows without another event', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = renderCard({ state: 'sending', lastSuccessAt: null });
    await screen.findByText('Enabled');
    const reads = () => calls.filter(({ path }) => path === 'usageTelemetry.getStatus').length;
    const before = reads();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(USAGE_STATUS_REFRESH_MS);
    });

    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });
});
