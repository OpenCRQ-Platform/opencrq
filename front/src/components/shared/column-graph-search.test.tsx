/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SearchCandidate } from './column-graph-search-utils';
import { ColumnGraphSearch } from './column-graph-search';
import { TooltipHintProvider } from './tooltip-hint';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const CANDIDATES: Array<SearchCandidate> = [
  { id: 'a', name: 'Système de paie', typeLabel: 'Application', state: 'drawn' },
  { id: 'b', name: 'Système de messagerie', typeLabel: 'Application', state: 'drawn' },
  { id: 'c', name: 'Système hors ligne', typeLabel: 'Application', state: 'hidden' },
];

const setup = (overrides: { collapsed?: boolean, holds?: boolean } = {}) => {
  const handlers = { onSelect: vi.fn(), onLocate: vi.fn(), onClear: vi.fn(), onEngagedChange: vi.fn() };
  render(
    <TooltipHintProvider>
      <ColumnGraphSearch
        collapsed={overrides.collapsed ?? false}
        candidates={() => CANDIDATES}
        holdsSelection={() => overrides.holds ?? true}
        {...handlers}
      />
    </TooltipHintProvider>,
  );
  return handlers;
};

const type = (value: string): HTMLElement => {
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value } });
  return input;
};

describe('ColumnGraphSearch', () => {
  it('selects every match on Enter, an accented name found without its accent', () => {
    const { onSelect } = setup();
    fireEvent.keyDown(type('systeme'), { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith(['a', 'b']);
  });

  it('locates the next match on Enter with the same text, round the end', () => {
    const { onSelect, onLocate } = setup();
    const input = type('systeme');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onLocate.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'a']);
  });

  it('selects again when the selection the search made is gone', () => {
    const { onSelect, onLocate } = setup({ holds: false });
    const input = type('systeme');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onLocate).not.toHaveBeenCalled();
  });

  it('selects again on a new text', () => {
    const { onSelect } = setup();
    const input = type('paie');
    fireEvent.keyDown(input, { key: 'Enter' });
    type('messagerie');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect.mock.calls).toEqual([[['a']], [['b']]]);
  });

  it('says no node matches when nothing does, and lets go of the selection of the search before', () => {
    const { onSelect, onClear } = setup();
    fireEvent.keyDown(type('zzz'), { key: 'Enter' });
    expect(screen.getByRole('status').textContent).toBe('No node matches');
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('moves the camera to a single match as it does for several', () => {
    const { onSelect, onLocate } = setup();
    fireEvent.keyDown(type('paie'), { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith(['a']);
    expect(onLocate).toHaveBeenCalledWith('a');
  });

  it('reports that it is engaged while it holds focus or text, and not once it holds neither', () => {
    const { onEngagedChange } = setup();
    const input = screen.getByRole('searchbox');
    fireEvent.focus(input);
    expect(onEngagedChange).toHaveBeenLastCalledWith(true);
    type('paie');
    fireEvent.blur(input);
    expect(onEngagedChange).toHaveBeenLastCalledWith(true);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onEngagedChange).toHaveBeenLastCalledWith(false);
  });

  it('says where a match is when it is hidden', () => {
    setup();
    type('hors');
    expect(screen.getByRole('status').textContent).toBe('1 match is hidden');
  });

  it('clears the selection, and the text, on Escape', () => {
    const { onClear } = setup();
    const input = type('paie');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('searchbox').getAttribute('value')).toBe('');
  });

  it('clears the selection when the text is emptied with the cross', () => {
    const { onClear } = setup();
    type('paie');
    fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('opens the field from the icon when the toolbar is narrow', () => {
    setup({ collapsed: true });
    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Search the graph' }));
    expect(screen.getByRole('searchbox')).toBeTruthy();
  });
});
