import { describe, expect, it } from 'vitest';
import type { JournalItem } from './observation-history-utils';
import { historyLinesOf } from './observation-history-utils';

const line = (id: string, overrides: Partial<JournalItem> = {}): JournalItem => ({
  id,
  field: null,
  before: null,
  after: null,
  observedAt: '2026-12-16T18:02:00Z',
  userName: null,
  serviceAccountName: 'Sync Bot',
  ...overrides,
});

describe('historyLinesOf', () => {
  it('reads the oldest line naming no field as the first message, a later one as a taking over', () => {
    const items = [line('taken', { userName: 'Alex Martin', serviceAccountName: null }), line('first')];

    expect(historyLinesOf(items, 2).map(({ change, by }) => [change, by])).toEqual([['taken_over', 'Alex Martin'], ['first_received', 'Sync Bot']]);
  });

  it('cannot tell the first message on a page that leaves older lines out', () => {
    expect(historyLinesOf([line('sender')], 3).map(({ change }) => change)).toEqual(['taken_over']);
  });

  it('words a status, a result and a severity level as codes the drawer translates', () => {
    const items = [
      line('status', { field: 'status', before: 'withdrawn', after: 'open' }),
      line('result', { field: 'result', before: 'pass', after: 'warning' }),
      line('level', { field: 'severity_level', before: 'high', after: 'critical' }),
    ];

    expect(historyLinesOf(items, 3).map(({ before, after }) => [before, after])).toEqual([
      [{ kind: 'status', status: 'withdrawn' }, { kind: 'status', status: 'open' }],
      [{ kind: 'result', result: 'pass' }, { kind: 'result', result: 'warning' }],
      [{ kind: 'severity', level: 'high' }, { kind: 'severity', level: 'critical' }],
    ]);
  });

  it('shows a description the source rewords', () => {
    const [description] = historyLinesOf([line('d', { field: 'reported_description', before: 'Old text.', after: 'New text.' })], 1);

    expect(description).toEqual(expect.objectContaining({ change: 'reported_description', before: { kind: 'text', text: 'Old text.' }, after: { kind: 'text', text: 'New text.' } }));
  });

  it('leaves out the scope, and evidence OpenCRQ worded itself', () => {
    const items = [
      line('scope', { field: 'scope', before: 'wiz', after: 'github' }),
      line('worded', { field: 'reason', before: 'Reported by wiz through XTM One', after: 'Reported fixed by wiz through XTM One' }),
      line('words', { field: 'reason', before: 'Reported by OpenAEV', after: 'Handshake timed out after 10 s' }),
    ];

    expect(historyLinesOf(items, 3).map(({ id, change, before, after }) => [id, change, before, after])).toEqual([
      ['words', 'evidence', { kind: 'none' }, { kind: 'text', text: 'Handshake timed out after 10 s' }],
    ]);
  });

  it('words the members of a set the way the drawer shows them', () => {
    const items = [
      line('software', { field: 'software', after: { vendor: 'Apache', name: 'HTTP Server', version: '2.4.58' } }),
      line('metadata', { field: 'metadata', before: { label: 'Port', value: '443', type: 'number' } }),
      line('technique', { field: 'techniques', after: { techniqueExternalId: 'T1190', role: 'exploitation' } }),
      line('effect', { field: 'effects', after: { capabilityId: 'c1', controlExternalId: 'DIT-PQC', controlName: 'Post-quantum TLS', techniqueExternalId: null, function: null, measures: true, reach: 0.8 } }),
      line('tags', { field: 'tags', before: ['pci'], after: ['pci', 'dmz'] }),
      line('fix', { field: 'fix_available', before: false, after: true }),
    ];

    expect(historyLinesOf(items, 6).map(({ before, after }) => [before, after])).toEqual([
      [{ kind: 'none' }, { kind: 'text', text: 'Apache HTTP Server 2.4.58' }],
      [{ kind: 'text', text: 'Port: 443' }, { kind: 'none' }],
      [{ kind: 'none' }, { kind: 'technique', techniqueExternalId: 'T1190', role: 'exploitation' }],
      [{ kind: 'none' }, { kind: 'text', text: 'DIT-PQC Post-quantum TLS (0.8)' }],
      [{ kind: 'text', text: 'pci' }, { kind: 'text', text: 'pci, dmz' }],
      [{ kind: 'no' }, { kind: 'yes' }],
    ]);
  });
});
