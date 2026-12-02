import { describe, expect, it, vi } from 'vitest';
import type { ActivityWatermark } from './activity-recompute';
import { threatActivityService } from '../index';

type RecomputeContext = Parameters<typeof threatActivityService.methods.recomputeActivity>[0];

const NOW = new Date('2026-12-02T00:00:00Z');

const STALE: ActivityWatermark = {
  id: 'actor',
  updatedAt: NOW,
  activityComputedAt: null,
  activityGate: 60,
  lastObservedViaAnalysisId: null,
};

const fakeRun = (hooks: { onEdgesRead?: () => void, onTransactionOpened?: () => void } = {}) => {
  const tx = {
    deleteActivityAnchorsForAnalyses: vi.fn(() => {
      hooks.onTransactionOpened?.();
      return Promise.resolve();
    }),
    insertActivityAnchors: vi.fn(() => Promise.resolve()),
    findActivityAnchorRows: vi.fn(() => Promise.resolve([])),
    updateActivityFold: vi.fn(() => Promise.resolve()),
  };
  const repo = {
    findActivityWatermarks: vi.fn(() => Promise.resolve([STALE])),
    findActivityAttributionEdges: vi.fn(() => {
      hooks.onEdgesRead?.();
      return Promise.resolve([]);
    }),
    findActivityClaimsForAnalyses: vi.fn(() => Promise.resolve({ locations: [], sectors: [], cves: [], techniques: [], actors: [] })),
  };
  const atomic = vi.fn(async (callback: (ctx: { repo: typeof tx }) => Promise<unknown>) => await callback({ repo: tx }));
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- stand-ins for the repository methods and the one dependency the recompute calls
  const context = {
    repo,
    atomic,
    deps: { threatRelevanceSettings: { getThreatRelevanceSettings: () => Promise.resolve({ confidenceGate: 60 }) } },
    eventOrigin: { type: 'job', tenantId: 'tenant', jobKind: 'threat-activity-recompute', interactive: false },
  } as unknown as RecomputeContext;
  return { context, repo, tx, atomic };
};

describe('recomputeActivity abort', () => {
  it('writes nothing when the signal is aborted between the reads', async () => {
    const controller = new AbortController();
    const { context, repo, atomic } = fakeRun({ onEdgesRead: () => controller.abort() });

    const result = await threatActivityService.methods.recomputeActivity(context, { now: NOW, isDailyBooking: false, signal: controller.signal });

    expect(result).toBeUndefined();
    expect(repo.findActivityClaimsForAnalyses).not.toHaveBeenCalled();
    expect(atomic).not.toHaveBeenCalled();
  });

  it('completes the write transaction once it has opened', async () => {
    const controller = new AbortController();
    const { context, tx } = fakeRun({ onTransactionOpened: () => controller.abort() });

    const result = await threatActivityService.methods.recomputeActivity(context, { now: NOW, isDailyBooking: false, signal: controller.signal });

    expect(result).toEqual({ scope: 'changed', rebuilt: 1, folded: 0 });
    expect(tx.insertActivityAnchors).toHaveBeenCalledOnce();
    expect(tx.updateActivityFold).toHaveBeenCalledOnce();
  });
});
