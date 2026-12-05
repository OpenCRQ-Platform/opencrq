/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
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
  untested: 4,
  unlinkedCheckedAssets: [],
  unlinkedCheckedAssetCount: 0,
};

const renderCard = (control: Control) =>
  render(<I18nProvider i18n={i18n}><MeasuredControlCard riskScenarioId="0193a000-0000-7000-8000-000000000002" control={control} /></I18nProvider>);

describe('MeasuredControlCard', () => {
  it('shows the measured coverage, the strength in the catalogue\'s words and the counts behind it', () => {
    renderCard(PQC);

    expect(screen.getByText('58%')).toBeTruthy();
    expect(screen.getByText('Hybrid offered')).toBeTruthy();
    expect(screen.getByText('Out of 10 supporting assets transmitting or storing the data.')).toBeTruthy();
    expect(screen.getAllByText('3')).toHaveLength(2);
    expect(screen.getByText('4')).toBeTruthy();
  });

  it('reads the control as absent when the scenario links no asset carrying its data', () => {
    renderCard({ ...PQC, coverage: 0, assets: 0, passed: 0, failed: 0, untested: 0, strengthRung: 'L0', strengthRungLabel: 'Absent: no hybrid exchange' });

    expect(screen.getByText(/so the control reads as absent/)).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
  });
});
