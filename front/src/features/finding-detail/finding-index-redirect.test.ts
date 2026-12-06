import { isRedirect } from '@tanstack/react-router';
import { describe, expect, it, vi } from 'vitest';
import { Route } from '../../routes/_auth/$tenantId/{-$organizationId}/findings/$evidenceId/index';

const getEvidenceDetail = vi.hoisted(() => vi.fn());

vi.mock('../../lib', () => ({
  readByAddress: <T>(read: Promise<T>): Promise<T> => read,
  trpcClient: { supportingAssets: { getEvidenceDetail: { query: getEvidenceDetail } } },
}));

const PARAMS = { tenantId: 'tenant-1', organizationId: undefined, evidenceId: '00000000-0000-0000-0000-0000000000e1' };

const NO_KIND = { cveId: null, misconfigurationCheck: null, misconfigurationKind: null };

/** What the bare URL of a finding does: the redirect it throws, or undefined when it renders there. */
const openBareUrl = async (finding: Record<string, unknown>): Promise<unknown> => {
  getEvidenceDetail.mockResolvedValueOnce(finding);
  const { loader } = Route.options;
  if (typeof loader !== 'function') {
    throw new Error('the bare finding route has no loader');
  }
  try {
    await Reflect.apply(loader, undefined, [{ params: PARAMS }]);
    return undefined;
  } catch (thrown) {
    return thrown;
  }
};

describe('the bare URL of a finding', () => {
  it('should send a misconfiguration finding to its Overview tab, as a CVE finding', async () => {
    for (const finding of [
      { ...NO_KIND, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_hybrid_key_exchange' },
      { ...NO_KIND, cveId: 'CVE-2026-0001' },
    ]) {
      const thrown = await openBareUrl(finding);
      expect(isRedirect(thrown)).toBe(true);
      expect(thrown).toMatchObject({ options: { to: 'overview' } });
    }
  });

  it('should keep a technique expectation finding at the bare URL, the page it has', async () => {
    expect(await openBareUrl({ ...NO_KIND, expectationType: 'prevention', mitreTechniqueExternalId: 'T1190' })).toBeUndefined();
  });
});
