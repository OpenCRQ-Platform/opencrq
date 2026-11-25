import { describe, expect, it } from 'vitest';
import type { PrimaryGraphLink } from './primary-asset-graph-utils';
import {
  blastRadius,
  blastWalk,
  combinedBlastRadius,
  failingReachedByAnother,
  fallingCounts,
  freestAngle,
  loopNeeded,
  loopReturn,
  outageChain,
  pickedPrimaryAssets,
  radialLayout,
  requirementSlotId,
  requirementSlots,
  sourceRingRadius,
  strengthTally,
} from './blast-radius-utils';

const link = (id: string, dependentAssetId: string, providerAssetId: string, strength: PrimaryGraphLink['strength']): PrimaryGraphLink => ({
  id, dependentAssetId, providerAssetId, strength, dependencyResourceTypeId: null, dependencyResourceTypeName: null,
});

const LINKS = [
  link('l1', 'support', 'saas', 'critical'),
  link('l2', 'onboarding', 'support', 'minor'),
  link('l3', 'billing', 'onboarding', 'critical'),
  link('l4', 'portal', 'saas', 'important'),
  link('l5', 'saas', 'hosting', 'critical'),
  link('l6', 'hosting', 'billing', 'minor'),
];

const radiusOf = (shown: Array<PrimaryGraphLink['strength']>) => blastRadius(LINKS, 'saas', blastWalk(LINKS, 'saas'), new Set(shown));

describe('blastRadius', () => {
  it('keeps what the threshold shows and counts the rest as hidden', () => {
    const { hits, hiddenCount } = radiusOf(['critical', 'important']);

    expect(hits.map((hit) => hit.assetId).sort()).toEqual(['portal', 'support']);
    expect(hiddenCount).toBe(3);
  });

  it('draws an asset under the threshold as context when one kept hangs from it', () => {
    const { hits } = radiusOf(['critical']);

    expect(hits.find((hit) => hit.assetId === 'support')).toMatchObject({ isContext: false, parentId: 'saas', linkStrength: 'critical' });
    expect(hits.some((hit) => hit.assetId === 'portal')).toBe(false);
  });

  it('keeps an asset the centre also needs as falling, with the path by which the centre needs it', () => {
    const { hits } = radiusOf(['critical', 'important', 'minor', 'unknown']);

    expect(hits.find((hit) => hit.assetId === 'hosting')).toMatchObject({ isContext: false, distance: 4, loopPath: ['saas', 'hosting'] });
    expect(hits.find((hit) => hit.assetId === 'billing')).toMatchObject({ isContext: false, loopPath: ['saas', 'hosting', 'billing'] });
    expect(hits.find((hit) => hit.assetId === 'portal')?.loopPath).toBeNull();
  });

  it('starts a supporting asset from the primary assets it supports, links that no threshold hides', () => {
    const walk = blastWalk(LINKS, 'server', ['support']);
    const { hits } = blastRadius(LINKS, 'server', walk, new Set(['critical']));

    expect(hits.find((hit) => hit.assetId === 'support')).toMatchObject({ distance: 1, weakest: null, linkStrength: null, isContext: false });
    expect(hits.find((hit) => hit.assetId === 'billing')).toBeUndefined();
  });
});

describe('combinedBlastRadius', () => {
  it('reaches each asset at its shortest distance from any failing asset and names every one reaching it', () => {
    const links = [
      link('a1', 'shared', 'a', 'critical'), link('b1', 'shared', 'b', 'critical'),
      link('a2', 'onlyA', 'a', 'critical'), link('b2', 'far', 'shared', 'critical'),
      link('b3', 'b', 'a', 'minor'),
    ];
    const { hits, hiddenCount } = combinedBlastRadius(links, [{ id: 'a' }, { id: 'b' }], new Set(['critical']));
    const byId = Object.fromEntries(hits.map((hit) => [hit.assetId, hit]));

    expect(byId.shared).toMatchObject({ distance: 1, reachedBy: ['a', 'b'] });
    expect(byId.onlyA).toMatchObject({ distance: 1, reachedBy: ['a'] });
    expect(byId.far).toMatchObject({ distance: 2, reachedBy: ['a', 'b'] });
    expect(byId.b).toBeUndefined();
    expect(hiddenCount).toBe(0);
  });
});

