/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MeasuredControlCard } from './measured-controls-card';

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<object>(),
  Link: ({ to, params, search, children }: {
    to: string,
    params?: (prev: { tenantId: string }) => { controlId: string },
    search?: { verdict: string },
    children: ReactNode,
  }) => (
    <a data-to={to} data-control={params?.({ tenantId: 'tenant' }).controlId} data-verdict={search?.verdict}>{children}</a>
  ),
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

type Control = ComponentProps<typeof MeasuredControlCard>['control'];

const PQC: Control = {
  capabilityId: '0193a000-0000-7000-8000-000000000001',
  capabilityExternalId: 'DIT-PQC',
  name: 'DIT · Post-Quantum Key Exchange',
  parentId: '0193a000-0000-7000-8000-000000000002',
  rungLabels: [
    { rung: 'L0', label: 'Absent: classical key exchange only.' },
    { rung: 'L1', label: 'Hybrid offered: servers propose the hybrid exchange.' },
    { rung: 'L2', label: 'Hybrid offered, classical fallback limited to listed legacy clients: only listed clients fall back.' },
    { rung: 'L3', label: 'Hybrid enforced: servers refuse classical key exchange.' },
  ],
  checkName: 'tls-pqc',
  declaredStrengthRung: 'L0',
  declaredCoverageBucket: 'L2',
  strengthRung: 'L1',
  strengthRungLabel: 'Hybrid offered: servers propose a hybrid post-quantum key exchange',
  coverage: 0.562,
  assets: 10,
  passed: 3,
  failed: 3,
  failingEndpoints: 0,
  untested: 4,
  declaredCoverage: 0.7,
  reach: 0.8,
  cappedByControl: null,
  carriers: [],
  unlinkedCheckedAssets: [],
  unlinkedCheckedAssetCount: 0,
  unqualifiedLinks: [],
  unqualifiedLinkCount: 0,
  carriersToExpose: [],
};

const renderCard = (control: Control) =>
  render(<I18nProvider i18n={i18n}><MeasuredControlCard control={control} /></I18nProvider>);

