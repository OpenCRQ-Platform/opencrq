/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MeasuredControl } from './scenario-measure-drawer';
import type { MeasuredLevers } from './measured-control-levers';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { ScenarioMeasureDrawer } from './scenario-measure-drawer';

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<object>(),
  Link: ({ to, params, search, children }: {
    to: string,
    params?: (prev: { tenantId: string }) => { controlId?: string, organizationId?: string, evidenceId?: string },
    search?: { verdict: string },
    children: ReactNode,
  }) => {
    const resolved = params?.({ tenantId: 'tenant' });
    return (
      <a data-to={to} data-control={resolved?.controlId} data-scope={resolved?.organizationId} data-evidence={resolved?.evidenceId} data-verdict={search?.verdict}>
        {children}
      </a>
    );
  },
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const FAILED_FINDING_ID = '0193a000-0000-7000-8000-000000000030';
const PASSED_FINDING_ID = '0193a000-0000-7000-8000-000000000031';

const PQC: MeasuredControl = {
  capabilityId: '0193a000-0000-7000-8000-000000000001',
  capabilityExternalId: 'DIT-PQC',
  name: 'DIT · Post-Quantum Key Exchange',
  parentId: '0193a000-0000-7000-8000-000000000002',
  rungLabels: [
    { rung: 'L0', label: 'Absent: classical key exchange only.' },
    { rung: 'L1', label: 'Hybrid offered: servers propose the hybrid exchange.' },
    { rung: 'L2', label: 'Hybrid offered, classical fallback limited to listed legacy clients: only listed clients fall back.' },
    { rung: 'L3', label: 'Hybrid enforced: servers refuse classical key exchange.' },
  ],
  checkName: 'tls-pqc',
  declaredStrengthRung: 'L1',
  declaredCoverageBucket: 'L2',
  strengthRung: 'L1',
  strengthRungLabel: 'Hybrid offered: servers propose the hybrid exchange.',
  coverage: 3.76 / 7,
  coverageP10: 3.6 / 7,
  coverageP90: 4 / 7,
  mitreTechniqueIds: [],
  assets: 7,
  passed: 4,
  failed: 3,
  failingEndpoints: 1,
  untested: 0,
  declaredCoverage: 0.7,
  reach: 0.8,
  cappedByControl: null,
  carriers: [
    { supportingAssetId: '0193a000-0000-7000-8000-000000000020', name: 'Ingestion API', derivedName: null, verdict: 'failed', checkedAt: '2026-12-01T10:00:00Z', thirdParties: [{ id: '0193a000-0000-7000-8000-000000000021', name: 'Ledgerline' }], stale: false, finding: { evidenceId: FAILED_FINDING_ID, name: 'tls-pqc:no_hybrid_key_exchange', check: 'tls-pqc', kind: 'no_hybrid_key_exchange', port: 443 } },
    { supportingAssetId: '0193a000-0000-7000-8000-000000000022', name: 'Corporate Website', derivedName: null, verdict: 'passed', checkedAt: '2026-12-02T10:00:00Z', thirdParties: [], stale: false, finding: { evidenceId: PASSED_FINDING_ID, name: 'tls-pqc:no_tls13', check: 'tls-pqc', kind: 'no_tls13', port: null } },
    { supportingAssetId: '0193a000-0000-7000-8000-000000000023', name: 'Statement Archive', derivedName: null, verdict: null, checkedAt: null, thirdParties: [], stale: false, finding: null },
  ],
  assetsToComplete: { controlId: '0193a000-0000-7000-8000-000000000002', organizationId: '0193a000-0000-7000-8000-0000000000f1', count: 0 },
};

const LEVERS: MeasuredLevers = {
  controlId: PQC.capabilityId,
  capabilityExternalId: 'DIT-PQC',
  controlName: PQC.name,
  parentId: PQC.parentId,
  lever: { state: 'amount', failingAssets: 2, mean: 400_000, p10: null, p90: null },
  thirdPartyLevers: [{ thirdPartyId: '0193a000-0000-7000-8000-000000000021', thirdPartyName: 'Ledgerline', lever: { state: 'amount', failingAssets: 1, mean: 100_000, p10: null, p90: null } }],
  topRung: { state: 'amount', currentStrength: 'L1', upgradedStrength: 'L3', mean: 900_000, p10: null, p90: null },
  computedAt: null,
  olderThanHeadline: false,
  aleMean: 2_000_000,
  rungLabels: PQC.rungLabels,
  strengthRung: 'L1',
  coverageBucket: 'L2',
};

const renderDrawer = (control: MeasuredControl, levers?: MeasuredLevers) =>
  renderWithTrpc(<ScenarioMeasureDrawer control={control} levers={levers} onClose={() => {}} />);

describe('ScenarioMeasureDrawer', () => {
  it('gives the measured coverage and its range beside the declared bucket, the level and the counts', () => {
    renderDrawer(PQC);

    expect(screen.getByText('54%')).toBeTruthy();
    expect(screen.getByText('p10 51% to p90 57%')).toBeTruthy();
    expect(screen.getByText('Broad')).toBeTruthy();
    expect(screen.getByText('Hybrid offered')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('lists each carrier with the finding behind its verdict, as a link to it, and the share it counts for', () => {
    renderDrawer(PQC);

    expect(screen.getByText('No hybrid post-quantum key exchange (port 443)').closest('a')?.dataset.evidence).toBe(FAILED_FINDING_ID);
    expect(screen.getByText('TLS 1.3 not supported').closest('a')?.dataset.evidence).toBe(PASSED_FINDING_ID);
    expect(screen.queryByText(/OpenAEV scenario|One-off test|Control point/)).toBeNull();
    expect(screen.getByText('94%')).toBeTruthy();
    expect(screen.getByText('0%')).toBeTruthy();
    expect(screen.getByText('70%')).toBeTruthy();
    expect(screen.getByText('Endpoint of Ledgerline')).toBeTruthy();
  });

  it('prices fixing the failing assets and asking the third party as advice, never the top rung', () => {
    renderDrawer(PQC, LEVERS);

    expect(screen.getByText('Advice')).toBeTruthy();
    expect(screen.getByText('Fix every failing asset (2)')).toBeTruthy();
    expect(screen.getByText('Ask Ledgerline to fix its failing endpoint')).toBeTruthy();
    expect(screen.queryByText(/Hybrid enforced/)).toBeNull();
  });

  it('reads the layer as absent when the scenario links no asset carrying its data', () => {
    renderDrawer({ ...PQC, assets: 0, passed: 0, failed: 0, untested: 0, carriers: [] });

    expect(screen.getByText(/so the layer reads as absent/)).toBeTruthy();
  });

  it("points to the assets to complete on the control's Assets tab, in the scenario's scope", () => {
    renderDrawer({ ...PQC, assetsToComplete: { ...PQC.assetsToComplete, count: 2 } });

    expect(screen.getByText(/^2 assets this control reaches miss a link, a role or an exposure/)).toBeTruthy();
    const link = screen.getByText("Complete them on the control's Assets tab").closest('a');
    expect(link?.dataset.to).toBe('/$tenantId/{-$organizationId}/controls/$controlId/assets');
    expect(link?.dataset.verdict).toBe('to_complete');
    expect(link?.dataset.control).toBe(PQC.assetsToComplete.controlId);
    expect(link?.dataset.scope).toBe(PQC.assetsToComplete.organizationId);
  });

  it('says nothing of assets to complete when the control has none', () => {
    renderDrawer(PQC);

    expect(screen.queryByText("Complete them on the control's Assets tab")).toBeNull();
  });
});
