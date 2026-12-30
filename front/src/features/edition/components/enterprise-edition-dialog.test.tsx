/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen, within } from '@testing-library/react';
import type { FunctionComponent } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { EditionCardState } from './edition-cards-test-harness';
import { renderEditionCard, XTM_ONE_URL } from './edition-cards-test-harness';
import { EnterpriseEditionDialog } from './enterprise-edition-dialog';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const OpenDialog: FunctionComponent = () => (
  <EnterpriseEditionDialog
    open
    onOpenChange={() => {}}
    returnFocusRef={{ current: null }}
    title="An Enterprise Edition feature"
    adminDescription="Install it."
    memberDescription="Ask for it."
  />
);

const renderDialog = async (state: EditionCardState) => {
  renderEditionCard(OpenDialog, state);
  return screen.findByRole('dialog');
};

const linkNames = (dialog: HTMLElement) => within(dialog).queryAllByRole('link').map((link) => link.textContent?.replace(/\W*\(opens in a new tab\)$/, ''));

describe('EnterpriseEditionDialog', () => {
  it('should end on the trial, right of the sales contact, with the install as a link above them', async () => {
    const dialog = await renderDialog({ canManagePlatform: true });

    const install = await within(dialog).findByRole('link', { name: /^Install the license in XTM One.*opens in a new tab/ });
    expect(within(dialog).getByText('Install it.')).toBeDefined();
    expect(install.getAttribute('href')).toBe(`${XTM_ONE_URL}/settings/platform`);
    expect(linkNames(dialog)).toEqual(['Install the license in XTM One', 'Contact sales', 'Start free trial']);
  });

  it('should draw no icon in its footer buttons, and leave closing to the close icon', async () => {
    const dialog = await renderDialog({ canManagePlatform: true });

    const trial = await within(dialog).findByRole('link', { name: 'Start free trial (opens in a new tab)' });
    const sales = within(dialog).getByRole('link', { name: 'Contact sales (opens in a new tab)' });
    expect(trial.querySelector('svg')).toBeNull();
    expect(sales.querySelector('svg')).toBeNull();
    expect(within(dialog).getAllByRole('button', { name: 'Close' })).toHaveLength(1);
  });

  it.each(['unreachable', 'unreadable', 'refused'] as const)('should offer nothing while the XTM One registration is %s, and say so', async (registration) => {
    const dialog = await renderDialog({ registration, canManagePlatform: true });

    expect(await within(dialog).findByText('Ask Ariane and license activation are unavailable.')).toBeDefined();
    expect(within(dialog).queryByText('Install it.')).toBeNull();
    expect(linkNames(dialog)).toEqual([]);
  });

  it.each(['license_withheld_default_token', 'xtm_one_outdated', 'license_withheld', 'license_missing'] as const)('should offer nothing over a license refused as %s, and say why', async (entitlementRefusal) => {
    const dialog = await renderDialog({ entitlementRefusal, canManagePlatform: true });

    expect(await within(dialog).findByText('XTM One does not pass on the Filigran license')).toBeDefined();
    expect(linkNames(dialog)).toEqual([]);
  });

  it('should offer nothing over a license it cannot verify, and say why', async () => {
    const dialog = await renderDialog({ entitlementRefusal: 'license_untrusted', canManagePlatform: true });

    expect(await within(dialog).findByText('The Filigran license from XTM One cannot be verified')).toBeDefined();
    expect(linkNames(dialog)).toEqual([]);
  });

  it('should offer the trial and the sales contact when the license XTM One returns does not entitle', async () => {
    const dialog = await renderDialog({ entitlementRefusal: 'license_invalid', canManagePlatform: true });

    expect(await within(dialog).findByText('The Filigran license from XTM One does not entitle this instance')).toBeDefined();
    expect(linkNames(dialog)).toEqual(['Contact sales', 'Start free trial']);
  });

  it.each([
    [true, 'OpenCRQ takes its Filigran license from XTM One. Connect this instance to XTM One to switch it to Enterprise Edition.'],
    [false, 'OpenCRQ takes its Filigran license from XTM One. Ask an administrator to connect this instance to XTM One to switch it to Enterprise Edition.'],
  ])('should say to connect XTM One when none is configured, administrator: %s', async (canManagePlatform, text) => {
    const dialog = await renderDialog({ xtmOneConfigured: false, canManagePlatform });

    expect(await within(dialog).findByText(text)).toBeDefined();
    expect(linkNames(dialog)).toEqual(['Contact sales', 'Start free trial']);
  });

  it('should present the offer while XTM One has not answered yet', async () => {
    const dialog = await renderDialog({ registration: 'pending', canManagePlatform: true });

    expect(await within(dialog).findByText('Install it.')).toBeDefined();
    expect(await within(dialog).findByRole('link', { name: /Install the license in XTM One/ })).toBeDefined();
    expect(linkNames(dialog)).toEqual(['Install the license in XTM One', 'Contact sales', 'Start free trial']);
  });

  it.each([
    [{ registration: 'unreachable' }, 'Ask Ariane and license activation are unavailable.'],
    [{ entitlementRefusal: 'license_invalid' }, 'The Filigran license from XTM One does not entitle this instance'],
  ] as const)('should paint its alert one layer below its own surface: %o', async (state, title) => {
    const dialog = await renderDialog({ ...state, canManagePlatform: true });

    const alert = (await within(dialog).findByText(title)).closest('[class*="layer-"]');
    expect(alert?.classList.contains('layer-1')).toBe(true);
  });

  it('should be described by the message it shows', async () => {
    const dialog = await renderDialog({ registration: 'unreachable', canManagePlatform: true });

    await within(dialog).findByText('Ask Ariane and license activation are unavailable.');
    const description = document.getElementById(dialog.getAttribute('aria-describedby') ?? '');
    expect(description?.textContent).toContain('Ask Ariane and license activation are unavailable.');
  });
});