describe('MeasuredControlCard', () => {
  it('shows the measured coverage, the strength in the catalogue\'s words and the counts behind it', () => {
    renderCard(PQC);

    expect(screen.getByText('56%')).toBeTruthy();
    expect(screen.getAllByText('Hybrid offered')).toHaveLength(2);
    expect(screen.getByText(/^Out of 10 supporting assets transmitting or storing the data\./)).toBeTruthy();
    expect(screen.getAllByText('3')).toHaveLength(2);
    expect(screen.getByText('4')).toBeTruthy();
  });

  it('spells out the coverage it computes and what the tests measured beside the declared level', () => {
    renderCard(PQC);

    expect(screen.getByText(/3 passed at 80% \+ 20% x 70%, and 70% declared on 4 untested, over 10, is 56%\./)).toBeTruthy();
    expect(screen.getByText(/^Declared: Absent, 70% coverage\. Measured: 3 of 6 tested assets negotiate a hybrid post-quantum key exchange, so the tests confirm at least Hybrid offered on those\./)).toBeTruthy();
    expect(screen.getByText(/count for the untested assets \(4\) and for the part of a passed asset its test does not reach/)).toBeTruthy();
  });

  it('says the declared coverage counts at its control\'s when the control covers less', () => {
    renderCard({
      ...PQC,
      coverage: 0.418,
      declaredCoverage: 0.4,
      cappedByControl: { capabilityExternalId: 'DIT', controlCoverage: 0.4, layerCoverage: 0.7 },
    });

    expect(screen.getByText(/3 passed at 80% \+ 20% x 40%, and 40% declared on 4 untested, over 10, is 42%\./)).toBeTruthy();
    expect(screen.getByText(/^Declared: Absent, 70% coverage, counted at 40%: a layer counts at most at the coverage of its control, DIT\./)).toBeTruthy();
  });

  it('shows the control\'s levels as one scale, the declared one marked', () => {
    renderCard({ ...PQC, declaredStrengthRung: 'L1' });

    const levels = within(screen.getByRole('list', { name: 'Strength levels' })).getAllByRole('listitem');
    expect(levels.map((level) => level.getAttribute('aria-current'))).toEqual([null, 'step', null, null]);
    expect(within(levels[1]).getByText('Declared')).toBeTruthy();
    expect(within(levels[3]).getByText('Hybrid enforced')).toBeTruthy();
  });

  it('lists every asset carrying the data, a passed one and a third-party endpoint included', () => {
    renderCard({
      ...PQC,
      carriers: [
        { supportingAssetId: '0193a000-0000-7000-8000-000000000020', name: 'Ingestion API', derivedName: null, verdict: 'failed', checkedAt: '2026-12-01T10:00:00Z', thirdParties: [{ id: '0193a000-0000-7000-8000-000000000021', name: 'Ledgerline' }], skipped: false, stale: false },
        { supportingAssetId: '0193a000-0000-7000-8000-000000000022', name: 'Corporate Website', derivedName: null, verdict: 'passed', checkedAt: '2026-12-02T10:00:00Z', thirdParties: [], skipped: false, stale: false },
        { supportingAssetId: '0193a000-0000-7000-8000-000000000023', name: 'Statement Archive', derivedName: null, verdict: null, checkedAt: null, thirdParties: [], skipped: false, stale: false },
        { supportingAssetId: '0193a000-0000-7000-8000-000000000024', name: 'Branch VPN', derivedName: null, verdict: null, checkedAt: null, thirdParties: [], skipped: true, stale: false },
        { supportingAssetId: '0193a000-0000-7000-8000-000000000025', name: 'Old Gateway', derivedName: null, verdict: null, checkedAt: '2026-01-02T10:00:00Z', thirdParties: [], skipped: false, stale: true },
      ],
    });

    expect(screen.getByText('Assets carrying the data')).toBeTruthy();
    expect(screen.getByText('Corporate Website')).toBeTruthy();
    expect(screen.getByText('80% by its OpenAEV test, the rest at 70%')).toBeTruthy();
    expect(screen.getByText('Endpoint of Ledgerline')).toBeTruthy();
    expect(screen.getAllByText('70% protected, the declared coverage')).toHaveLength(3);
    expect(screen.getByText('Skipped (counts as untested)')).toBeTruthy();
    expect(screen.getByText('Expired (counts as untested)')).toBeTruthy();
  });

  it('reads the control as absent when the scenario links no asset carrying its data', () => {
    renderCard({ ...PQC, coverage: 0, assets: 0, passed: 0, failed: 0, untested: 0, strengthRung: 'L0', strengthRungLabel: 'Absent: no hybrid exchange' });

    expect(screen.getByText(/so the control reads as absent/)).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
  });

  it("points to the assets to complete on the control's Assets tab rather than list them", () => {
    renderCard({
      ...PQC,
      unqualifiedLinks: [{
        linkId: '0193a000-0000-7000-8000-000000000010',
        supportingAssetId: '0193a000-0000-7000-8000-000000000011',
        name: 'VPN gateway',
        derivedName: null,
        primaryAssetId: '0193a000-0000-7000-8000-000000000012',
        primaryAssetName: 'Customer records',
        verdict: 'failed',
        checkedAt: null,
      }],
      unqualifiedLinkCount: 1,
      unlinkedCheckedAssets: [{ supportingAssetId: '0193a000-0000-7000-8000-000000000013', name: 'CDN edge', derivedName: null, verdict: 'passed', checkedAt: null }],
      unlinkedCheckedAssetCount: 1,
    });

    expect(screen.getByText(/^2 assets may carry this scenario's data without counting in its coverage\./)).toBeTruthy();
    const link = screen.getByText("Complete them on the control's Assets tab").closest('a');
    expect(link?.dataset.to).toBe('/$tenantId/{-$organizationId}/controls/$controlId/assets');
    expect(link?.dataset.verdict).toBe('to_complete');
    expect(link?.dataset.control).toBe(PQC.parentId);
  });
});
