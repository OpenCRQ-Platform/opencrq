import { describe, expect, it } from 'vitest';
import {
  byObservationReading,
  matchesObservationChip,
  observationChipCount,
  observationChipsOf,
  observationSourceSlug,
  observationStackSources,
  observationWhere,
  reportingSourceNamesOf,
} from './observations-utils';

const location = { locationUrl: null, locationPort: null, locationProtocol: null, locationPath: null };

describe('observationWhere', () => {
  it('reads a URL first, then the port and protocol, then a path', () => {
    expect(observationWhere({ ...location, locationUrl: 'https://partners.example.com/backup/', locationPort: 443, locationPath: '/backup' })).toBe('https://partners.example.com/backup/');
    expect(observationWhere({ ...location, locationPort: 8443, locationProtocol: 'tcp', locationPath: '/old' })).toBe('8443/tcp');
    expect(observationWhere({ ...location, locationPort: 22 })).toBe('22');
    expect(observationWhere({ ...location, locationPath: 'package-lock.json' })).toBe('package-lock.json');
    expect(observationWhere(location)).toBeNull();
  });
});

describe('reportingSourceNamesOf', () => {
  it('should name each sender once, then each tool a pushed observation names', () => {
    expect(reportingSourceNamesOf([
      { sourceName: 'xtm_one', subSourceName: 'wiz' },
      { sourceName: 'microsoft_graph', subSourceName: null },
      { sourceName: 'xtm_one', subSourceName: 'github' },
      { sourceName: null, subSourceName: null },
    ])).toEqual(['xtm_one', 'microsoft_graph', 'wiz', 'github']);
  });
});

describe('observationSourceSlug', () => {
  it('draws an XTM One push with its own mark, and no connector for a person or a deleted connector', () => {
    expect(observationSourceSlug('xtm_one')).toBe('xtmone');
    expect(observationSourceSlug('openaev')).toBe('openaev');
    expect(observationSourceSlug('manual')).toBeNull();
    expect(observationSourceSlug('unknown')).toBeNull();
  });

  it('stacks each connector once, whatever number of observations it holds', () => {
    expect(observationStackSources(['openaev', 'openaev', 'xtm_one', 'manual'])).toEqual(['openaev', 'xtmone']);
  });
});

describe('the chips', () => {
  const open = { status: 'open', result: 'fail' } as const;
  const passed = { status: 'open', result: 'pass' } as const;
  const retired = { status: 'retired', result: 'pass' } as const;

  it('offer Failed and Passed on an expectation only', () => {
    expect(observationChipsOf(true)).toEqual(['all', 'open', 'closed', 'fail', 'pass']);
    expect(observationChipsOf(false)).toEqual(['all', 'open', 'closed']);
  });

  it('count every closing status as closed', () => {
    const observations = [open, passed, retired, { status: 'fixed', result: null } as const, { status: 'not_reported', result: null } as const];
    expect(observationChipCount(observations, 'all')).toBe(5);
    expect(observationChipCount(observations, 'open')).toBe(2);
    expect(observationChipCount(observations, 'closed')).toBe(3);
    expect(observationChipCount(observations, 'fail')).toBe(1);
    expect(observationChipCount(observations, 'pass')).toBe(2);
    expect(matchesObservationChip(retired, 'open')).toBe(false);
  });
});

describe('byObservationReading', () => {
  it('puts the open first, then the failed, then the newest', () => {
    const rows = [
      { id: 'closed', status: 'retired', result: 'fail', observedAt: '2026-12-12T00:00:00Z' },
      { id: 'passed-new', status: 'open', result: 'pass', observedAt: '2026-12-11T00:00:00Z' },
      { id: 'failed-old', status: 'open', result: 'fail', observedAt: '2026-11-01T00:00:00Z' },
      { id: 'failed-new', status: 'open', result: 'fail', observedAt: '2026-12-09T00:00:00Z' },
      { id: 'passed-old', status: 'open', result: 'pass', observedAt: '2026-10-01T00:00:00Z' },
    ] as const;
    expect([...rows].sort(byObservationReading).map((row) => row.id)).toEqual(['failed-new', 'failed-old', 'passed-new', 'passed-old', 'closed']);
  });
});
