/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NEVER, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { PrimaryAssetPage } from './primary-asset-page';

vi.mock('../../asset-dependencies/components/primary-asset-dependencies-card', () => ({
  PrimaryAssetDependenciesCard: () => <div data-testid="dependencies-card" />,
}));

vi.mock('./primary-asset-update-sheet', () => ({
  PrimaryAssetUpdateSheet: ({ part }: { part: string }) => <div data-testid="update-sheet">{part}</div>,
}));

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const ASSET: ComponentProps<typeof PrimaryAssetPage>['primaryAsset'] = {
  id: '00000000-0000-0000-0000-0000000000a1',
  organizationId: '00000000-0000-0000-0000-0000000000c1',
  name: 'Customer billing',
  reference: 'FIN-03',
  ownerId: '00000000-0000-0000-0000-0000000000d1',
  owner: { id: '00000000-0000-0000-0000-0000000000d1', name: 'Jordan Ellery' },
  organization: { id: '00000000-0000-0000-0000-0000000000c1', name: 'Northwind Retail' },
  businessFunction: 'Finance',
  description: 'Issues the monthly invoices.',
  businessValueCategories: [{ id: '00000000-0000-0000-0000-0000000000e1', code: 'personal_data', name: 'Personal data' }],
  availability: 'high',
  integrity: 'very_high',
  confidentiality: null,
  traceability: null,
  sensitivityLifetimeYears: 7,
  rtoMinutes: 240,
  rpoMinutes: null,
  mtpdMinutes: 2880,
};

const LINKS = [
  { id: 'l1', supportingAssetId: 's1' },
  { id: 'l2', supportingAssetId: 's2' },
  { id: 'l3', supportingAssetId: 's1' },
];

const renderPage = (links: unknown = LINKS) => renderWithTrpc(
  <PrimaryAssetPage primaryAsset={ASSET} />,
  { answers: { 'assetDependencies.getSupportToPrimaryLinksByPrimaryAssetId': links } },
);

describe('PrimaryAssetPage', () => {
  it('should head the page with the kind, the reference, the name and the business resources', () => {
    renderPage();

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('FIN-03Customer billing');
    expect(screen.getByText('Primary asset')).toBeTruthy();
    expect(screen.getByText('Personal data')).toBeTruthy();
  });

  it('should read the overall security need, the MTPD and the supporting assets relied on directly', async () => {
    renderPage();

    expect(await screen.findByText('Supporting assets')).toBeTruthy();
    expect(screen.getByText('Security need')).toBeTruthy();
    expect(screen.getAllByText('Very High').length).toBeGreaterThan(0);
    expect(screen.getAllByText('2 d').length).toBe(2);
    expect(screen.getByRole('button', { name: /2\s*Supporting assets/ })).toBeTruthy();
  });

  it('should leave the supporting assets reading out while they load', () => {
    renderPage(NEVER);

    expect(screen.getByText('Security need')).toBeTruthy();
    expect(screen.queryByText('Supporting assets')).toBeNull();
  });

  it('should bring the dependencies into view from the supporting assets reading', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Supporting assets/ }));

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('should gather the reference, the business function and the owner in the asset details', () => {
    renderPage();

    expect(screen.queryByText('Information')).toBeNull();
    expect(screen.getByText('Jordan Ellery')).toBeTruthy();
    expect(screen.getByText('Finance')).toBeTruthy();
  });

  it('should edit each of the three cards on its own, the header holding no edit button', () => {
    renderPage();

    const edits = screen.getAllByRole('button', { name: 'Edit' });
    expect(edits).toHaveLength(3);

    fireEvent.click(edits[1]);
    expect(screen.getByTestId('update-sheet').textContent).toBe('securityNeeds');
  });

  it('should end with the dependencies card', () => {
    renderPage();

    expect(screen.getByTestId('dependencies-card')).toBeTruthy();
  });
});