describe('radialLayout', () => {
  it('puts each asset on the ring of its distance, the rings evenly spaced', () => {
    const { hits } = radiusOf(['critical', 'important', 'minor', 'unknown']);
    const { placements, radii } = radialLayout('saas', hits, new Map(), 100, 50);

    expect(placements.get('saas')).toMatchObject({ x: 0, y: 0, ring: 0 });
    for (const hit of hits) {
      const placement = placements.get(hit.assetId);
      expect(placement?.ring).toBe(hit.distance);
      expect(Math.hypot(placement?.x ?? 0, placement?.y ?? 0)).toBeCloseTo(radii[hit.distance]);
    }
    expect(radii[2] - radii[1]).toBeCloseTo(radii[1]);
  });

  it('keeps a child inside its parent\'s sector, so branches never cross', () => {
    const links = [
      link('a', 'a', 'c', 'critical'), link('b', 'b', 'c', 'critical'),
      link('a1', 'a1', 'a', 'critical'), link('a2', 'a2', 'a', 'critical'),
      link('b1', 'b1', 'b', 'critical'), link('b2', 'b2', 'b', 'critical'),
    ];
    const { hits } = blastRadius(links, 'c', blastWalk(links, 'c'), new Set(['critical']));
    const { placements } = radialLayout('c', hits, new Map(), 100, 50);
    const angle = (id: string): number => placements.get(id)?.angle ?? 0;

    const aSide = [angle('a1'), angle('a2')];
    const bSide = [angle('b1'), angle('b2')];
    expect(Math.max(...aSide) < Math.min(...bSide) || Math.max(...bSide) < Math.min(...aSide)).toBe(true);
  });
});

describe('pickedPrimaryAssets', () => {
  const primary = new Set(['a', 'b', 'c', 'd']);

  it('keeps the primary assets once each, in the order picked, and drops the other nodes', () => {
    expect(pickedPrimaryAssets(['c', 'slot:req', 'a', 'c', 'x'], primary, 5)).toEqual(['c', 'a']);
  });

  it('stops at the limit', () => {
    expect(pickedPrimaryAssets(['d', 'c', 'b', 'a'], primary, 2)).toEqual(['d', 'c']);
  });

  it('is empty when nothing picked is a primary asset', () => {
    expect(pickedPrimaryAssets(['x'], primary, 5)).toEqual([]);
  });
});

describe('fallingCounts', () => {
  it('counts what falls through the links the threshold shows, at any distance', () => {
    const counts = fallingCounts(LINKS, ['saas', 'support', 'portal'], new Set(['critical', 'important']));

    expect(counts).toEqual(new Map([['saas', 2], ['support', 0], ['portal', 0]]));
  });

  it('counts every asset reached once every strength is shown', () => {
    const counts = fallingCounts(LINKS, ['saas'], new Set(['critical', 'important', 'minor', 'unknown']));

    expect(counts.get('saas')).toBe(5);
  });
});

describe('strengthTally', () => {
  it('counts each asset once, under its strongest reach, and leaves the failing assets out', () => {
    const tally = strengthTally(
      [
        [{ assetId: 'x', weakest: 'minor' }, { assetId: 'b', weakest: 'critical' }],
        [{ assetId: 'x', weakest: 'critical' }, { assetId: 'y', weakest: null }],
      ],
      new Set(['a', 'b']),
    );

    expect(tally).toEqual({ critical: 1, important: 0, minor: 0, unknown: 0, direct: 1 });
  });
});

describe('failingReachedByAnother', () => {
  it('names a failing asset another one\'s outage reaches', () => {
    const walks = new Map([['a', [{ assetId: 'b' }, { assetId: 'x' }]], ['b', [{ assetId: 'x' }]], ['c', []]]);

    expect(failingReachedByAnother(walks)).toEqual(['b']);
  });
});

describe('sourceRingRadius', () => {
  const box = { halfWidth: 100, above: 20, below: 40 };

  it('keeps two failing assets side by side far enough for their names', () => {
    const radius = sourceRingRadius([0, Math.PI], [box, box], 10);

    expect(radius * 2).toBeGreaterThanOrEqual(200);
  });

  it('needs only the height of a name for two failing assets one above the other', () => {
    const radius = sourceRingRadius([-Math.PI / 2, Math.PI / 2], [box, box], 10);

    expect(radius * 2).toBeGreaterThanOrEqual(60);
    expect(radius * 2).toBeLessThan(200);
  });
});

