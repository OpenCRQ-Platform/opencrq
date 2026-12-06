/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FAILED, NEVER, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { FixAssetGainsCard } from './fix-asset-gains-card';

interface MockColumn {
  id: string,
  header: ReactNode,
  accessorFn?: (row: unknown) => unknown,
  cell: (context: { row: { original: unknown }, getValue: () => unknown }) => ReactNode,
}

vi.mock('../../../components/ui/data-page-layout', () => ({
  DataPageLayout: ({ data, columns }: { data: Array<{ id: string }>, columns: Array<MockColumn> }) => (
    <table>
      <thead>
        <tr>{columns.map((column) => <th key={column.id}>{column.header}</th>)}</tr>
      </thead>
      <tbody>
        {data.map((row) => (
          <tr key={row.id}>
            {columns.map((column) => (
              <td key={column.id}>{column.cell({ row: { original: row }, getValue: () => column.accessorFn?.(row) })}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ to, children }: { to: string, children: ReactNode }) => <a data-to={to}>{children}</a>,
  };
});

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const ASSET_ID = '00000000-0000-0000-0000-0000000000b1';

const scenarioRow = (id: string, name: string, overrides: Record<string, unknown> = {}) => ({
  id,
  name,
  organizationId: '00000000-0000-0000-0000-00000000000e',
  aleMean: 1_000_000,
  controlName: 'Post-quantum cryptography',
  thirdParty: null,
  lever: { state: 'amount', failingAssets: 4, mean: 400_000, p10: 200_000, p90: 800_000 },
  gain: { state: 'amount', failingAssets: 4, mean: 100_000, p10: 50_000, p90: 200_000 },
  computedAt: null,
  olderThanHeadline: false,
  ...overrides,
});

const RECORDS = scenarioRow('00000000-0000-0000-0000-0000000000a1', 'Customer records harvested');

const renderCard = (answer: unknown) => renderWithTrpc(<FixAssetGainsCard supportingAssetId={ASSET_ID} checkName="tls-pqc" kind="no_hybrid_key_exchange" />, {
  answers: { 'crqIndicators.getFixAssetGains': answer },
});

describe('FixAssetGainsCard', () => {
  it('should ask for the gains of the finding\'s asset under its check and kind', async () => {
    const { calls } = renderCard([RECORDS]);

    await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      path: 'crqIndicators.getFixAssetGains',
      input: { supportingAssetId: ASSET_ID, checkName: 'tls-pqc', kind: 'no_hybrid_key_exchange' },
    })));
  });

  it('should list each scenario with the asset\'s share of the control lever', async () => {
    renderCard([RECORDS]);

    expect((await screen.findByText('Customer records harvested')).closest('a')?.dataset.to)
      .toBe('/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId');
    expect(screen.getByText('-$100K (10.0%)')).toBeTruthy();
    expect(screen.getByText(/^≈1\/4 of .\$400K, fixing all 4 failing assets$/)).toBeTruthy();
    expect(screen.getByText('Each gain is about 1/N of fixing all N failing assets of its scenario, and the shares do not add up exactly.')).toBeTruthy();
  });

  it('should give the whole lever to the only failing asset', async () => {
    const lever = { state: 'amount', failingAssets: 1, mean: 400_000, p10: null, p90: null };
    renderCard([scenarioRow(RECORDS.id, RECORDS.name, { lever, gain: lever })]);

    expect(await screen.findByText('The whole lever of Post-quantum cryptography: this is its only failing asset.')).toBeTruthy();
  });

  it('should give a third party\'s endpoint a share of asking the third party', async () => {
    const lever = { state: 'amount', failingAssets: 2, mean: 400_000, p10: null, p90: null };
    renderCard([scenarioRow(RECORDS.id, RECORDS.name, {
      thirdParty: { id: '00000000-0000-0000-0000-0000000000c1', name: 'Payroll Cloud' },
      lever,
      gain: { ...lever, mean: 200_000 },
    })]);

    expect(await screen.findByText(/^Ask Payroll Cloud: ≈1\/2 of .\$400K, the gain if it fixes all 2 failing endpoints$/)).toBeTruthy();
  });

  it('should label the gain as a share of the control lever, not an exact evaluation', async () => {
    renderCard([RECORDS]);

    expect(await screen.findByText('Fix gain (share)')).toBeTruthy();
  });

  it('should show no gain for an asset that already passes the check, in one line', async () => {
    renderCard([scenarioRow(RECORDS.id, RECORDS.name, { gain: { state: 'asset-passes' } })]);

    expect(await screen.findByText('This asset already negotiates hybrid post-quantum key exchange; fixing this does not change the encrypted data exfiltration risk.')).toBeTruthy();
    expect(screen.getByText('Customer records harvested')).toBeTruthy();
    expect(screen.queryByText('Fix gain (share)')).toBeNull();
    expect(screen.queryByText(/-\$/)).toBeNull();
  });

  it('should name the control a misconfiguration counts against when no check measures it, with no gain column', async () => {
    renderCard([scenarioRow(RECORDS.id, RECORDS.name, { controlName: 'Internal Traffic Encryption', lever: { state: 'not-computed' }, gain: { state: 'not-measured' } })]);

    expect(await screen.findByText(/This misconfiguration counts against Internal Traffic Encryption/)).toBeTruthy();
    expect(screen.queryByText('Fix gain (share)')).toBeNull();
  });

  it('should say that a misconfiguration no rule counts changes no risk figure', async () => {
    renderCard([scenarioRow(RECORDS.id, RECORDS.name, { controlName: null, lever: { state: 'not-computed' }, gain: { state: 'no-rule' } })]);

    expect(await screen.findByText('No measurement rule counts this kind of misconfiguration against a control, so fixing it changes no risk figure.')).toBeTruthy();
    expect(screen.queryByText(/-\$/)).toBeNull();
  });

  it('should say that no run priced the levers yet rather than show an amount', async () => {
    renderCard([scenarioRow(RECORDS.id, RECORDS.name, { lever: { state: 'not-computed' }, gain: { state: 'not-computed' } })]);

    expect(await screen.findByText('Not computed')).toBeTruthy();
    expect(screen.queryByText(/-\$/)).toBeNull();
  });

  it('should say when the run counted no failing asset', async () => {
    renderCard([scenarioRow(RECORDS.id, RECORDS.name, { lever: { state: 'none-failing' }, gain: { state: 'none-failing' } })]);

    expect(await screen.findByText('Not priced')).toBeTruthy();
  });

  it('should say the asset carries no harvest scenario\'s data', async () => {
    renderCard([]);

    expect(await screen.findByText(/This asset carries the data of none of your encrypted data exfiltration scenarios/)).toBeTruthy();
  });

  it('should say the scenarios could not be loaded rather than claim there are none', async () => {
    renderCard(FAILED);

    expect(await screen.findByText('Could not load the risk scenarios.')).toBeTruthy();
    expect(screen.queryByText(/This asset carries the data of none/)).toBeNull();
  });

  it('should show neither the list nor the error while loading', () => {
    renderCard(NEVER);

    expect(screen.queryByText('Could not load the risk scenarios.')).toBeNull();
    expect(screen.queryByText(/This asset carries/)).toBeNull();
  });
});
