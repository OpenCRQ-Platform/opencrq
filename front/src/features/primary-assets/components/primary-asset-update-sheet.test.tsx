/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as Shared from '../../../components/shared';
import type { TrpcCall } from '../../../providers/trpc-test-harness';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { PrimaryAssetUpdateSheet } from './primary-asset-update-sheet';

vi.mock('../../../components/shared', async (importOriginal) => ({
  ...await importOriginal<typeof Shared>(),
  OwnerSelect: () => null,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const ASSET = {
  id: '00000000-0000-0000-0000-0000000000a1',
  organizationId: '00000000-0000-0000-0000-0000000000c1',
  name: 'Customer billing',
  reference: 'FIN-03',
  owner: null,
  businessFunction: 'Finance',
  description: null,
  businessValueCategories: [],
  availability: 'high',
  integrity: null,
  confidentiality: null,
  traceability: null,
  sensitivityLifetimeYears: 7,
  rtoMinutes: 240,
  rpoMinutes: null,
  mtpdMinutes: 2880,
};

const renderSheet = (part: 'details' | 'securityNeeds' | 'recoveryObjectives') => renderWithTrpc(
  <PrimaryAssetUpdateSheet primaryAssetId={ASSET.id} part={part} open onClose={() => {}} />,
  {
    answers: {
      'primaryAssets.getPrimaryAsset': ASSET,
      'primaryAssets.getPrimaryAssets': [ASSET],
      'businessValueCategories.getBusinessValueCategories': [],
    },
  },
);

const saves = (calls: Array<TrpcCall>) => calls.filter((call) => call.path === 'primaryAssets.updatePrimaryAsset');

describe('PrimaryAssetUpdateSheet', () => {
  it('should save the security needs alone, the sensitivity lifetime with them, for an asset with no business resource', async () => {
    const { calls } = renderSheet('securityNeeds');
    expect(await screen.findByText('Edit the security needs of Customer billing')).toBeTruthy();
    expect(screen.queryByText('Business resources')).toBeNull();

    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

    await waitFor(() => expect(saves(calls)).toHaveLength(1));
    expect(saves(calls)[0]?.input).toEqual({
      id: ASSET.id,
      availability: 'high',
      integrity: null,
      confidentiality: null,
      traceability: null,
      sensitivityLifetimeYears: 7,
    });
  });

  it('should save the recovery objectives alone', async () => {
    const { calls } = renderSheet('recoveryObjectives');
    expect(await screen.findByText('Edit the recovery objectives of Customer billing')).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

    await waitFor(() => expect(saves(calls)).toHaveLength(1));
    expect(saves(calls)[0]?.input).toEqual({ id: ASSET.id, rtoMinutes: 240, rpoMinutes: null, mtpdMinutes: 2880 });
  });

  it('should hold the details back while a required one of them is missing', async () => {
    const { calls } = renderSheet('details');
    expect(await screen.findByText('Edit the details of Customer billing')).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

    expect(await screen.findByText('At least one business resource is required')).toBeTruthy();
    expect(saves(calls)).toHaveLength(0);
  });
});
