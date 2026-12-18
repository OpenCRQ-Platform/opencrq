import { describe, expect, it } from 'vitest';
import type { PendingLinkRow } from './openaev-pending-links';
import { linksOfPendingRows } from './openaev-pending-links';

const BASE = 'https://openaev.example.com';

const row = (overrides: Partial<PendingLinkRow> = {}): PendingLinkRow => ({
  assetEvidenceSourceId: 'source-1',
  openaevTenantId: 'tenant-1',
  injectId: null,
  simulationId: null,
  findingId: null,
  findingsTab: false,
  ...overrides,
});

describe('linksOfPendingRows', () => {
  it('opens the inject in its simulation, on its findings tab when the row says so', () => {
    expect(linksOfPendingRows(BASE, [
      row({ injectId: 'inject-1', simulationId: 'sim-1', findingsTab: true }),
      row({ assetEvidenceSourceId: 'source-2', injectId: 'inject-2', simulationId: 'sim-1' }),
    ])).toEqual([
      { id: 'source-1', link: `${BASE}/tenant-1/admin/simulations/sim-1/injects/inject-1/findings` },
      { id: 'source-2', link: `${BASE}/tenant-1/admin/simulations/sim-1/injects/inject-2` },
    ]);
  });

  it('falls back to the simulation, then to the finding', () => {
    expect(linksOfPendingRows(BASE, [
      row({ simulationId: 'sim-1', findingId: 'finding-1' }),
      row({ assetEvidenceSourceId: 'source-2', findingId: 'finding-2' }),
    ])).toEqual([
      { id: 'source-1', link: `${BASE}/tenant-1/admin/simulations/sim-1` },
      { id: 'source-2', link: `${BASE}/tenant-1/admin/findings?open=finding-2` },
    ]);
  });

  it('yields nothing for a row that names no object, and links without a tenant segment when the row has none', () => {
    expect(linksOfPendingRows(BASE, [row(), row({ assetEvidenceSourceId: 'source-2', openaevTenantId: null, simulationId: 'sim-9' })]))
      .toEqual([{ id: 'source-2', link: `${BASE}/admin/simulations/sim-9` }]);
  });
});
