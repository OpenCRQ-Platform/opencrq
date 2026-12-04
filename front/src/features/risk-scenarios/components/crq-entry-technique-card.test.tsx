/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { CrqEntryTechniqueCard } from './crq-entry-technique-card';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(cleanup);

const line = (overrides: Record<string, unknown>) => ({
  id: '00000000-0000-0000-0000-000000000001',
  techniqueExternalId: 'T1078',
  name: 'Valid Accounts',
  attemptsMean: 10,
  enterMean: 0.5,
  rightsPassMean: 0.8,
  reachPassMean: 0.5,
  encryptPassMean: 0.5,
  containmentMean: 0.1,
  aleMean: 1000,
  successfulEntryShare: 0.5,
  ...overrides,
});

const renderCard = (rows: Array<Record<string, unknown>>) => renderWithTrpc(
  createElement(CrqEntryTechniqueCard, { runId: 'run-1' }),
  { answers: { 'crqIndicators.getEntryTechniqueBreakdown': rows } },
);

describe('CrqEntryTechniqueCard', () => {
  it('lists the techniques in the order of their loss, the grouped line under a readable label', async () => {
    renderCard([
      line({ id: '00000000-0000-0000-0000-000000000001', aleMean: 100 }),
      line({ id: '00000000-0000-0000-0000-000000000002', techniqueExternalId: 'T1190+T1133', name: null, aleMean: 900 }),
    ]);

    await waitFor(() => expect(screen.getByText('T1190 + T1133')).toBeTruthy());
    expect(screen.getByText(/counted together/)).toBeTruthy();
    const labels = screen.getAllByRole('row').slice(1).map((r) => r.textContent ?? '');
    expect(labels[0]).toContain('T1190 + T1133');
    expect(labels[1]).toContain('T1078');
  });

  it('shows the steps of a technique once it is expanded', async () => {
    renderCard([line({})]);

    await waitFor(() => expect(screen.getByText('T1078')).toBeTruthy());
    expect(screen.queryByText('Reaches the systems to encrypt')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show the steps' }));

    expect(screen.getByText('Reaches the systems to encrypt')).toBeTruthy();
  });
});
