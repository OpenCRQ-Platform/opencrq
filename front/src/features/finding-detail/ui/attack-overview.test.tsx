/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { AttackOverview } from './attack-overview';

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
const CONTROL_ID = '00000000-0000-0000-0000-0000000000c1';

const FINDING = {
  id: EVIDENCE_ID,
  supportingAssetId: '00000000-0000-0000-0000-0000000000a1',
  cveId: null,
  misconfigurationCheck: null,
  misconfigurationKind: null,
  evaluatedAt: new Date('2026-12-06T10:00:00Z'),
  createdAt: new Date('2026-11-27T10:00:00Z'),
  assetName: 'Legacy Partner Portal',
  assetDerivedName: null,
  assetCategoryId: 'web_application',
  currentState: 'applicable',
  history: [],
  tags: ['crown-jewels'],
};

const observation = (id: string, result: 'pass' | 'fail' | null) => ({
  id,
  source: 'openaev',
  subSource: null,
  status: 'open',
  result,
  campaign: `Campaign ${id}`,
});

const OBSERVED = {
  findingKind: 'attack_simulation',
  attackCell: {
    controlId: CONTROL_ID,
    controlExternalId: 'EDR',
    controlName: 'Endpoint Detection and Response',
    function: 'prevention',
    techniqueExternalId: 'T1059.001',
    techniqueName: 'PowerShell',
    procedureName: 'Encoded command',
  },
  observations: [observation('o1', 'pass'), observation('o2', 'fail'), observation('o3', 'pass')],
};

const renderOverview = (answers: Record<string, unknown> = {}) => renderWithTrpc(
  <AttackOverview evidenceId={EVIDENCE_ID} tenantId="tenant-1" />,
  {
    answers: {
      'supportingAssets.getEvidenceDetail': FINDING,
      'supportingAssets.listEvidenceObservations': OBSERVED,
      ...answers,
    },
  },
);

describe('AttackOverview', () => {
  it('should say what the attack tests: its control, technique and procedure, once for every campaign', async () => {
    renderOverview();

    expect(await screen.findByText('What it is')).toBeTruthy();
    expect(screen.getByText('EDR Endpoint Detection and Response').closest('a')?.dataset.to).toBe('/$tenantId/{-$organizationId}/controls/$controlId');
    expect(screen.getByText('T1059.001')).toBeTruthy();
    expect(screen.getByText('PowerShell')).toBeTruthy();
    expect(screen.getByText('Encoded command')).toBeTruthy();
  });

  it('should word the dates as tests and tally how many tests prevented the attack', async () => {
    renderOverview();

    expect(await screen.findByText('First tested')).toBeTruthy();
    expect(screen.getByText('Last test')).toBeTruthy();
    expect(screen.getByText('Tests prevented')).toBeTruthy();
    expect(screen.getByText('2 of 3')).toBeTruthy();
  });

  it('should show the asset it is on and the tags its open observations carry', async () => {
    renderOverview();

    expect(await screen.findByText('On this asset')).toBeTruthy();
    expect(screen.getByText('Legacy Partner Portal')).toBeTruthy();
    expect(screen.getByText('crown-jewels')).toBeTruthy();
  });

  it('should leave out the source rows the page used to repeat', async () => {
    renderOverview();

    await screen.findByText('On this asset');
    expect(screen.queryByText('Reported by')).toBeNull();
    expect(screen.queryByText('Source')).toBeNull();
    expect(screen.queryByText('Finding source')).toBeNull();
  });

  it('should show no tally while no test has a result', async () => {
    renderOverview({ 'supportingAssets.listEvidenceObservations': { ...OBSERVED, observations: [observation('o1', null)] } });

    await screen.findByText('On this asset');
    expect(screen.queryByText('Tests prevented')).toBeNull();
  });
});
