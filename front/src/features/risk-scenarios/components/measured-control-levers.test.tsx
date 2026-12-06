/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { MeasuredLevers } from './measured-control-levers';
import type { WhatIfEntry } from '../scenario-control-rows-utils';
import { MeasuredControlLevers } from './measured-control-levers';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const LEVERS: MeasuredLevers = {
  controlId: '0193a000-0000-7000-8000-000000000001',
  capabilityExternalId: 'TLS-PQC',
  controlName: 'TLS · Post-Quantum Key Exchange',
  parentId: '0193a000-0000-7000-8000-000000000002',
  lever: { state: 'amount', failingAssets: 2, mean: 400_000, p10: null, p90: null },
  thirdPartyLevers: [],
  topRung: { state: 'amount', currentStrength: 'L1', upgradedStrength: 'L3', mean: 900_000, p10: null, p90: null },
  computedAt: null,
  olderThanHeadline: false,
  aleMean: 2_000_000,
  rungLabels: [
    { rung: 'L0', label: 'Absent: classical key exchange only.' },
    { rung: 'L1', label: 'Hybrid offered: servers propose the hybrid exchange.' },
    { rung: 'L2', label: 'Hybrid offered, classical fallback limited to listed legacy clients: only listed clients fall back.' },
    { rung: 'L3', label: 'Hybrid enforced: servers refuse classical key exchange.' },
  ],
  strengthRung: 'L1',
  coverageBucket: 'L2',
};

const step = (values: Partial<WhatIfEntry>): WhatIfEntry => ({
  controlKind: 'capability',
  dimension: 'strength',
  currentStrength: 'L1',
  upgradedStrength: 'L2',
  currentCoverage: 'L2',
  upgradedCoverage: 'L2',
  aleReductionMean: 300_000,
  aleReductionP10: null,
  aleReductionP90: null,
  zeroReason: null,
  ...values,
});

const renderLevers = (steps: ReadonlyArray<WhatIfEntry>) => render(
  <I18nProvider i18n={i18n}>
    <MeasuredControlLevers levers={LEVERS} ownFailed={2} thirdPartyFailed={0} strengthRung="L1" steps={steps} />
  </I18nProvider>,
);

describe('MeasuredControlLevers', () => {
  it('lists the one-notch moves the Top Controls card ranks beside the measured levers', () => {
    renderLevers([step({}), step({ dimension: 'coverage', currentStrength: 'L1', upgradedStrength: 'L1', upgradedCoverage: 'L3', aleReductionMean: 100_000 })]);

    expect(screen.getByText('Hybrid offered to Hybrid offered, classical fallback limited to listed legacy clients')).toBeTruthy();
    expect(screen.getByText('Coverage Broad to Full')).toBeTruthy();
    expect(screen.getByText('Fix every failing asset (2)')).toBeTruthy();
    expect(screen.getByText('Hybrid offered to Hybrid enforced')).toBeTruthy();
  });

  it('leaves out a strength step to the top rung, which the top rung row already is, and a maximal step', () => {
    renderLevers([
      step({ upgradedStrength: 'L3' }),
      step({ dimension: 'coverage', currentCoverage: 'L3', upgradedCoverage: 'L3', aleReductionMean: 0, zeroReason: 'already-maximal' }),
    ]);

    expect(screen.getAllByText('Hybrid offered to Hybrid enforced')).toHaveLength(1);
    expect(screen.queryByText(/^Coverage /)).toBeNull();
  });
});
