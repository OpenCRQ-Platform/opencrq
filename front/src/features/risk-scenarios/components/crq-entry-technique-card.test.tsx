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

const renderCard = (rows: Array<Record<string, unknown>>, controls: Array<Record<string, unknown>> = []) => renderWithTrpc(
  createElement(CrqEntryTechniqueCard, { runId: 'run-1' }),
  {
    answers: {
      'crqIndicators.getEntryTechniqueBreakdown': rows,
      'crqIndicators.getEntryControlBreakdown': controls,
      'controlCapabilities.getControlCapabilities': [{ externalId: 'IDP', name: 'Identity provider' }],
    },
  },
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

  it('shows what protects an entry once it is expanded, an unsourced control as an estimate', async () => {
    renderCard([line({})], [{
      id: '00000000-0000-0000-0000-000000000009',
      techniqueExternalId: 'T1078',
      controlExternalId: 'IDP',
      share: 0.3,
      before: 0.8,
      after: 0.5,
      sourceKey: null,
      kind: null,
      sources: [],
    }]);

    await waitFor(() => expect(screen.getByText('T1078')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Show the steps' }));

    await waitFor(() => expect(screen.getByText('Identity provider')).toBeTruthy());
    expect(screen.getByText('Estimate, no source yet.')).toBeTruthy();
  });

  it('says an entry nothing is exposed to is not exposed, rather than uncovered', async () => {
    renderCard([line({ techniqueExternalId: 'T1133', name: 'External Remote Services', enterMean: 0 })]);

    await waitFor(() => expect(screen.getByText('T1133')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Show the steps' }));

    expect(screen.getByText('Nothing on your declared estate is exposed to this entry.')).toBeTruthy();
    expect(screen.queryByText('No modelled control covers this entry.')).toBeNull();
  });

  it('says an exposed entry no control lowers is uncovered', async () => {
    renderCard([line({})]);

    await waitFor(() => expect(screen.getByText('T1078')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Show the steps' }));

    expect(screen.getByText('No modelled control covers this entry.')).toBeTruthy();
  });

  it('reads a control with a tiny part as under one percent, not zero', async () => {
    renderCard([line({})], [
      { id: '00000000-0000-0000-0000-000000000009', techniqueExternalId: 'T1078', controlExternalId: 'IDP', share: 0.4, before: 0.8, after: 0.396, sourceKey: null, kind: null, sources: [] },
      { id: '00000000-0000-0000-0000-00000000000a', techniqueExternalId: 'T1078', controlExternalId: 'SAT', share: 0.0012, before: 0.8, after: 0.396, sourceKey: null, kind: null, sources: [] },
    ]);

    await waitFor(() => expect(screen.getByText('T1078')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Show the steps' }));

    await waitFor(() => expect(screen.getByText('<1%')).toBeTruthy());
  });
});
