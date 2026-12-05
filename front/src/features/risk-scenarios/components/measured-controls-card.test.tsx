/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MeasuredControlCard } from './measured-controls-card';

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
  capabilityExternalId: 'PQC',
  name: 'Post-Quantum Cryptography',
  checkName: 'tls-pqc',
  declaredStrengthRung: 'L0',
  declaredCoverageBucket: 'L2',
  strengthRung: 'L1',
  strengthRungLabel: 'Hybrid offered: servers propose a hybrid post-quantum key exchange',
  coverage: 0.58,
  assets: 10,
  passed: 3,
  failed: 3,
  failingEndpoints: 0,
  untested: 4,
  declaredCoverage: 0.7,
  carriers: [],
  unlinkedCheckedAssets: [],
  unlinkedCheckedAssetCount: 0,
  unqualifiedLinks: [],
  unqualifiedLinkCount: 0,
  carriersToExpose: [],
};

const renderCard = (control: Control) =>
  render(<I18nProvider i18n={i18n}><MeasuredControlCard riskScenarioId="0193a000-0000-7000-8000-000000000002" control={control} /></I18nProvider>);

describe('MeasuredControlCard', () => {
  it('shows the measured coverage, the strength in the catalogue\'s words and the counts behind it', () => {
    renderCard(PQC);

    expect(screen.getByText('58%')).toBeTruthy();
    expect(screen.getAllByText('Hybrid offered')).toHaveLength(2);
    expect(screen.getByText(/^Out of 10 supporting assets transmitting or storing the data\./)).toBeTruthy();
    expect(screen.getAllByText('3')).toHaveLength(2);
    expect(screen.getByText('4')).toBeTruthy();
  });

  it('spells out the coverage it computes and what the tests measured beside the declared level', () => {
    renderCard(PQC);

    expect(screen.getByText(/3 passed \+ 70% declared on 4 untested, over 10, is 58%\./)).toBeTruthy();
    expect(screen.getByText(/^Declared: Absent, 70% coverage\. Measured: 3 of 6 tested assets negotiate a hybrid post-quantum key exchange, so the tests confirm at least Hybrid offered on those\./)).toBeTruthy();
    expect(screen.getByText(/count only for the untested assets \(4\)/)).toBeTruthy();
  });

  it('shows the control\'s levels as one scale, the declared one marked', () => {
    renderCard({ ...PQC, declaredStrengthRung: 'L1' });

    const levels = within(screen.getByRole('list', { name: 'Strength levels' })).getAllByRole('listitem');
    expect(levels.map((level) => level.getAttribute('aria-current'))).toEqual([null, 'step', null, null]);
    expect(within(levels[1]).getByText('Declared')).toBeTruthy();
    expect(within(levels[3]).getByText('Hybrid enforced')).toBeTruthy();
  });

  it('lists every asset carrying the data, a passed one and a supplier endpoint included', () => {
    renderCard({
      ...PQC,
      carriers: [
        { supportingAssetId: '0193a000-0000-7000-8000-000000000020', name: 'Ingestion API', derivedName: null, verdict: 'failed', checkedAt: '2026-12-01T10:00:00Z', suppliers: [{ id: '0193a000-0000-7000-8000-000000000021', name: 'Ledgerline' }], skipped: false },
        { supportingAssetId: '0193a000-0000-7000-8000-000000000022', name: 'Corporate Website', derivedName: null, verdict: 'passed', checkedAt: '2026-12-02T10:00:00Z', suppliers: [], skipped: false },
        { supportingAssetId: '0193a000-0000-7000-8000-000000000023', name: 'Statement Archive', derivedName: null, verdict: null, checkedAt: null, suppliers: [], skipped: false },
        { supportingAssetId: '0193a000-0000-7000-8000-000000000024', name: 'Branch VPN', derivedName: null, verdict: null, checkedAt: null, suppliers: [], skipped: true },
      ],
    });

    expect(screen.getByText('Assets carrying the data')).toBeTruthy();
    expect(screen.getByText('Corporate Website')).toBeTruthy();
    expect(screen.getByText('Protected, by its OpenAEV test')).toBeTruthy();
    expect(screen.getByText('Endpoint of Ledgerline')).toBeTruthy();
    expect(screen.getAllByText('70% protected, the declared coverage')).toHaveLength(2);
    expect(screen.getByText('Skipped (counts as untested)')).toBeTruthy();
  });

  it('reads the control as absent when the scenario links no asset carrying its data', () => {
    renderCard({ ...PQC, coverage: 0, assets: 0, passed: 0, failed: 0, untested: 0, strengthRung: 'L0', strengthRungLabel: 'Absent: no hybrid exchange' });

    expect(screen.getByText(/so the control reads as absent/)).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
  });

  it('proposes to qualify an asset linked to the data with no role, beside one to link', () => {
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

    expect(screen.getByText('Assets to link or qualify')).toBeTruthy();
    expect(screen.getByText('Customer records, role unknown')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Qualify the role' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Link to this scenario\'s data' })).toBeTruthy();
  });
});
