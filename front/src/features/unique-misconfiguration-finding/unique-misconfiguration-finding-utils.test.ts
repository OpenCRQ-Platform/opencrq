import { describe, expect, it } from 'vitest';
import { monthlyTestSeries, scenariosOfLevers } from './unique-misconfiguration-finding-utils';

describe('scenariosOfLevers', () => {
  it('should keep each scenario once, in the order the levers list them', () => {
    expect(scenariosOfLevers([
      { id: 's1', name: 'Partner contracts', organizationId: 'o0', aleMean: 412_000 },
      { id: 's2', name: 'Accounting exports', organizationId: 'o1', aleMean: null },
      { id: 's1', name: 'Partner contracts', organizationId: 'o0', aleMean: 412_000 },
    ])).toEqual([
      { id: 's1', name: 'Partner contracts', organizationId: 'o0', aleMean: 412_000 },
      { id: 's2', name: 'Accounting exports', organizationId: 'o1', aleMean: null },
    ]);
  });
});

describe('monthlyTestSeries', () => {
  it('should lay twelve months out to the current one, oldest first, a month without a run at zero', () => {
    const series = monthlyTestSeries([
      { month: '2026-12', failed: 2, passed: 3 },
      { month: '2026-01', failed: 1, passed: 0 },
      { month: '2025-11', failed: 9, passed: 9 },
    ], new Date(2026, 11, 11));

    expect(series).toHaveLength(12);
    expect(series.at(0)).toEqual({ month: '2026-01', failed: 1, passed: 0 });
    expect(series.at(1)).toEqual({ month: '2026-02', failed: 0, passed: 0 });
    expect(series.at(-1)).toEqual({ month: '2026-12', failed: 2, passed: 3 });
  });

  it('should cross a year back from January', () => {
    expect(monthlyTestSeries([], new Date(2027, 0, 3)).map((row) => row.month).slice(0, 2)).toEqual(['2026-02', '2026-03']);
  });
});
