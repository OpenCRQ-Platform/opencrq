/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SyntheticEvent } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ColumnDefWithOptionsHeader } from './data-table-types';
import { DataPageLayout } from './data-page-layout';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

interface Row {
  id: string,
  name: string,
}

const ROWS: Array<Row> = Array.from({ length: 25 }, (_, index) => ({ id: String(index + 1), name: `Technique ${String(index + 1).padStart(2, '0')}` }));

const COLUMNS: Array<ColumnDefWithOptionsHeader<Row, unknown>> = [
  { id: 'name', accessorKey: 'name', header: 'Name' },
];

// The form holds a submit button of its own, as a drawer's does, so that Enter in a field can submit it.
const renderInForm = () => {
  const onSubmit = vi.fn((event: SyntheticEvent) => event.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <DataPageLayout
        data={ROWS}
        columns={COLUMNS}
        storageKey="data-page-layout-in-form-test"
        initialSorting={[{ id: 'name', desc: false }]}
        initialPageSize={10}
        search={{ placeholder: 'Search techniques', texts: (row) => [row.name] }}
        onDeleteItems={() => {}}
      />
      <button type="submit">Save</button>
    </form>,
    { wrapper: ({ children }) => <I18nProvider i18n={i18n}>{children}</I18nProvider> },
  );
  return onSubmit;
};

describe('DataPageLayout inside a form', () => {
  it('should submit the form from its own submit button', async () => {
    const onSubmit = renderInForm();

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('should turn the page without submitting the form', async () => {
    const onSubmit = renderInForm();

    await userEvent.click(screen.getByRole('button', { name: 'Go to next page' }));

    expect(screen.getByText('Technique 11')).toBeTruthy();
    expect(screen.queryByText('Technique 01')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Go to previous page' }));

    expect(screen.getByText('Technique 01')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('should not submit the form from the column settings, a column header or the selection bar', async () => {
    const onSubmit = renderInForm();

    await userEvent.click(screen.getByRole('button', { name: 'Manage columns visibility' }));
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByText('Name'));
    const [dragHandle] = screen.getAllByRole('button').filter((button) => button.getAttribute('aria-roledescription') === 'sortable');
    await userEvent.click(dragHandle);
    await userEvent.click(screen.getAllByRole('checkbox', { name: 'Select row' })[0]);
    await userEvent.click(screen.getByTitle('Clear selection'));

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('should search on Enter in the table search without submitting the form', async () => {
    const onSubmit = renderInForm();

    await userEvent.type(screen.getByPlaceholderText('Search techniques'), 'Technique 2{Enter}');

    expect(screen.getByText('Technique 25')).toBeTruthy();
    expect(screen.queryByText('Technique 01')).toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
