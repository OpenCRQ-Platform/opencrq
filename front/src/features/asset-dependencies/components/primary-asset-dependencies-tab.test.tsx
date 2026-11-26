/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FAILED, NEVER, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { PrimaryAssetDependenciesTab } from './primary-asset-dependencies-tab';

vi.mock('../../../hooks', () => ({
  usePersistedView: <T extends string>(_id: string, defaultView: T) => {
    const [view, setView] = useState(defaultView);
    return { view, setView };
  },
  useUrlListFilters: () => ({ filters: { role: 'all', resourceType: 'all', hiddenStrengths: [], failing: [] }, setFilters: () => undefined }),
}));

vi.mock('../use-graph-view', () => ({
  useGraphView: () => ({
    layout: 'columns',
    previousView: null,
    failing: [],
    reach: 'all',
    show: vi.fn(),
    leave: vi.fn(),
    switchView: vi.fn(),
    write: vi.fn(),
    selection: null,
    setSelection: vi.fn(),
    centres: [],
    onFocusChange: vi.fn(),
    toolbarAction: { id: 'previous-view', group: 'arrange', priority: 66, label: 'Previous view', icon: null },
  }),
  withPreviousView: (toolbar: object) => toolbar,
}));

vi.mock('./dependency-graph-card', () => ({
  DependencyGraphCard: ({ failure }: { failure?: { title: string } }) => <div data-testid="graph-card">{failure?.title}</div>,
}));

vi.mock('./downstream-impact-card', () => ({
  DownstreamImpactCard: () => null,
}));

vi.mock('./manage-dependencies-drawer', () => ({
  ManagePrimaryAssetDependenciesDrawer: () => null,
}));

vi.mock('./support-to-primary-links-card', () => ({
  SupportToPrimaryLinksCard: () => null,
}));

vi.mock('./primary-to-primary-links-card', () => ({
  PrimaryToPrimaryLinksCard: () => null,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const renderWith = (answer: typeof FAILED | typeof NEVER, primaryLinksAnswer: typeof FAILED | typeof NEVER = NEVER) => {
  renderWithTrpc(<PrimaryAssetDependenciesTab primaryAssetId="00000000-0000-0000-0000-0000000000a1" primaryAssetName="Ledger" organizationId="00000000-0000-0000-0000-0000000000e1" />, {
    answers: {
      'assetDependencies.getPrimaryAssetDependencyGraph': answer,
      'assetDependencies.getPrimaryToPrimaryLinkGraph': primaryLinksAnswer,
    },
  });
};

describe('PrimaryAssetDependenciesTab', () => {
  it('should hand the card its failure instead of leaving it loading', async () => {
    renderWith(FAILED);

    expect(await screen.findByText('Failed to load the dependency graph')).toBeTruthy();
    expect(screen.getByTestId('graph-card')).toBeTruthy();
  });

  it('should hand the card its failure when the links between primary assets fail', async () => {
    renderWith(NEVER, FAILED);

    expect(await screen.findByText('Failed to load the dependency graph')).toBeTruthy();
    expect(screen.getByTestId('graph-card')).toBeTruthy();
  });

  it('should hand a pending graph to the card, which shows it loading', () => {
    renderWith(NEVER);

    expect(screen.getByTestId('graph-card')).toBeTruthy();
    expect(screen.queryByText('Failed to load the dependency graph')).toBeNull();
  });
});
