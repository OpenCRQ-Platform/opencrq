/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TrpcCall } from '../../../../providers/trpc-test-harness';
import type { AssetToComplete } from './complete-control-asset-drawer';
import { renderWithTrpc } from '../../../../providers/trpc-test-harness';
import { CompleteControlAssetDrawer } from './complete-control-asset-drawer';

vi.mock('../../../supporting-assets/components/supporting-asset-update-sheet', () => ({
  SupportingAssetUpdateSheet: ({ supportingAssetId }: { supportingAssetId: string }) => <div data-testid="edit-sheet">{supportingAssetId}</div>,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const ASSET_ID = '00000000-0000-7000-8000-000000000001';
const LINK_ID = '00000000-0000-7000-8000-0000000000a1';

const renderDrawer = (toComplete: AssetToComplete['toComplete']) => renderWithTrpc(
  <CompleteControlAssetDrawer asset={{ supportingAssetId: ASSET_ID, name: 'gateway', toComplete }} onClose={() => {}} />,
  {
    answers: {
      'primaryAssets.getPrimaryAssetsWithScope': [
        { id: '00000000-0000-7000-8000-0000000000b1', name: 'Customer records', organization: { id: 'org-1', name: 'Retail' }, owner: null },
      ],
      'assetDependencies.updateSupportToPrimaryLinks': [],
    },
  },
);

const callsTo = (calls: Array<TrpcCall>, path: string) => calls.filter((call) => call.path === path);

describe('CompleteControlAssetDrawer', () => {
  it('sets the role on the link the asset already has with none', async () => {
    const { calls } = renderDrawer({ action: 'role', links: [{ id: LINK_ID, primaryAssetName: 'Customer records' }] });

    expect(screen.getByText('Choose the role of gateway')).toBeTruthy();
    expect(screen.getByText(/This asset is linked to Customer records with no role/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Set the role' }));
    await waitFor(() => expect(callsTo(calls, 'assetDependencies.updateSupportToPrimaryLinks')).toHaveLength(1));
    expect(callsTo(calls, 'assetDependencies.updateSupportToPrimaryLinks')[0].input).toEqual([{ id: LINK_ID, roles: ['transmits'] }]);
  });

  it('picks the primary asset among the tenant\'s to link an asset to the data, and creates no link before one is chosen', async () => {
    const { calls } = renderDrawer({ action: 'link' });

    expect(screen.getByText('Link gateway to the data')).toBeTruthy();
    await waitFor(() => expect(callsTo(calls, 'primaryAssets.getPrimaryAssetsWithScope')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    await screen.findByText(/Primary asset/);
    expect(callsTo(calls, 'assetDependencies.createSupportToPrimaryLinks')).toEqual([]);
  });

  it('opens the asset\'s edit sheet to set its exposure', () => {
    renderDrawer({ action: 'exposure' });

    expect(screen.getByTestId('edit-sheet').textContent).toBe(ASSET_ID);
  });
});
