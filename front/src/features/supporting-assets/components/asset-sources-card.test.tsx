/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AssetSourcesCard } from './asset-sources-card';

vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useQuery: () => ({ data: [] }),
}));

vi.mock('../../../lib', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTRPC: () => ({ connectors: { listConnectors: { queryOptions: () => ({}) } } }),
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

type Entry = Parameters<typeof AssetSourcesCard>[0]['sources'][number];

const entry = (overrides: Partial<Entry>): Entry => ({
  connectorId: null,
  origin: 'connector',
  source: null,
  sourceAssetId: 'asset-1',
  firstSeenAt: null,
  lastSeenAt: null,
  reportedName: null,
  reportedCategoryId: 'host',
  reportedExposure: 'unknown',
  reportedCriticality: 'unknown',
  ...overrides,
});

describe('AssetSourcesCard', () => {
  it('draws the XTM One mark on the row an XTM One push reports', () => {
    render(<AssetSourcesCard sources={[entry({ origin: 'xtm_one', sourceAssetId: 'xtm_one:lab-xtm-5' })]} />);
    expect(screen.getByText('XTM One')).toBeTruthy();
    expect(screen.getByTestId('xtm-mark')).toBeTruthy();
    expect(screen.queryByTestId('asset-source-logo-slot')).toBeNull();
  });

  it('keeps an empty 20 px logo slot on a row with no logo, so the names line up', () => {
    render(<AssetSourcesCard sources={[entry({ origin: 'user' })]} />);
    expect(screen.getByText('Set by hand')).toBeTruthy();
    expect(screen.getByTestId('asset-source-logo-slot').className).toContain('h-5 w-5');
    expect(screen.queryByTestId('xtm-mark')).toBeNull();
  });

  it('lists an external connector with the id it knows the asset by, beside the connectors reporting it', () => {
    render(<AssetSourcesCard sources={[entry({ origin: 'user' })]} outsideSources={[{ sourceType: 'acme_scanner', sourceAssetId: 'dmz-web-01', pairedAt: '2026-12-13T02:10:00Z' }]} />);
    expect(screen.getByText('Set by hand')).toBeTruthy();
    expect(screen.getByText('acme_scanner')).toBeTruthy();
    expect(screen.getAllByText('dmz-web-01').length).toBeGreaterThan(0);
  });

  it('gives an external connector a row of its own with the generic connector mark, apart from the OpenAEV row', () => {
    render(<AssetSourcesCard sources={[entry({ source: 'openaev', connectorId: 'c-1', sourceAssetId: 'oaev-1' })]} outsideSources={[{ sourceType: 'acme-scanner', sourceAssetId: 'scan-host-17', pairedAt: '2026-12-13T02:10:00Z' }]} />);
    const outsideRow = screen.getByText('acme-scanner').closest('.justify-between');
    const openaevRow = screen.getByText('OpenAEV').closest('.justify-between');
    expect(outsideRow).not.toBe(openaevRow);
    expect(outsideRow?.querySelector('[data-testid="asset-outside-source-mark"]')).toBeTruthy();
    expect(outsideRow?.querySelector('img')).toBeNull();
    expect(outsideRow?.textContent).not.toContain('OpenAEV');
  });

  it('cuts a long source asset id on one line, the whole id kept for its hint', () => {
    const longId = `scan-${'x'.repeat(300)}`;
    render(<AssetSourcesCard sources={[]} outsideSources={[{ sourceType: 'acme_scanner', sourceAssetId: longId, pairedAt: '2026-12-13T02:10:00Z' }]} />);
    const cut = screen.getAllByText(longId).find((element) => element.classList.contains('truncate'));
    expect(cut).toBeTruthy();
  });

  it('lists an external connector on an asset created by hand, instead of saying nothing reports it', () => {
    render(<AssetSourcesCard sources={[]} outsideSources={[{ sourceType: 'acme_scanner', sourceAssetId: 'dmz-web-01', pairedAt: '2026-12-13T02:10:00Z' }]} />);
    expect(screen.getByText('acme_scanner')).toBeTruthy();
    expect(screen.queryByText('This asset was created by hand.')).toBeNull();
  });
});
