/** @vitest-environment jsdom */
import type { AnchorHTMLAttributes } from 'react';
import { i18n } from '@lingui/core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ThirdPartyHeaderPanel } from './third-party-header-panel';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, params: _params, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string, params?: unknown }) => <a href={to} {...props} />,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const renderPanel = (openCtemCaseCount: number | null) => render(
  <ThirdPartyHeaderPanel
    thirdPartyId="0193a0b4-0000-7000-8000-000000000001"
    name="Ledgerline Analytics"
    description={null}
    postQuantum={null}
    receivedPrimaryAssetCount={0}
    longestSensitivityLifetimeYears={null}
    victim={null}
    openCtemCaseCount={openCtemCaseCount}
    harvestScenarioCount={0}
    sources={[]}
    actions={null}
  />,
);

const casesTile = () => screen.getByText(/Open CTEM case/).closest('a');

describe('ThirdPartyHeaderPanel', () => {
  it('should count the open XTM One cases on a tile that opens the XTM One tab', () => {
    renderPanel(2);

    expect(casesTile()?.getAttribute('href')).toBe('/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/xtm-one');
    expect(casesTile()?.textContent).toContain('2');
    expect(screen.getByText('Open CTEM cases in XTM One')).toBeTruthy();
  });

  it('should show no figure while XTM One is read or could not be', () => {
    renderPanel(null);

    expect(casesTile()?.textContent).not.toMatch(/\d/);
  });
});
