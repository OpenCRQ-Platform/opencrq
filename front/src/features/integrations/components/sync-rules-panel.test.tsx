/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { SyncRulesPanel } from './sync-rules-panel';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const FIVE_SCANNERS = ['openaev_aws', 'openaev_http_query', 'openaev_netexec', 'openaev_nmap', 'openaev_nuclei'];
const CHANGE = 'All synchronized → Only from Aws, Http query, Netexec, Nmap, Nuclei';

const renderPanel = () => renderWithTrpc(<SyncRulesPanel source="openaev" />, {
  answers: {
    'capabilities.hasManageSecurity': false,
    'connectors.getSyncRules': [{ findingType: 'cve', enabled: true, scanners: FIVE_SCANNERS, scannerChoices: FIVE_SCANNERS }],
    'connectors.getSyncRulesHistory': [{
      id: 'event',
      findingType: 'cve',
      before: { enabled: true, scanners: null },
      after: { enabled: true, scanners: FIVE_SCANNERS },
      userName: 'Alice Martin',
      serviceAccountId: null,
      serviceAccountName: null,
      createdAt: new Date('2027-01-01T15:13:22.000Z'),
    }],
  },
});

const isChangeText = (_: string, element: Element | null) => element?.textContent === CHANGE && element.classList.contains('truncate');

describe('SyncRulesPanel', () => {
  it('should cut a change to five scanners with an ellipsis and give it whole in the tooltip', async () => {
    renderPanel();

    const change = await screen.findByText(isChangeText);
    await userEvent.hover(change);

    expect((await screen.findByRole('tooltip')).textContent).toBe(CHANGE);
  });

  it('should keep the author and the date at a fixed width and give the change the rest', async () => {
    renderPanel();

    const change = await screen.findByText(isChangeText);
    const widths = [...change.closest('tr')?.querySelectorAll('td') ?? []].map((cell) => cell.style.width);

    expect(change.closest('table')?.parentElement?.closest('[class*="table-fixed"]')).not.toBeNull();
    expect(widths).toEqual(['', '150px', '190px']);
  });
});
