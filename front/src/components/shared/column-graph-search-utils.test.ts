import { describe, expect, it } from 'vitest';
import type { SearchCandidate } from './column-graph-search-utils';
import { isSameSearch, nextMatchIndex, searchNodes } from './column-graph-search-utils';

const candidates: Array<SearchCandidate> = [
  { id: 'a', name: 'Système de paie', typeLabel: 'Application', state: 'drawn' },
  { id: 'b', name: 'Payroll database', typeLabel: 'Database', state: 'drawn' },
  { id: 'c', name: 'Messagerie', typeLabel: 'Application', state: 'hidden' },
  { id: 'd', name: 'Annuaire', typeLabel: 'Application', state: 'faded' },
];

describe('searchNodes', () => {
  it('finds an accented name from the text without its accents', () => {
    expect(searchNodes(candidates, 'systeme').drawnIds).toEqual(['a']);
  });

  it('ignores the case', () => {
    expect(searchNodes(candidates, 'PAYROLL').drawnIds).toEqual(['b']);
  });

  it('matches the type as well as the name', () => {
    expect(searchNodes(candidates, 'database').drawnIds).toEqual(['b']);
    expect(searchNodes(candidates, 'application').drawnIds).toEqual(['a']);
  });

  it('counts the matches the reader cannot see apart from the others', () => {
    expect(searchNodes(candidates, 'application')).toEqual({ drawnIds: ['a'], hiddenCount: 1, fadedCount: 1 });
  });

  it('matches nothing for a blank text', () => {
    expect(searchNodes(candidates, '')).toEqual({ drawnIds: [], hiddenCount: 0, fadedCount: 0 });
    expect(searchNodes(candidates, '   ')).toEqual({ drawnIds: [], hiddenCount: 0, fadedCount: 0 });
  });

  it('matches nothing when no name or type holds the text', () => {
    expect(searchNodes(candidates, 'zzz')).toEqual({ drawnIds: [], hiddenCount: 0, fadedCount: 0 });
  });
});

describe('isSameSearch', () => {
  it('reads the same text through case, accents and surrounding spaces', () => {
    expect(isSameSearch('Système ', 'systeme')).toBe(true);
  });

  it('tells two texts apart', () => {
    expect(isSameSearch('paie', 'payroll')).toBe(false);
  });
});

describe('nextMatchIndex', () => {
  it('starts on the first match', () => {
    expect(nextMatchIndex(3, null)).toBe(0);
  });

  it('moves on one match at a time', () => {
    expect(nextMatchIndex(3, 0)).toBe(1);
    expect(nextMatchIndex(3, 1)).toBe(2);
  });

  it('wraps round after the last match', () => {
    expect(nextMatchIndex(3, 2)).toBe(0);
  });

  it('stays on the only match', () => {
    expect(nextMatchIndex(1, 0)).toBe(0);
  });

  it('starts over when the matches shrank under the position', () => {
    expect(nextMatchIndex(2, 5)).toBe(0);
  });
});
