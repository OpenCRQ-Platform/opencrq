/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { MeasuredLevers } from './measured-control-levers';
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
  capabilityExternalId: 'DIT-PQC',
  controlName: 'DIT · Post-Quantum Key Exchange',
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

const renderLevers = (levers: MeasuredLevers, ownFailed: number, thirdPartyFailed = 0) => render(
  <I18nProvider i18n={i18n}>
    <MeasuredControlLevers levers={levers} ownFailed={ownFailed} thirdPartyFailed={thirdPartyFailed} />
  </I18nProvider>,
);

describe('MeasuredControlLevers', () => {
  it('prices fixing the failing assets and asking each third party, and no posture move', () => {
    renderLevers({
      ...LEVERS,
      thirdPartyLevers: [{ thirdPartyId: '0193a000-0000-7000-8000-000000000003', thirdPartyName: 'Ledgerline', lever: { state: 'amount', failingAssets: 1, mean: 100_000, p10: null, p90: null } }],
    }, 2, 1);

    expect(screen.getByText('Fix every failing asset (2)')).toBeTruthy();
    expect(screen.getByText('Ask Ledgerline to fix its failing endpoint')).toBeTruthy();
    expect(screen.queryByText('Hybrid offered to Hybrid enforced')).toBeNull();
  });

  it('says there is nothing to fix when no asset carrying the data fails', () => {
    renderLevers({ ...LEVERS, lever: { state: 'none-failing' } }, 0);

    expect(screen.getByText('No asset carrying the data fails its test, so there is nothing to fix.')).toBeTruthy();
    expect(screen.queryByText(/^Fix /)).toBeNull();
  });
});
