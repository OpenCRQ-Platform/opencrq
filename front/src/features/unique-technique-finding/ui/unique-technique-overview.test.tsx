/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { UniqueTechniqueFindingReading } from '../unique-technique-reading-utils';
import { UniqueTechniqueOverview } from './unique-technique-overview';

interface MockColumn {
  id: string,
  header: ReactNode | (() => ReactNode),
  cell: (context: { row: { original: unknown } }) => ReactNode,
}

vi.mock('../../../components/ui/data-page-layout', () => ({
  DataPageLayout: ({ data, columns }: { data: Array<{ id: string }>, columns: Array<MockColumn> }) => (
    <table>
      <thead>
        <tr>{columns.map((column) => <th key={column.id}>{typeof column.header === 'function' ? column.header() : column.header}</th>)}</tr>
      </thead>
      <tbody>
        {data.map((row) => (
          <tr key={row.id}>
            {columns.map((column) => <td key={column.id}>{column.cell({ row: { original: row } })}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  ),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ to, params, children }: { to: string, params?: unknown, children: ReactNode }) => (
      <a
        data-to={to}
        data-params={JSON.stringify(typeof params === 'function' ? params({ tenantId: 'tenant-1' }) : params ?? {})}
      >
        {children}
      </a>
    ),
  };
});

vi.mock('../../mitre-attack/components/mitre-description', () => ({
  MitreDescription: ({ text }: { text: string }) => <p>{text}</p>,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const CONTROL_ID = '00000000-0000-0000-0000-0000000000c1';

const FINDING = {
  externalId: 'T1059.001',
  expectationType: 'prevention' as const,
  description: 'Adversaries may abuse PowerShell.',
  tactics: [{ externalId: 'TA0002', name: 'Execution' }],
  platforms: ['windows'],
  firstSeenAt: new Date('2026-11-24T10:00:00Z'),
  lastSeenAt: new Date('2026-12-06T10:00:00Z'),
};

const READING: UniqueTechniqueFindingReading = {
  expectations: [
    {
      expectationType: 'prevention',
      current: true,
      estate: { held: 8, total: 12 },
      missingAssetCount: 4,
      securityPlatformTypes: ['EDR'],
      lastTestAt: new Date('2026-12-06T10:00:00Z'),
    },
    {
      expectationType: 'detection',
      current: false,
      estate: { held: 11, total: 12 },
      missingAssetCount: 1,
      securityPlatformTypes: ['EDR', 'SIEM'],
      lastTestAt: new Date('2026-12-06T10:00:00Z'),
    },
  ],
  controls: [{
    capabilityId: CONTROL_ID,
    externalId: 'EDR',
    name: 'Endpoint Detection and Response',
    effect: 'lowers',
    securityPlatformTypes: ['EDR'],
  }],
};

const renderOverview = (reading: UniqueTechniqueFindingReading = READING) =>
  render(
    <I18nProvider i18n={i18n}>
      <UniqueTechniqueOverview tenantId="tenant-1" finding={FINDING} reading={reading} />
    </I18nProvider>,
  );

describe('UniqueTechniqueOverview', () => {
  it('should read each expectation across the estate, with the assets that failed it, its platform and its last test', () => {
    renderOverview();

    const [, prevention, detection] = screen.getAllByRole('row');
    expect(within(prevention!).getByText('This finding')).toBeTruthy();
    expect(within(prevention!).getByText('Prevented 8/12')).toBeTruthy();
    expect(within(prevention!).getByText('4 not prevented')).toBeTruthy();
    expect(within(detection!).getByText('Detected 11/12')).toBeTruthy();
    expect(within(detection!).getByText('2 platforms')).toBeTruthy();
  });

  it('should open the other expectation\'s unique finding from its row, and leave the current one unlinked', () => {
    renderOverview();

    const [, prevention, detection] = screen.getAllByRole('row');
    expect(within(prevention!).queryByRole('link')).toBeNull();
    const link = within(detection!).getByText('Detection').closest('a');
    expect(link?.getAttribute('data-to')).toBe('/$tenantId/{-$organizationId}/findings/technique/$externalId/$expectationType/overview');
    expect(JSON.parse(link?.getAttribute('data-params') ?? '{}')).toMatchObject({ externalId: 'T1059.001', expectationType: 'detection' });
  });

  it('should not link an expectation no asset is missing', () => {
    renderOverview({
      ...READING,
      expectations: READING.expectations.map((expectation) => (expectation.current ? expectation : { ...expectation, missingAssetCount: 0 })),
    });

    expect(screen.getByText('Detection').closest('a')).toBeNull();
  });

  it('should say what the missing findings do to the control they count against, and open it', () => {
    renderOverview();

    expect(screen.getByText('EDR Endpoint Detection and Response')).toBeTruthy();
    expect(screen.getByText('Lowers its tested efficacy')).toBeTruthy();
    const link = screen.getByText('See the control').closest('a');
    expect(JSON.parse(link?.getAttribute('data-params') ?? '{}')).toMatchObject({ controlId: CONTROL_ID });
  });

  it('should say nothing counts when the platforms are read into no control', () => {
    renderOverview({ ...READING, controls: [] });

    expect(screen.getByText(/^Nothing: the security platforms of the affected assets/)).toBeTruthy();
    expect(screen.queryByText('See the control')).toBeNull();
  });

  it('should say what the technique is, with a link to it, then describe it', () => {
    renderOverview();

    expect(screen.getByText('Execution')).toBeTruthy();
    expect(screen.getByText('See the technique').closest('a')?.getAttribute('data-to'))
      .toBe('/$tenantId/{-$organizationId}/settings/taxonomies/mitre-attack/techniques/$techniqueExternalId');
    expect(screen.getByText('Adversaries may abuse PowerShell.')).toBeTruthy();
  });
});
