/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ConnectorDetail } from '../connector-detail-types';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { NVD_NOTICE } from './nvd-notice';
import { AboutPanel, DetailsPanel } from './connector-overview';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const renderPanel = (source: 'nist' | 'first') => render(
  <I18nProvider i18n={i18n}>
    <AboutPanel connector={{ source, domain: 'vulnerability', url: null }} description="What the connector does." />
  </I18nProvider>,
);

describe('AboutPanel', () => {
  it('should carry the NVD notice on the NVD connector', () => {
    renderPanel('nist');

    expect(screen.getByText(NVD_NOTICE)).toBeDefined();
  });

  it('should not carry it on another connector', () => {
    renderPanel('first');

    expect(screen.queryByText(NVD_NOTICE)).toBeNull();
  });
});

const LAST_RUN: NonNullable<ConnectorDetail['lastRun']> = {
  id: 'run',
  status: 'succeeded',
  enqueuedAt: '2027-01-01T14:11:19.000Z',
  startedAt: '2027-01-01T14:12:19.000Z',
  claimedAt: '2027-01-01T14:12:19.000Z',
  finishedAt: '2027-01-01T14:19:19.000Z',
  processedTotal: 25_310,
  expectedTotal: null,
  attempt: 1,
  maxAttempts: 3,
  triggeredBy: 'scheduler',
  triggeredById: null,
  askedByOthers: false,
};

const connector = (lastRun: ConnectorDetail['lastRun']): ConnectorDetail => ({
  source: 'openaev',
  domain: 'simulation',
  mechanism: 'scheduled_pull',
  scopeKinds: ['findings'],
  platformConfigured: true,
  tenantConfigured: true,
  url: null,
  state: 'never_synced',
  enabled: true,
  activeRun: null,
  lastRun,
  jobKind: 'openaev-findings-sync',
  settingsUpdatedAt: null,
  lastReportedAt: null,
  serviceAccount: null,
  groups: [],
  roles: [],
  activeRunId: null,
  lastRunId: lastRun?.id ?? null,
  lastRunState: null,
  streamCursor: null,
  streamLastEventAt: null,
  streamEnabled: null,
  streamReachedLiveTail: null,
  inventory: null,
});

const processedField = () => screen.getByText('Processed').parentElement;

describe('DetailsPanel', () => {
  it('should shorten what the last run processed, as the list of runs does', () => {
    renderWithTrpc(<DetailsPanel connector={connector(LAST_RUN)} />);

    expect(processedField()?.textContent).toBe('Processed25.3K');
  });

  it('should give no count before the first run', () => {
    renderWithTrpc(<DetailsPanel connector={connector(null)} />);

    expect(processedField()?.textContent).toBe('Processed-');
  });
});
