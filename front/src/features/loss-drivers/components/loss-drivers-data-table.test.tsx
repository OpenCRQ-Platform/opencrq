/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { LossDriversDataTable } from './loss-drivers-data-table';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const driver = (id: string, name: string, lossCategoryId: string, lossCategoryName: string, lossCategoryDisplayOrder: number) => ({
  id,
  name,
  description: null,
  lossCategoryId,
  lossCategoryName,
  lossCategoryDisplayOrder,
  dwellSensitivity: 'low',
});

const DRIVERS = [
  driver('d1', 'Ransom paid', 'c1', 'Direct costs', 1),
  driver('d2', 'Lost sales', 'c2', 'Revenue loss', 2),
];

const renderTable = () => renderWithTrpc(<LossDriversDataTable onSelectDriver={() => undefined} />, {
  answers: { 'lossDrivers.getLossDrivers': DRIVERS },
});

describe('LossDriversDataTable', () => {
  it('starts with every category folded', async () => {
    renderTable();

    const triggers = await screen.findAllByRole('button', { name: /Direct costs|Revenue loss/ });
    expect(triggers.map((trigger) => trigger.getAttribute('aria-expanded'))).toEqual(['false', 'false']);
    expect(screen.queryByText('Ransom paid')).toBeNull();
  });

  it('lets two categories be open at once', async () => {
    renderTable();

    fireEvent.click(await screen.findByRole('button', { name: /Direct costs/ }));
    fireEvent.click(screen.getByRole('button', { name: /Revenue loss/ }));

    expect(screen.getByText('Ransom paid')).toBeTruthy();
    expect(screen.getByText('Lost sales')).toBeTruthy();
  });
});
