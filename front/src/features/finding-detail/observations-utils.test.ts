import { describe, expect, it } from 'vitest';
import {
  byObservationReading,
  matchesObservationChip,
  observationChipCount,
  observationChipsOf,
  observationMetadataLine,
  observationMetadataParts,
  observationResultRank,
  observationSourceSlug,
  observationStackSources,
  reportingSourceNamesOf,
} from './observations-utils';

const formatters = { yes: 'Yes', no: 'No', formatDate: (date: string) => `on ${date.slice(0, 10)}` };

describe('observationMetadataParts', () => {
  it('keeps the order the source sent and reads each value as its type says', () => {
    const parts = observationMetadataParts([
      { label: 'Port', value: '443', type: 'number' },
      { label: 'Exposed', value: 'true', type: 'boolean' },
      { label: 'Patched', value: 'false', type: 'boolean' },
      { label: 'Seen', value: '2026-12-10T08:00:00Z', type: 'date' },
      { label: 'Seen at', value: 'yesterday', type: 'date' },
      { label: 'Host', value: 'db-1', type: 'text' },
    ], formatters);

    expect(parts.map(({ label, text }) => `${label}=${text}`)).toEqual([
      'Port=443', 'Exposed=Yes', 'Patched=No', 'Seen=on 2026-12-10', 'Seen at=yesterday', 'Host=db-1',
    ]);
  });

  it('links a url entry only when it is a web address', () => {
    const parts = observationMetadataParts([
      { label: 'Page', value: 'https://partners.example.com/backup/', type: 'url' },
      { label: 'Plain', value: 'http://example.com', type: 'url' },
      { label: 'Script', value: 'javascript:alert(1)', type: 'url' },
      { label: 'Text', value: 'https://example.com', type: 'text' },
    ], formatters);

    expect(parts.map((part) => part.href)).toEqual(['https://partners.example.com/backup/', 'http://example.com', null, null]);
  });
});

describe('observationMetadataLine', () => {
  it('reads label: value, comma-separated, and nothing when there is no metadata', () => {
    const parts = observationMetadataParts([{ label: 'Port', value: '22', type: 'number' }, { label: 'Host', value: 'db-1', type: 'text' }], formatters);

    expect(observationMetadataLine(parts)).toBe('Port: 22, Host: db-1');
    expect(observationMetadataLine([])).toBeNull();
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
    expect(observationChipsOf(true)).toEqual(['all', 'open', 'closed', 'fail', 'warning', 'pass']);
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

  it('count an undetermined result under its own chip', () => {
    const warning = { status: 'open', result: 'warning' } as const;
    expect(observationChipCount([open, warning, passed], 'warning')).toBe(1);
    expect(matchesObservationChip(warning, 'fail')).toBe(false);
  });
});

describe('observationResultRank', () => {
  it('ranks Failed, then Undetermined, then Passed, then no result', () => {
    expect([observationResultRank('pass'), observationResultRank(null), observationResultRank('warning'), observationResultRank('fail')]).toEqual([2, 3, 1, 0]);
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