describe('freestAngle', () => {
  it('places a ring label at the top when it is clear, else at the next clear point clockwise', () => {
    expect(freestAngle(100, [{ x: 100, y: 0 }], 4, 50)).toBeCloseTo(-Math.PI / 2);
    expect(freestAngle(100, [{ x: 0, y: -100 }], 4, 50)).toBeCloseTo(0);
  });

  it('falls back on the point furthest from every node when none is clear', () => {
    expect(freestAngle(100, [{ x: 0, y: -100 }, { x: 100, y: 0 }, { x: -100, y: 0 }], 4, 500)).toBeCloseTo(Math.PI / 2);
  });
});

describe('radialLayout with several failing assets', () => {
  it('puts the failing assets on a ring wide enough for their names, the first ring past them', () => {
    const sources = ['a', 'b', 'c'].map((id) => ({
      assetId: id, distance: 0, path: ['root', id], weakest: null, loopPath: null, parentId: 'root', linkStrength: null, isContext: false, reachedBy: [id],
    }));
    const hit = { ...sources[0], assetId: 'h', distance: 1, path: ['root', 'a', 'h'], parentId: 'a' };
    const boxes = new Map(['a', 'b', 'c'].map((id) => [id, { halfWidth: 100, above: 26, below: 60 }]));
    const { placements, radii } = radialLayout('root', [...sources, hit], new Map(), 100, 50, 300, new Map(), boxes);
    const [b, c] = [placements.get('b'), placements.get('c')];

    expect(Math.abs((b?.x ?? 0) - (c?.x ?? 0)) >= 200 || Math.abs((b?.y ?? 0) - (c?.y ?? 0)) >= 86).toBe(true);
    expect(radii[1] - radii[0]).toBeGreaterThan(60);
  });
});

describe('requirementSlots', () => {
  it('hangs each requirement one ring past its parent, a failing asset on ring 0', () => {
    const { hits } = radiusOf(['critical', 'important']);
    const slots = requirementSlots([
      { requirementId: 'own', parentId: 'saas' },
      { requirementId: 'through', parentId: 'support' },
    ], hits);

    expect(slots).toEqual([
      expect.objectContaining({ assetId: requirementSlotId('own'), parentId: 'saas', distance: 1, isContext: false, reachedBy: [] }),
      expect.objectContaining({ assetId: requirementSlotId('through'), parentId: 'support', distance: 2 }),
    ]);
    expect(requirementSlotId('support')).not.toBe('support');
  });

  it('places the requirements on the layout past their parents, without moving the assets off their rings', () => {
    const { hits } = radiusOf(['critical', 'important']);
    const slots = requirementSlots([{ requirementId: 'through', parentId: 'support' }], hits);
    const { placements } = radialLayout('saas', [...hits, ...slots], new Map(), 100, 50);

    expect(placements.get(requirementSlotId('through'))?.ring).toBe(2);
    for (const hit of hits) {
      expect(placements.get(hit.assetId)?.ring).toBe(hit.distance);
    }
  });
});

describe('loopReturn', () => {
  it('names the asset needing the hit back, and the nearest drawn one on the way back to the failing asset', () => {
    expect(loopReturn(['saas', 'hosting', 'billing'], new Set(['saas', 'billing']))).toEqual({ partnerId: 'hosting', drawnId: 'saas' });
    expect(loopReturn(['saas', 'hosting'], new Set(['saas']))).toEqual({ partnerId: 'saas', drawnId: 'saas' });
    expect(loopReturn(['saas', 'hosting'], new Set())).toEqual({ partnerId: 'saas', drawnId: null });
  });
});

describe('loopNeeded', () => {
  it('names the asset the hit also needs, and the nearest drawn one on the way to it', () => {
    expect(loopNeeded(['hit', 'hosting', 'saas'], new Set(['hit', 'hosting']))).toEqual({ neededId: 'saas', drawnId: 'hosting' });
    expect(loopNeeded(['hit', 'saas'], new Set(['hit', 'saas']))).toEqual({ neededId: 'saas', drawnId: 'saas' });
    expect(loopNeeded(['hit', 'saas'], new Set(['hit']))).toEqual({ neededId: 'saas', drawnId: null });
  });
});

describe('outageChain', () => {
  it('walks from the failing asset to the hit, each step with the link that reaches it', () => {
    const { hits } = radiusOf(['critical', 'important', 'minor', 'unknown']);
    const billing = hits.find((hit) => hit.assetId === 'billing');
    if (billing === undefined) {
      throw new Error('billing is not reached');
    }

    expect(outageChain(billing, hits)).toEqual([
      { id: 'saas', strength: null },
      { id: 'support', strength: 'critical' },
      { id: 'onboarding', strength: 'minor' },
      { id: 'billing', strength: 'critical' },
    ]);
  });
});
