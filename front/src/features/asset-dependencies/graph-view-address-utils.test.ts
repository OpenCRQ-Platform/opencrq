import { describe, expect, it } from 'vitest';
import type { GraphChange } from './graph-view-address-utils';
import {
  addressCentres,
  afterHistoryStep,
  changeReplaces,
  decodeSelection,
  encodeSelection,
  focusPatch,
  graphWrite,
  MAX_CENTRES,
  previousGraphEntry,
  recordGraphEntry,
  resolveGraphView,
  viewBeforeBlast,
} from './graph-view-address-utils';

describe('changeReplaces', () => {
  it('replaces the entry for a selection alone', () => {
    expect(changeReplaces('selection')).toBe(true);
  });

  it.each<GraphChange>(['view', 'focus', 'depth', 'failing', 'filter'])('pushes an entry for a change of %s', (change) => {
    expect(changeReplaces(change)).toBe(false);
    expect(graphWrite(change)).toEqual({ replace: false });
  });
});

describe('selection in the address', () => {
  it('round-trips a node and a link', () => {
    expect(decodeSelection(encodeSelection({ kind: 'node', id: 'a:b' }))).toEqual({ kind: 'node', id: 'a:b' });
    expect(decodeSelection(encodeSelection({ kind: 'edge', id: '12' }))).toEqual({ kind: 'edge', id: '12' });
  });

  it('writes nothing for no selection and reads nothing from what it does not know', () => {
    expect(encodeSelection(null)).toBe('');
    expect(decodeSelection('')).toBeNull();
    expect(decodeSelection('node:')).toBeNull();
    expect(decodeSelection('group:a')).toBeNull();
    expect(decodeSelection('a')).toBeNull();
  });
});

describe('addressCentres', () => {
  it('reads the centre of the address, the last one named when it names several', () => {
    const many = Array.from({ length: MAX_CENTRES + 3 }, (_, index) => `n${index}`);
    expect(addressCentres({ centres: ['a', 'b'], unfocused: false })).toEqual(['b']);
    expect(addressCentres({ centres: many, unfocused: false })).toHaveLength(MAX_CENTRES);
  });

  it('opens on the focus of the page when the address names none, unless the reader left it', () => {
    expect(addressCentres({ centres: [], unfocused: false }, ['page'])).toEqual(['page']);
    expect(addressCentres({ centres: [], unfocused: true }, ['page'])).toEqual([]);
    expect(addressCentres({ centres: ['a'], unfocused: false }, ['page'])).toEqual(['a']);
  });
});

describe('focusPatch', () => {
  const none = { centres: [], unfocused: false };

  it('writes nothing when the address already says the focus', () => {
    expect(focusPatch(['a'], { centres: ['a'], unfocused: false })).toBeNull();
    expect(focusPatch([], none)).toBeNull();
    expect(focusPatch(['page'], none, ['page'])).toBeNull();
  });

  it('writes the one centre of a new focus, the last asked', () => {
    expect(focusPatch(['a', 'b'], none)).toEqual({ centres: ['b'], unfocused: false });
  });

  it('writes the end of a focus, and that the reader left the focus the page opens on', () => {
    expect(focusPatch([], { centres: ['a'], unfocused: false })).toEqual({ centres: [], unfocused: false });
    expect(focusPatch([], none, ['page'])).toEqual({ centres: [], unfocused: true });
    expect(focusPatch(['a'], { centres: [], unfocused: true }, ['page'])).toEqual({ centres: ['a'], unfocused: false });
  });
});

describe('resolveGraphView', () => {
  const all = ['columns', 'layered', 'blast'] as const;

  it('is the blast radius while assets fail, whatever the view of the address', () => {
    expect(resolveGraphView('columns', ['a'], all)).toBe('blast');
    expect(resolveGraphView('layered', ['a'], all)).toBe('blast');
  });

  it('is the view of the address otherwise', () => {
    expect(resolveGraphView('layered', [], all)).toBe('layered');
    expect(resolveGraphView('blast', [], all)).toBe('blast');
  });

  it('falls back to a view the surface offers', () => {
    expect(resolveGraphView('layered', [], ['columns'])).toBe('columns');
    expect(resolveGraphView('columns', ['a'], ['columns'])).toBe('columns');
  });
});

describe('viewBeforeBlast', () => {
  it('is the view of the address, and the remembered one when that is the blast radius', () => {
    expect(viewBeforeBlast('layered', 'columns')).toBe('layered');
    expect(viewBeforeBlast('blast', 'layered')).toBe('layered');
    expect(viewBeforeBlast('blast', 'blast')).toBe('columns');
  });
});

describe('the log of history entries', () => {
  it('names the previous entry only when it showed the same graph', () => {
    const log = recordGraphEntry(recordGraphEntry({}, 3, { graph: '/a', view: 'columns' }), 4, { graph: '/a', view: 'blast' });
    expect(previousGraphEntry(log, 4, '/a')).toEqual({ graph: '/a', view: 'columns' });
    expect(previousGraphEntry(log, 4, '/b')).toBeNull();
    expect(previousGraphEntry(log, 3, '/a')).toBeNull();
    expect(previousGraphEntry(log, 0, '/a')).toBeNull();
  });

  it('keeps the same log when an entry is recorded again unchanged', () => {
    const log = recordGraphEntry({}, 1, { graph: '/a', view: 'columns' });
    expect(recordGraphEntry(log, 1, { graph: '/a', view: 'columns' })).toBe(log);
  });

  it('forgets the entries a push cuts off, and the entry a replace gives to another page', () => {
    const log = { 1: { graph: '/a', view: 'columns' as const }, 2: { graph: '/a', view: 'blast' as const }, 3: { graph: '/a', view: 'columns' as const } };
    expect(Object.keys(afterHistoryStep(log, { action: 'PUSH', index: 3, pathname: '/b' }))).toEqual(['1', '2']);
    expect(Object.keys(afterHistoryStep(log, { action: 'REPLACE', index: 2, pathname: '/b' }))).toEqual(['1', '3']);
  });

  it('keeps every entry across a replace on the same graph and across Back and Forward', () => {
    const log = { 1: { graph: '/a', view: 'columns' as const }, 2: { graph: '/a', view: 'blast' as const } };
    expect(afterHistoryStep(log, { action: 'REPLACE', index: 2, pathname: '/a' })).toBe(log);
    expect(afterHistoryStep(log, { action: 'BACK', index: 1, pathname: '/a' })).toBe(log);
    expect(afterHistoryStep(log, { action: 'FORWARD', index: 2, pathname: '/a' })).toBe(log);
  });
});
