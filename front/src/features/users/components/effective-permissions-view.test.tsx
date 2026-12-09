/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CapabilitiesMap } from './effective-permissions-view';
import { EffectivePermissionsView } from './effective-permissions-view';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(cleanup);

const CAPABILITIES_MAP: CapabilitiesMap = {
  assets: { category: { id: 'Assets', message: 'Assets' }, capabilities: { 'asset.read': { name: { id: 'Read assets', message: 'Read assets' } } } },
  scenarios: { category: { id: 'Scenarios', message: 'Scenarios' }, capabilities: { 'scenario.read': { name: { id: 'Read scenarios', message: 'Read scenarios' } } } },
};

const renderView = () => render(
  <I18nProvider i18n={i18n}>
    <EffectivePermissionsView
      allCapabilities={[{ id: 'asset.read', name: 'asset.read' }, { id: 'scenario.read', name: 'scenario.read' }]}
      effectivePermissions={[]}
      capabilitiesMap={CAPABILITIES_MAP}
      renderRoleEditor={() => null}
    />
  </I18nProvider>,
);

describe('EffectivePermissionsView', () => {
  it('should open every category by default and let each one close on its own', () => {
    renderView();
    const triggers = screen.getAllByRole('button', { expanded: true });
    expect(triggers).toHaveLength(2);

    fireEvent.click(triggers[0]);
    expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(1);
    expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(1);
  });
});
