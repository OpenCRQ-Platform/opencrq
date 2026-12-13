/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FindingSourcesCard } from './finding-sources-card';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

type Entry = ComponentProps<typeof FindingSourcesCard>['sources'][number];

const entry = (overrides: Partial<Entry>): Entry => ({
  connectorId: null,
  source: null,
  sourceFindingId: null,
  reportedSeverity: null,
  reportedCweIds: null,
  installedVersion: null,
  fixedVersion: null,
  fixAvailable: null,
  firstSeenAt: null,
  lastSeenAt: null,
  ...overrides,
});

const cellsOfRow = (sourceFindingId: string) => within(screen.getByText(sourceFindingId).closest('tr')!).getAllByRole('cell').map((cell) => cell.textContent);

describe('FindingSourcesCard', () => {
  it('shows each source with its own CWE, versions and fix', () => {
    render(
      <I18nProvider i18n={i18n}>
        <FindingSourcesCard sources={[
          entry({ sourceFindingId: 'cs-1', reportedCweIds: ['CWE-89', 'CWE-564'] }),
          entry({ sourceFindingId: 'tn-1', installedVersion: '2.14.1', fixedVersion: '2.17.1', fixAvailable: true }),
          entry({ sourceFindingId: 'dp-1', fixAvailable: false }),
        ]}
        />
      </I18nProvider>,
    );

    const [cweCell] = within(screen.getByText('cs-1').closest('tr')!).getAllByRole('cell').slice(4, 5);
    expect([...cweCell.firstElementChild!.children].map((chip) => chip.textContent)).toEqual(['CWE-89', 'CWE-564']);
    expect(cellsOfRow('cs-1').slice(5, 8)).toEqual(['Unknown', 'Unknown', 'Unknown']);
    expect(cellsOfRow('tn-1').slice(4, 8)).toEqual(['Unknown', '2.14.1', '2.17.1', 'Yes']);
    expect(cellsOfRow('dp-1').slice(4, 8)).toEqual(['Unknown', 'Unknown', 'Unknown', 'No']);
  });
});
