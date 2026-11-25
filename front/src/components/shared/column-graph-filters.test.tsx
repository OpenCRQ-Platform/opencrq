/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ColumnGraphFilters } from './column-graph-filters-utils';
import { ColumnGraphFiltersMenu } from './column-graph-filters';
import { TooltipHintProvider } from './tooltip-hint';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const filtersOf = (overrides: { hidden?: Array<string>, role?: string } = {}): { filters: ColumnGraphFilters, onToggle: (id: string) => void, onChange: (id: string) => void, onClear: () => void } => {
  const onToggle = vi.fn();
  const onChange = vi.fn();
  const onClear = vi.fn();
  const hidden = overrides.hidden ?? [];
  return {
    onToggle,
    onChange,
    onClear,
    filters: {
      sections: [
        {
          kind: 'multi',
          id: 'strength',
          title: 'Strength',
          options: [{ id: 'critical', label: 'Critical', count: 4 }, { id: 'minor', label: 'Minor', count: 2 }],
          checked: ['critical', 'minor'].filter((id) => !hidden.includes(id)),
          onToggle,
        },
        {
          kind: 'single',
          id: 'role',
          title: 'Role',
          options: [{ id: 'all', label: 'All roles' }, { id: 'stores', label: 'Stores' }],
          value: overrides.role ?? 'all',
          neutral: 'all',
          onChange,
        },
      ],
      onClear,
    },
  };
};

const open = (filters: ColumnGraphFilters): void => {
  render(<TooltipHintProvider><ColumnGraphFiltersMenu filters={filters} /></TooltipHintProvider>);
  fireEvent.pointerDown(screen.getByRole('button', { name: /^Filters/ }), { button: 0, ctrlKey: false });
};

describe('ColumnGraphFiltersMenu', () => {
  it('lists one titled section per filter, each option checked or chosen', () => {
    open(filtersOf({ hidden: ['minor'], role: 'stores' }).filters);

    expect(screen.getByText('Strength')).toBeTruthy();
    expect(screen.getByText('Role')).toBeTruthy();
    expect(screen.getByRole('menuitemcheckbox', { name: /Critical/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('menuitemcheckbox', { name: /Minor/ }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('menuitemradio', { name: 'Stores' }).getAttribute('aria-checked')).toBe('true');
  });

  it('forwards a press on an option and keeps the menu open', () => {
    const { filters, onToggle, onChange } = filtersOf();
    open(filters);

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Minor/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Stores' }));

    expect(onToggle).toHaveBeenCalledWith('minor');
    expect(onChange).toHaveBeenCalledWith('stores');
    expect(screen.queryByRole('menu')).not.toBeNull();
  });

  it('badges the button with the active filters and clears them from the last entry', () => {
    const { filters, onClear } = filtersOf({ hidden: ['minor'], role: 'stores' });
    open(filters);

    expect(screen.getByRole('button', { name: 'Filters, 2 active' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear the filters' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('disables the clear entry and says why when no filter is active', () => {
    open(filtersOf().filters);

    const clear = screen.getByRole('menuitem', { name: /Clear the filters/ });
    expect(clear.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('No filter is active')).toBeTruthy();
  });
});
