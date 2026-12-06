/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { EditedThirdParty } from './third-party-form-drawer';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { ThirdPartyFormDrawer } from './third-party-form-drawer';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const LEDGERLINE: EditedThirdParty = {
  id: '0193a0b4-0000-7000-8000-000000000001',
  name: 'Ledgerline Analytics',
  description: null,
  relationship: 'customer',
  domains: ['ledgerline.example'],
  openctiOrganizationStixId: null,
  organizationName: null,
};

const addDomain = (typed: string) => {
  const input = screen.getByRole('combobox', { name: /^Domains/ });
  fireEvent.change(input, { target: { value: typed } });
  fireEvent.keyDown(input, { key: 'Enter' });
};

describe('ThirdPartyFormDrawer', () => {
  it('should save the relationship and the domains, a pasted address read as its host name', async () => {
    const { calls } = renderWithTrpc(<ThirdPartyFormDrawer open onClose={() => {}} thirdParty={LEDGERLINE} />);

    addDomain('HTTPS://Files.Ledgerline.example/drop');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      path: 'thirdParties.updateThirdParty',
      input: expect.objectContaining({ id: LEDGERLINE.id, relationship: 'customer', domains: ['ledgerline.example', 'files.ledgerline.example'] }),
    })));
  });

  it('should name a domain it cannot read and save nothing', async () => {
    const { calls } = renderWithTrpc(<ThirdPartyFormDrawer open onClose={() => {}} thirdParty={LEDGERLINE} />);

    addDomain('not a domain');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Not a domain name: not a domain')).toBeTruthy();
    expect(calls.filter((call) => call.path === 'thirdParties.updateThirdParty')).toEqual([]);
  });

  it('should ask for a relationship before creating a third party', async () => {
    const { calls } = renderWithTrpc(<ThirdPartyFormDrawer open onClose={() => {}} thirdParty={null} />);

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Northgate Clearing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(await screen.findByText('Choose a relationship')).toBeTruthy();
    expect(calls.filter((call) => call.path === 'thirdParties.createThirdParty')).toEqual([]);
  });
});
