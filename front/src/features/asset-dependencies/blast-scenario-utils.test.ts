import { describe, expect, it } from 'vitest';
import {
  failingToggled,
  failingWith,
  failingWithout,
  resolveFailingSources,
  scenarioFailing,
  searchFailingOptions,
  splitFailingChips,
  viewAfterLeaving,
} from './blast-scenario-utils';

describe('failingWith', () => {
  it('keeps the order, counts each id once and stops at the limit', () => {
    expect(failingWith(['a', 'b'], ['b', 'c', 'd'], 3)).toEqual(['a', 'b', 'c']);
  });

  it('leaves the set as it is when it is full', () => {
    expect(failingWith(['a', 'b'], ['c'], 2)).toEqual(['a', 'b']);
  });
});

describe('failingWithout', () => {
  it('takes one id out and keeps the others in order', () => {
    expect(failingWithout(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
    expect(failingWithout(['a'], 'x')).toEqual(['a']);
  });
});

describe('failingToggled', () => {
  it('removes an asset that fails and adds one that does not', () => {
    expect(failingToggled(['a', 'b'], 'a', 5)).toEqual(['b']);
    expect(failingToggled(['a', 'b'], 'c', 5)).toEqual(['a', 'b', 'c']);
  });

  it('adds nothing past the limit, but still removes at it', () => {
    expect(failingToggled(['a', 'b'], 'c', 2)).toEqual(['a', 'b']);
    expect(failingToggled(['a', 'b'], 'b', 2)).toEqual(['a']);
  });
});

describe('scenarioFailing', () => {
  it('takes the address as it is, else the page asset', () => {
    expect(scenarioFailing(['x', 'y'], 'page')).toEqual(['x', 'y']);
    expect(scenarioFailing([], 'page')).toEqual(['page']);
    expect(scenarioFailing([], undefined)).toEqual([]);
  });
});

describe('viewAfterLeaving', () => {
  it('goes back to the view the scenario was reached from', () => {
    expect(viewAfterLeaving('layered')).toBe('layered');
    expect(viewAfterLeaving('columns')).toBe('columns');
  });

  it('falls back to the columns when nothing is known or the blast radius itself was the view', () => {
    expect(viewAfterLeaving(null)).toBe('columns');
    expect(viewAfterLeaving('blast')).toBe('columns');
  });
});

describe('splitFailingChips', () => {
  it('names the first three and counts the rest', () => {
    expect(splitFailingChips(['a', 'b', 'c', 'd', 'e'])).toEqual({ shown: ['a', 'b', 'c'], more: ['d', 'e'] });
    expect(splitFailingChips(['a', 'b'])).toEqual({ shown: ['a', 'b'], more: [] });
  });
});

describe('resolveFailingSources', () => {
  const primary = new Map([['p1', 'Billing']]);
  const supporting = new Map([['s1', 'Database']]);

  it('names a primary asset first, then a supporting one, once each', () => {
    expect(resolveFailingSources(['s1', 'p1', 'p1'], primary, supporting, true, 5)).toEqual([
      { id: 's1', name: 'Database', kind: 'supporting' },
      { id: 'p1', name: 'Billing', kind: 'primary' },
    ]);
  });

  it('drops an unknown id once the supporting assets are loaded, and keeps it unnamed before', () => {
    expect(resolveFailingSources(['gone'], primary, supporting, true, 5)).toEqual([]);
    expect(resolveFailingSources(['gone'], primary, supporting, false, 5)).toEqual([{ id: 'gone', name: '', kind: 'supporting' }]);
  });

  it('stops at the limit', () => {
    expect(resolveFailingSources(['p1', 's1'], primary, supporting, true, 1)).toHaveLength(1);
  });
});

describe('searchFailingOptions', () => {
  const options = [{ name: 'Zeta' }, { name: 'Écran de contrôle' }, { name: 'Alpha' }];

  it('finds by part of a name without regard to accents or case, in name order', () => {
    expect(searchFailingOptions(options, 'ECRAN').rows).toEqual([{ name: 'Écran de contrôle' }]);
    expect(searchFailingOptions(options, '').rows.map((option) => option.name)).toEqual(['Alpha', 'Écran de contrôle', 'Zeta']);
  });

  it('draws no more rows than the cap and says how many it left out', () => {
    const many = Array.from({ length: 250 }, (_, index) => ({ name: `Asset ${String(index).padStart(3, '0')}` }));
    const found = searchFailingOptions(many, 'asset', 100);
    expect(found.rows).toHaveLength(100);
    expect(found.hiddenCount).toBe(150);
    expect(searchFailingOptions(many, 'asset 24', 100)).toMatchObject({ hiddenCount: 0 });
  });

  it('does not change the list it is given', () => {
    const given = [{ name: 'b' }, { name: 'a' }];
    searchFailingOptions(given, '');
    expect(given.map((option) => option.name)).toEqual(['b', 'a']);
  });
});
