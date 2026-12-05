/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { ProposedDataCarriersCards } from './proposed-data-carriers';

vi.mock('./link-data-carrier-drawer', () => ({ LinkDataCarrierDrawer: () => null }));
vi.mock('../../supporting-assets/components/supporting-asset-update-sheet', () => ({ SupportingAssetUpdateSheet: () => null }));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const SCENARIO_ID = '0193a000-0000-7000-8000-000000000002';

const control = (values: Record<string, unknown>) => ({
  capabilityId: '0193a000-0000-7000-8000-000000000001',
  carriersToExpose: [],
  unlinkedCheckedAssets: [],
  unlinkedCheckedAssetCount: 0,
  unqualifiedLinks: [],
  unqualifiedLinkCount: 0,
  ...values,
});

const renderCards = (answer: unknown) => renderWithTrpc(<ProposedDataCarriersCards riskScenarioId={SCENARIO_ID} />, {
  answers: { 'crqIndicators.getScenarioMeasuredControls': answer },
});

describe('ProposedDataCarriersCards', () => {
  it('lists an asset linked to the data with no role to qualify, beside one to link', async () => {
    renderCards([control({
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
    })]);

    expect(await screen.findByText('Assets to link or qualify')).toBeTruthy();
    expect(screen.getByText('Customer records, role unknown')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Qualify the role' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Link to this scenario\'s data' })).toBeTruthy();
  });

  it('shows nothing when no control proposes an asset, as for a scenario of another outcome', async () => {
    const { calls } = renderCards([control({})]);

    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.queryByText('Assets to link or qualify')).toBeNull();
  });
});
