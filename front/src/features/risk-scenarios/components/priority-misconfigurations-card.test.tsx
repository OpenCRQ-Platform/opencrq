/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { PriorityMisconfigurationsCard } from './priority-misconfigurations-card';

interface MockColumn {
  id: string,
  header: ReactNode,
  cell: (context: { row: { original: unknown } }) => ReactNode,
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
            {columns.map((column) => <td key={column.id}>{column.cell({ row: { original: row } })}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  ),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return { ...actual, useNavigate: () => () => Promise.resolve() };
});

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const SCENARIO_ID = '00000000-0000-0000-0000-0000000000a1';

const finding = {
  id: '00000000-0000-0000-0000-0000000000f1',
  supportingAssetId: '00000000-0000-0000-0000-0000000000b1',
  name: 'Portal',
  derivedName: null,
  check: 'tls-pqc',
  kind: 'no_hybrid_key_exchange',
  port: 443,
  controlName: 'Post-quantum cryptography',
  gain: { state: 'amount', failingAssets: 2, mean: 100_000, p10: null, p90: null },
  dataValue: { confidentiality: 'very_high', sensitivityLifetimeYears: 30, scenarioCount: 2 },
  computedAt: null,
  olderThanHeadline: false,
};

const thirdParty = {
  thirdPartyId: '00000000-0000-0000-0000-0000000000c1',
  thirdPartyName: 'Payroll Cloud',
  controlName: 'Post-quantum cryptography',
  endpoints: [{ supportingAssetId: '00000000-0000-0000-0000-0000000000b2', name: 'payroll-api', derivedName: null }],
  lever: { state: 'amount', failingAssets: 1, mean: 300_000, p10: null, p90: null },
  computedAt: null,
  olderThanHeadline: false,
};

const renderCard = (answer: unknown) => renderWithTrpc(<PriorityMisconfigurationsCard riskScenarioId={SCENARIO_ID} />, {
  answers: { 'crqIndicators.getScenarioPriorityMisconfigurations': answer },
});

describe('PriorityMisconfigurationsCard', () => {
  it('should say why a finding comes first: the value of the data its asset carries', async () => {
    renderCard({ aleMean: 1_000_000, findings: [finding], thirdParties: [] });

    expect(await screen.findByText('Confidentiality: Very High')).toBeTruthy();
    expect(screen.getByText('Sensitive for 30 years')).toBeTruthy();
    expect(screen.getByText('In 2 harvest scenarios')).toBeTruthy();
    expect(screen.getByText(/^≈1\/2 of .\$200K$/)).toBeTruthy();
    expect(screen.queryByText('Ask the third party')).toBeNull();
  });

  it('should name once the lever every row divides, rather than leave the reader to add the shares', async () => {
    renderCard({
      aleMean: 1_000_000,
      findings: [finding, { ...finding, id: '00000000-0000-0000-0000-0000000000f2', supportingAssetId: '00000000-0000-0000-0000-0000000000b3', name: 'Gateway' }],
      thirdParties: [],
    });

    expect(await screen.findByText(/^Fixing all 2 failing assets: .\$200K\. Each fix is about 1\/2 of that, and the shares do not add up exactly\.$/)).toBeTruthy();
    expect(screen.getAllByText(/^≈1\/2 of .\$200K$/)).toHaveLength(2);
  });

  it('should name no common lever over a single row', async () => {
    renderCard({ aleMean: 1_000_000, findings: [finding], thirdParties: [] });

    expect(await screen.findByText('Portal')).toBeTruthy();
    expect(screen.queryByText(/^Fixing all/)).toBeNull();
  });

  it('should give no share to a misconfiguration of an asset that already passes the check', async () => {
    renderCard({
      aleMean: 1_000_000,
      findings: [finding, { ...finding, id: '00000000-0000-0000-0000-0000000000f2', supportingAssetId: '00000000-0000-0000-0000-0000000000b3', name: 'Gateway', gain: { state: 'asset-passes' } }],
      thirdParties: [],
    });

    expect(await screen.findByText('This asset already negotiates hybrid post-quantum key exchange; fixing this does not change the encrypted data exfiltration risk.')).toBeTruthy();
    expect(screen.getAllByText(/^≈1\/2 of .\$200K$/)).toHaveLength(1);
  });

  it('should list a third party\'s failing endpoints apart, with the gain if the third party fixed them', async () => {
    renderCard({ aleMean: 1_000_000, findings: [], thirdParties: [thirdParty] });

    expect(await screen.findByText('Ask the third party')).toBeTruthy();
    expect(screen.getByText('Payroll Cloud')).toBeTruthy();
    expect(screen.getByText('payroll-api')).toBeTruthy();
    expect(screen.getByText('-$300K (30.0%)')).toBeTruthy();
    expect(screen.getByText('None of your assets transmitting or storing this scenario\'s data has a misconfiguration.')).toBeTruthy();
  });
});
