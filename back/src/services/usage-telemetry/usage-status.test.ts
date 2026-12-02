import { describe, expect, it } from 'vitest';
import { LATE_MARGIN_MS } from './usage-schedule';
import { usageTelemetryStatusOf } from './usage-status';

const HOUR_MS = 60 * 60 * 1000;
const NOW = new Date('2026-12-01T12:00:00.000Z');
const INTERVAL_MS = 6 * HOUR_MS;

const attemptedAgo = (ms: number, outcome: 'sent' | 'unreachable' | 'failed', lastSuccessAt?: string) => ({
  outcome,
  attemptedAt: new Date(NOW.getTime() - ms).toISOString(),
  ...(lastSuccessAt ? { lastSuccessAt } : {}),
});

describe('usageTelemetryStatusOf', () => {
  it('reads disabled from the configuration, whatever the sender last wrote', () => {
    const stored = attemptedAgo(HOUR_MS, 'sent', '2026-12-01T11:00:00.000Z');

    expect(usageTelemetryStatusOf({ enabled: false, stored, now: NOW, intervalMs: INTERVAL_MS }))
      .toEqual({ state: 'disabled', lastSuccessAt: '2026-12-01T11:00:00.000Z' });
  });

  it('reads not sent yet before the first attempt', () => {
    expect(usageTelemetryStatusOf({ enabled: true, stored: undefined, now: NOW, intervalMs: INTERVAL_MS }))
      .toEqual({ state: 'not_sent_yet', lastSuccessAt: null });
  });

  it('reads late once the last attempt is older than the interval plus the margin, and not before', () => {
    const justInTime = attemptedAgo(INTERVAL_MS + LATE_MARGIN_MS, 'sent');
    const tooOld = attemptedAgo(INTERVAL_MS + LATE_MARGIN_MS + 1, 'sent');

    expect(usageTelemetryStatusOf({ enabled: true, stored: justInTime, now: NOW, intervalMs: INTERVAL_MS }).state).toBe('sending');
    expect(usageTelemetryStatusOf({ enabled: true, stored: tooOld, now: NOW, intervalMs: INTERVAL_MS }).state).toBe('late');
  });

  it('reads the outcome of a recent attempt, with the date of the last export that got through', () => {
    const stored = attemptedAgo(HOUR_MS, 'unreachable', '2026-11-30T08:00:00.000Z');

    expect(usageTelemetryStatusOf({ enabled: true, stored, now: NOW, intervalMs: INTERVAL_MS }))
      .toEqual({ state: 'collector_unreachable', lastSuccessAt: '2026-11-30T08:00:00.000Z' });
    expect(usageTelemetryStatusOf({ enabled: true, stored: attemptedAgo(HOUR_MS, 'sent'), now: NOW, intervalMs: INTERVAL_MS }).state).toBe('sending');
  });

  it('reads a failed attempt as an export that failed inside OpenCRQ, not as the collector being unreachable', () => {
    const stored = attemptedAgo(HOUR_MS, 'failed', '2026-11-30T08:00:00.000Z');

    expect(usageTelemetryStatusOf({ enabled: true, stored, now: NOW, intervalMs: INTERVAL_MS }))
      .toEqual({ state: 'export_failed', lastSuccessAt: '2026-11-30T08:00:00.000Z' });
  });

  it('reads a failed attempt too old to be the last of a running sender as late', () => {
    const stored = attemptedAgo(INTERVAL_MS + LATE_MARGIN_MS + 1, 'failed');

    expect(usageTelemetryStatusOf({ enabled: true, stored, now: NOW, intervalMs: INTERVAL_MS }).state).toBe('late');
  });
});
