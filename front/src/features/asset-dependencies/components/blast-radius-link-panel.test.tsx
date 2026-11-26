/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render as plainRender, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BlastRadiusHit } from '../blast-radius-utils';
import type { PrimaryGraphAsset, PrimaryGraphLink, PrimaryGraphModel } from '../primary-asset-graph-utils';
import { BlastLinkPanel } from './blast-radius-link-panel';

vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return { ...actual, useParams: () => ({}) };
});

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const asset = (id: string): PrimaryGraphAsset => ({
  id,
  name: `Asset ${id}`,
  businessFunction: null,
  businessValueCategories: [],
  availability: null,
  integrity: null,
  confidentiality: null,
  traceability: null,
});

const link: PrimaryGraphLink = {
  id: 'l1',
  dependentAssetId: 'dependent',
  providerAssetId: 'provider',
  strength: 'critical',
  dependencyResourceTypeId: 'type',
  dependencyResourceTypeName: 'Network',
};

const model: PrimaryGraphModel = {
  nodes: ['dependent', 'provider'].map((id, level) => ({ id, level, asset: asset(id), overallLevel: null, outsideFilters: false })),
  edges: [{ id: 'l1', source: 'dependent', target: 'provider', links: [link] }],
  requirements: [],
  requirementLinks: [],
  scenarios: [],
  scenarioLinks: [],
  unlinkedCount: 0,
};

const hit = (parentId: string, assetId: string, linkStrength: BlastRadiusHit['linkStrength']): BlastRadiusHit => ({
  assetId, distance: 1, path: [parentId, assetId], weakest: linkStrength, loopPath: null, parentId, linkStrength, isContext: false, reachedBy: [parentId],
});

const render = (ui: ReactElement) => plainRender(<I18nProvider i18n={i18n}>{ui}</I18nProvider>);

const nameOf = (id: string): string => `Asset ${id}`;

describe('BlastLinkPanel', () => {
  it('should open the card of a link between primary assets with its strength and resource type', () => {
    render(<BlastLinkPanel linkId="provider>dependent" hits={[hit('provider', 'dependent', 'critical')]} model={model} nameOf={nameOf} onSelectNode={() => undefined} onClose={() => undefined} />);

    expect(screen.getByLabelText('Selected dependency')).toBeTruthy();
    expect(screen.getByText('Critical')).toBeTruthy();
    expect(screen.getByText('Network')).toBeTruthy();
  });

  it('should open the card of the support a failing supporting asset gives with its roles', () => {
    render(
      <BlastLinkPanel
        linkId="supporting>dependent"
        hits={[hit('supporting', 'dependent', null)]}
        model={model}
        rolesOf={() => ['stores']}
        nameOf={nameOf}
        onSelectNode={() => undefined}
        onClose={() => undefined}
      />,
    );

    expect(screen.getByLabelText('Selected link')).toBeTruthy();
    expect(screen.getByText('Roles')).toBeTruthy();
  });

  it('should open nothing for a link the drawing does not hold', () => {
    const { container } = render(<BlastLinkPanel linkId="nowhere>nothing" hits={[]} model={model} nameOf={nameOf} onSelectNode={() => undefined} onClose={() => undefined} />);

    expect(container.textContent).toBe('');
  });
});
