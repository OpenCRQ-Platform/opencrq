import { describe, expect, it } from 'vitest';
import type { CriticalCveRemediationRow } from './patch-delays-from-findings';
import { patchDelaysFromFindings } from './patch-delays-from-findings';

const DAY = 86_400_000;
const now = new Date('2026-12-01T12:00:00Z');
const daysAgo = (days: number): Date => new Date(now.getTime() - days * DAY);

const fixed = (startedDaysAgo: number, fixedDaysAgo: number): CriticalCveRemediationRow => ({
  startedAt: daysAgo(startedDaysAgo),
  state: 'dismissed',
  closedAt: daysAgo(fixedDaysAgo),
});
const open = (startedDaysAgo: number): CriticalCveRemediationRow => ({ startedAt: daysAgo(startedDaysAgo), state: 'applicable', closedAt: null });

describe('patchDelaysFromFindings', () => {
  it('measures a fix from its start to its closing and an open flaw from its start to now', () => {
    expect(patchDelaysFromFindings([fixed(40, 10), open(25)], now)).toEqual({ closedDays: [30], openAgesDays: [25] });
  });

  it('rounds to whole days', () => {
    const rows: Array<CriticalCveRemediationRow> = [
      { startedAt: new Date(now.getTime() - 10.4 * DAY), state: 'applicable', closedAt: null },
      { startedAt: new Date(now.getTime() - 10.6 * DAY), state: 'applicable', closedAt: null },
    ];
    expect(patchDelaysFromFindings(rows, now)?.openAgesDays).toEqual([10, 11]);
  });

  it('keeps only the fixes of the last 365 days', () => {
    const result = patchDelaysFromFindings([fixed(500, 366), fixed(400, 365), fixed(100, 20)], now);
    expect(result).toEqual({ closedDays: [35, 80], openAgesDays: [] });
  });

  it('never reports a negative delay', () => {
    const result = patchDelaysFromFindings([fixed(5, 8), { startedAt: daysAgo(-3), state: 'applicable', closedAt: null }], now);
    expect(result).toEqual({ closedDays: [0], openAgesDays: [0] });
  });

  it('returns undefined with no fixed and no open flaw', () => {
    expect(patchDelaysFromFindings([], now)).toBeUndefined();
  });

  it('leaves out a dismissed flaw with no closing date', () => {
    expect(patchDelaysFromFindings([{ startedAt: daysAgo(10), state: 'dismissed', closedAt: null }], now)).toBeUndefined();
  });
});
