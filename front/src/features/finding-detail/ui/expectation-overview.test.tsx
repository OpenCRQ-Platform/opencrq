/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { ExpectationOverview } from './expectation-overview';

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

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const EVIDENCE_ID = '00000000-0000-0000-0000-0000000000e1';
const DETECTION_ID = '00000000-0000-0000-0000-0000000000e2';
const CONTROL_ID = '00000000-0000-0000-0000-0000000000c1';

const FINDING = {
  id: EVIDENCE_ID,
  supportingAssetId: '00000000-0000-0000-0000-0000000000a1',
  cveId: null,
  mitreTechniqueExternalId: 'T1059.001',
  mitreTechniqueName: 'PowerShell',
  expectationType: 'prevention',
  misconfigurationCheck: null,
  misconfigurationKind: null,
  securityPlatformType: 'EDR',
  evaluatedAt: new Date('2026-12-06T10:00:00Z'),
  sourceScenarioId: 'scenario-1',
  sourceScenarioName: 'Encoded PowerShell execution',
  currentState: 'applicable',
  history: [],
  sources: [{
    source: 'openaev',
    connectorId: 'connector-1',
    sourceFindingId: 'scenario-scenario-1',
    link: 'https://openaev.example/oaev-tenant/admin/simulations/simulation-1/injects/inject-1/findings',
    reason: 'Not prevented by EDR',
  }],
};

const CONTROL = { capabilityId: CONTROL_ID, externalId: 'EDR', name: 'Endpoint Detection and Response', effect: 'lowers' };

const READING = {
  resultsDisagree: false,
  expectations: [
    {
      evidenceId: EVIDENCE_ID,
      expectationType: 'prevention',
      securityPlatformType: 'EDR',
      current: true,
      result: { verdict: 'got_through', measuredAt: '2026-12-06T10:00:00.000Z' },
      estate: { held: 8, total: 12 },
    },
    {
      evidenceId: DETECTION_ID,
      expectationType: 'detection',
      securityPlatformType: 'EDR',
      current: false,
      result: { verdict: 'held', measuredAt: '2026-12-06T10:00:00.000Z' },
      estate: null,
    },
  ],
  controls: [CONTROL],
};

const renderOverview = (answers: Record<string, unknown>) => renderWithTrpc(
  <ExpectationOverview evidenceId={EVIDENCE_ID} tenantId="tenant-1" organizationId={null} />,
  {
    answers: {
      'supportingAssets.getEvidenceDetail': FINDING,
      'integrations.getConnectorsStatus': { openaev: { url: 'https://openaev.example' } },
      'controlValidation.getExpectationFindingReading': READING,
      ...answers,
    },
  },
);

describe('ExpectationOverview', () => {
  it('should list the test\'s expectations with their result here, the estate\'s reading and the platform, the finding\'s own marked', async () => {
    renderOverview({});

    expect(await screen.findByText('The test\'s expectations')).toBeTruthy();
    expect(screen.getByText('Encoded PowerShell execution')).toBeTruthy();
    const marker = screen.getAllByText('This finding').find((element) => element.closest('td') !== null);
    expect(marker?.closest('td')?.textContent).toBe('This finding');
    expect(screen.getByText('Prevention').closest('td')?.textContent).toBe('Prevention');
    expect(screen.getByText('Not prevented')).toBeTruthy();
    expect(screen.getByText('Prevented 8/12')).toBeTruthy();
    expect(screen.getByText('Detected')).toBeTruthy();
    expect(screen.getByText('Never tested anywhere')).toBeTruthy();
  });

  it('should open another expectation\'s own finding from its row', async () => {
    renderOverview({});

    const link = (await screen.findByText('Detection')).closest('a');
    expect(link?.dataset.to).toBe('/$tenantId/{-$organizationId}/findings/$evidenceId/overview');
    expect(JSON.parse(link?.dataset.params ?? '{}')).toEqual({ tenantId: 'tenant-1', evidenceId: DETECTION_ID });
    expect(screen.getByText('Prevention').closest('a')).toBeNull();
  });

  it('should open the test in OpenAEV with one link and no OpenAEV id as a field', async () => {
    renderOverview({});

    expect((await screen.findByText('Open the test in OpenAEV')).closest('a')?.getAttribute('href'))
      .toBe('https://openaev.example/oaev-tenant/admin/simulations/simulation-1/injects/inject-1/findings');
    expect(screen.queryByText('inject-1')).toBeNull();
    expect(screen.queryByText('simulation-1')).toBeNull();
    expect(screen.queryByText('scenario-1')).toBeNull();
  });

  it('should show no link to the test when its source sent none or text that is not a web address', async () => {
    renderOverview({ 'supportingAssets.getEvidenceDetail': { ...FINDING, sources: [{ ...FINDING.sources[0], link: 'javascript:alert(1)' }] } });

    expect(await screen.findByText('What it counts against')).toBeTruthy();
    expect(screen.queryByText('Open the test in OpenAEV')).toBeNull();
  });

  it('should name the control the test counts for and what the result does to it on this asset', async () => {
    renderOverview({});

    expect(await screen.findByText('What it counts against')).toBeTruthy();
    expect(screen.getByText('EDR Endpoint Detection and Response')).toBeTruthy();
    expect(screen.getByText('Lowers its tested efficacy')).toBeTruthy();
    expect(screen.getByText('See the control').closest('a')?.dataset.to).toBe('/$tenantId/{-$organizationId}/controls/$controlId');
  });

  it('should say a control off the technique changes no figure', async () => {
    renderOverview({ 'controlValidation.getExpectationFindingReading': { ...READING, controls: [{ ...CONTROL, effect: 'not_covered' }] } });

    expect(await screen.findByText('Does not cover this technique')).toBeTruthy();
    expect(screen.getByText(/^No control this test counts for covers this technique/)).toBeTruthy();
  });

  it('should say a control that does not count the result counts against nothing', async () => {
    renderOverview({ 'controlValidation.getExpectationFindingReading': { ...READING, controls: [] } });

    expect(await screen.findByText('Nothing: the control EDR does not count this result, so it changes no risk figure.')).toBeTruthy();
    expect(screen.queryByText('See the control')).toBeNull();
  });

  it('should say a test naming no control counts nowhere until a rule files it', async () => {
    renderOverview({
      'supportingAssets.getEvidenceDetail': { ...FINDING, securityPlatformType: '' },
      'controlValidation.getExpectationFindingReading': { ...READING, controls: [] },
    });

    expect(await screen.findByText('Nothing: the test named no control, so its result counts nowhere until a rule files it.')).toBeTruthy();
  });
});
