/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { EditionCardState } from './edition-cards-test-harness';
import { inDays, renderEditionCard, XTM_ONE_URL } from './edition-cards-test-harness';
import { FiligranLicenseCard } from './filigran-license-card';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const renderCard = (state: EditionCardState = {}) => renderEditionCard(FiligranLicenseCard, state);

const linkNames = () => screen.queryAllByRole('link').map((link) => link.textContent?.replace(/\W*\(opens in a new tab\)$/, ''));

describe('FiligranLicenseCard', () => {
  it('should show the type, validity and source of the license XTM One distributes, with no paste form', async () => {
    renderCard({ edition: 'ee', licenseType: 'nfr', licenseExpiresAt: inDays(6), canManagePlatform: true });

    expect(await screen.findByText('NFR (not for resale)')).toBeDefined();
    expect(await screen.findByText(/6 days left/)).toBeDefined();
    expect(screen.getByText('Distributed by XTM One')).toBeDefined();
    expect(screen.queryByText('Filigran license certificate (PEM)')).toBeNull();
  });

  it('should send a connected Community instance to XTM One\'s platform settings, in a new tab', async () => {
    renderCard({ edition: 'ce', canManagePlatform: true });

    expect(await screen.findByText('Install the Filigran license in XTM One to switch this instance to Enterprise Edition.')).toBeDefined();
    const link = screen.getByRole('link', { name: /Install the license in XTM One/ });
    expect(link.getAttribute('href')).toBe(`${XTM_ONE_URL}/settings/platform`);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(screen.queryByText('Filigran license certificate (PEM)')).toBeNull();
  });

  it('should offer an administrator of a Community instance the install, the sales contact, then the trial as the primary action on the right', async () => {
    renderCard({ edition: 'ce', canManagePlatform: true });

    await screen.findByRole('link', { name: /Install the license in XTM One/ });
    expect(linkNames()).toEqual(['Install the license in XTM One', 'Contact sales', 'Start free trial']);
    expect(screen.getByText(/^The free trial is for XTM One/)).toBeDefined();
    const trial = screen.getByRole('link', { name: 'Start free trial (opens in a new tab)' });
    expect(trial.getAttribute('href')).toBe('https://filigran.io/enterprise-editions-trial/');
    expect(trial.getAttribute('target')).toBe('_blank');
    expect(trial.getAttribute('rel')).toBe('noopener noreferrer');
    const sales = screen.getByRole('link', { name: 'Contact sales (opens in a new tab)' });
    expect(sales.getAttribute('href')).toBe('https://filigran.io/contact/');
    expect(sales.getAttribute('target')).toBe('_blank');
    expect(sales.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('should tell any other user of a Community instance who installs the license, with no link to install it', async () => {
    renderCard({ edition: 'ce', canManagePlatform: false });

    expect(await screen.findByText('Ask an administrator to install the Filigran license in XTM One to switch this instance to Enterprise Edition.')).toBeDefined();
    expect(linkNames()).toEqual(['Contact sales', 'Start free trial']);
  });

  it.each([true, false])('should offer the trial and the sales contact with no XTM One configured, administrator: %s', async (canManagePlatform) => {
    renderCard({ xtmOneConfigured: false, canManagePlatform });

    await screen.findByText(canManagePlatform ? /Connect this instance to XTM One/ : /Ask an administrator to connect this instance to XTM One/);
    expect(linkNames()).toEqual(['Contact sales', 'Start free trial']);
  });

  it('should offer no trial nor sales contact on Enterprise Edition', async () => {
    renderCard({ edition: 'ee', licenseType: 'standard', licenseExpiresAt: inDays(200), canManagePlatform: true });

    await screen.findByText('Distributed by XTM One');
    expect(linkNames()).toEqual([]);
  });

  it('should explain the default token refusal in plain words', async () => {
    renderCard({ entitlementRefusal: 'license_withheld_default_token' });

    expect(await screen.findByText('XTM One does not pass on the Filigran license')).toBeDefined();
    expect(screen.getByText(/still the one shipped with the installation/)).toBeDefined();
    expect(screen.queryByRole('link', { name: /Install the license in XTM One/ })).toBeNull();
  });

  it('should say a Community instance loses license activation while XTM One fails', async () => {
    renderCard({ registration: 'unreachable', canManagePlatform: true });

    expect(await screen.findByText('Ask Ariane and license activation are unavailable.')).toBeDefined();
    expect(screen.queryByText('Filigran license certificate (PEM)')).toBeNull();
  });

  it('should tell an instance entitled by XTM One that Enterprise Edition is no longer extended while it fails', async () => {
    renderCard({ edition: 'ee', registration: 'unreachable', endsAt: inDays(3) });

    expect(await screen.findByText(/^Ask Ariane is unavailable and Enterprise Edition is no longer extended: it ends on .*, or at the next restart\.$/)).toBeDefined();
  });

  it('should list a license installed here with "Remove", though XTM One is configured', async () => {
    renderCard({
      edition: 'ee',
      licenseSource: 'local',
      canManagePlatform: true,
      installedLicense: { entitled: true, reason: null, expiresAt: inDays(300), type: 'standard' },
    });

    expect(await screen.findByText('Installed on this instance')).toBeDefined();
    expect(await screen.findByText('Standard')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDefined();
    expect(screen.queryByText('Filigran license certificate (PEM)')).toBeNull();
  });

  it('should not announce the end of Enterprise Edition at a restart while a license installed here entitles', async () => {
    renderCard({
      edition: 'ee',
      registration: 'unreachable',
      endsAt: inDays(3),
      licenseSource: 'remote',
      canManagePlatform: true,
      installedLicense: { entitled: true, reason: null, expiresAt: inDays(300), type: 'standard' },
    });

    expect(await screen.findByText('Ask Ariane is unavailable.')).toBeDefined();
    expect(screen.queryByText(/no longer extended/)).toBeNull();
  });

  it('should say why an installed license does not entitle, and offer to remove it', async () => {
    renderCard({ canManagePlatform: true, installedLicense: { entitled: false, reason: 'this standard license expired on 2026-01-01T00:00:00Z', expiresAt: null, type: null } });

    expect(await screen.findByText('this standard license expired on 2026-01-01T00:00:00Z')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDefined();
  });

  it.each([
    [{ registration: 'unreachable' }, 'Ask Ariane and license activation are unavailable.'],
    [{ edition: 'ee', registration: 'unreachable', endsAt: inDays(3) }, /^Ask Ariane is unavailable and Enterprise Edition is no longer extended/],
    [{ entitlementRefusal: 'license_invalid' }, 'The Filigran license from XTM One does not entitle this instance'],
    [{ edition: 'ce' }, /^Ask an administrator to install the Filigran license in XTM One/],
    [{ xtmOneConfigured: false }, /^OpenCRQ takes its Filigran license from XTM One/],
    [{ canManagePlatform: true, installedLicense: { entitled: false, reason: 'expired', expiresAt: null, type: null } }, 'The Filigran license installed on this instance does not entitle it'],
  ] satisfies Array<[EditionCardState, string | RegExp]>)('should paint its alert one layer above the card: %o', async (state, title) => {
    renderCard(state);

    const alert = (await screen.findByText(title)).closest('[class*="layer-"]');
    expect(alert?.classList.contains('layer-2')).toBe(true);
  });

  // Filigran License v2 (17 Nov 2026): OpenCRQ takes its license from XTM One only.
  it('should never offer a platform administrator a way to install a license, even with no XTM One', async () => {
    renderCard({ xtmOneConfigured: false, canManagePlatform: true });

    expect(await screen.findByText('OpenCRQ takes its Filigran license from XTM One. Connect this instance to XTM One to switch it to Enterprise Edition.')).toBeDefined();
    expect(screen.queryByText('Filigran license certificate (PEM)')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
  });

  it('should offer nothing to act on to a user who does not administer the platform', async () => {
    renderCard({ xtmOneConfigured: false });

    expect(await screen.findByText('Community Edition')).toBeDefined();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('should offer no Remove on the Enterprise Edition XTM One distributes', async () => {
    renderCard({ canManagePlatform: true, edition: 'ee', licenseType: 'standard', licenseExpiresAt: inDays(200), endsAt: inDays(7) });

    expect(await screen.findByText('Distributed by XTM One')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('should say a license past its own date is in its grace period', async () => {
    renderCard({ edition: 'ee', licenseType: 'standard', licenseExpiresAt: inDays(-3), endsAt: inDays(2) });

    expect(await screen.findByText(/\(expired, in grace period\)$/)).toBeDefined();
  });

  it('should never call it an XTM license', async () => {
    renderCard({ entitlementRefusal: 'license_invalid' });

    await screen.findByText('Community Edition');
    expect(screen.queryByText(/XTM license/)).toBeNull();
  });
});
