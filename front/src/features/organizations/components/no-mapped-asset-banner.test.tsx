/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NoMappedAssetBanner } from './no-mapped-asset-banner';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return { ...actual, useNavigate: () => navigate };
});

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  navigate.mockReset();
});

const SCOPE_ID = '00000000-0000-0000-0000-0000000000aa';

const renderBanner = () => render(
  <I18nProvider i18n={i18n}>
    <NoMappedAssetBanner organizationId={SCOPE_ID} />
  </I18nProvider>,
);

describe('NoMappedAssetBanner', () => {
  it('opens the scope drawer on its assets', () => {
    renderBanner();

    fireEvent.click(screen.getByText('Manage assets'));

    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate.mock.calls[0][0]).toMatchObject({ search: { scopeDrawerTab: 'estate' } });
  });

  it('opens the scope drawer on its declared estate', () => {
    renderBanner();

    fireEvent.click(screen.getByText('Declare the estate'));

    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate.mock.calls[0][0]).toMatchObject({ search: { scopeDrawerTab: 'declared-estate' } });
  });
});
