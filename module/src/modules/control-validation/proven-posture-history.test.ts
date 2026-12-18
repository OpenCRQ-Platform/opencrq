import { describe, expect, it } from 'vitest';
import type { CapabilityFunction, EffectiveEdgeState } from '../controls/capability/constants';
import type { EffectiveEdge } from '../controls/capability/effective-coverage';
import type { ControlValidation, ValidationCell } from './engine';
import type { EvidenceTimelineRow, ProvenPostureCounts } from './proven-posture-history';
import { deriveControlValidation } from './engine';
import {
  countCredited,
  countProvenPosture,
  evidenceAsOf,
  linesOwed,
  provenPostureKey,
  replayDays,
} from './proven-posture-history';

const CAP_EDR = 'capability-edr';
const CAP_NDR = 'capability-ndr';
const T1078 = 'technique-t1078';
const T1003 = 'technique-t1003';

const NOW = new Date('2026-08-19T12:00:00Z');
const DAY_MS = 86_400_000;
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * DAY_MS);

const edge = (
  capabilityId: string,
  techniqueId: string,
  fn: CapabilityFunction = 'prevent',
  state: EffectiveEdgeState = 'recommended',
): EffectiveEdge => ({
  capabilityId,
  techniqueId,
  function: fn,
  source: state === 'added' ? 'tenant' : 'catalogue',
  state,
});

const cell = (techniqueId: string, fn: CapabilityFunction, heldTests: number, tests: number): ValidationCell => ({
  techniqueId,
  techniqueExternalId: techniqueId,
  function: fn,
  state: heldTests === tests ? 'validated' : 'contradicted',
  validatedVotes: heldTests === tests ? 1 : 0,
  totalVotes: 1,
  tests,
  heldTests,
  latestProofAt: null,
});

const control = (capabilityId: string, cells: Array<ValidationCell>): ControlValidation => ({
  capabilityId,
  state: 'validated',
  summary: { validatedTechniques: 0, contradictedTechniques: 0, testedTechniques: 0, latestProofAt: null },
  cells,
});

const EDR_DEFINITION = 'definition-edr';

const timelineRow = (overrides: Partial<EvidenceTimelineRow> = {}): EvidenceTimelineRow => ({
  definitionId: EDR_DEFINITION,
  supportingAssetId: 'asset-1',
  mitreTechniqueId: T1078,
  parentTechniqueId: null,
  expectationType: 'prevention',
  securityPlatformType: 'EDR',
  sourceScenarioId: 'scenario-1',
  evaluatedAt: daysAgo(10),
  onHost: true,
  verdicts: [{ id: 'history-1', state: 'dismissed', observedAt: daysAgo(10), recordedAt: daysAgo(10) }],
  standing: [],
  observations: [{ seenAt: daysAgo(10), closedAt: null }],
  ...overrides,
});

describe('countCredited', () => {
  it('counts catalogue and added techniques per control and function', () => {
    const credited = countCredited([
      edge(CAP_EDR, T1078),
      edge(CAP_EDR, T1003, 'prevent', 'added'),
      edge(CAP_EDR, T1078, 'detect'),
    ]);

    expect(credited.get(provenPostureKey(CAP_EDR, 'prevent'))).toBe(2);
    expect(credited.get(provenPostureKey(CAP_EDR, 'detect'))).toBe(1);
  });

  it('leaves out the techniques the tenant removed', () => {
    const credited = countCredited([edge(CAP_EDR, T1078), edge(CAP_EDR, T1003, 'prevent', 'removed')]);

    expect(credited.get(provenPostureKey(CAP_EDR, 'prevent'))).toBe(1);
  });
});

describe('countProvenPosture', () => {
  const credited = new Map([
    [provenPostureKey(CAP_EDR, 'prevent'), 3],
    [provenPostureKey(CAP_NDR, 'detect'), 2],
  ]);

  it('counts techniques for the coverage and tests for the success rate', () => {
    const counts = countProvenPosture(
      [control(CAP_EDR, [cell(T1078, 'prevent', 3, 4), cell(T1003, 'prevent', 0, 5)])],
      credited,
      new Set([CAP_EDR]),
    );

    expect(counts).toEqual([{ capabilityId: CAP_EDR, function: 'prevent', credited: 3, tested: 2, tests: 9, heldTests: 3 }]);
  });

  it('counts each test of a parent and its sub-techniques once, so partial successes show where no technique held', () => {
    const T1003_001 = 'technique-t1003-001';
    const T1003_005 = 'technique-t1003-005';
    const T1555 = 'technique-t1555';
    const T1555_003 = 'technique-t1555-003';
    const others = Array.from({ length: 12 }, (_, index) => `technique-other-${index}`);
    const hostResults = (mitreTechniqueId: string, parentTechniqueId: string | null, heldCount: number, failedCount: number) =>
      Array.from({ length: heldCount + failedCount }, (_, index) => timelineRow({
        supportingAssetId: `host-${index}`,
        mitreTechniqueId,
        parentTechniqueId,
        verdicts: [{ id: `verdict-${mitreTechniqueId}-${index}`, state: index < heldCount ? 'dismissed' : 'applicable', observedAt: daysAgo(10), recordedAt: daysAgo(10) }],
      }));
    const edges = [T1003, T1555, T1555_003, ...others].map((techniqueId) => edge(CAP_EDR, techniqueId));
    const timeline = [
      ...hostResults(T1003, null, 1, 0),
      ...hostResults(T1003_001, T1003, 0, 1),
      ...hostResults(T1003_005, T1003, 0, 1),
      ...hostResults(T1555, null, 1, 2),
      ...hostResults(T1555_003, T1555, 1, 3),
      ...others.flatMap((techniqueId, index) => hostResults(techniqueId, null, 0, index < 10 ? 2 : 1)),
    ];
    const derived = deriveControlValidation(
      { rows: evidenceAsOf(timeline, NOW), edges, definitionControls: [{ definitionId: EDR_DEFINITION, capabilityId: CAP_EDR }], techniqueExternalIds: new Map() },
      { policy: { measuredValidityDays: null }, now: NOW },
    );

    expect(countProvenPosture(derived, countCredited(edges), new Set([CAP_EDR]))).toEqual([
      { capabilityId: CAP_EDR, function: 'prevent', credited: 15, tested: 15, tests: 32, heldTests: 3 },
    ]);
  });

  it('counts a reachable control the derivation never reached as tested 0', () => {
    const counts = countProvenPosture([], credited, new Set([CAP_NDR]));

    expect(counts).toEqual([{ capabilityId: CAP_NDR, function: 'detect', credited: 2, tested: 0, tests: 0, heldTests: 0 }]);
  });

  it('gives a function crediting nothing no entry', () => {
    const counts = countProvenPosture([control(CAP_EDR, [cell(T1078, 'prevent', 1, 1)])], credited, new Set([CAP_EDR]));

    expect(counts.map((entry) => entry.function)).toEqual(['prevent']);
  });

  it('records nothing for a control out of reach', () => {
    expect(countProvenPosture([control(CAP_EDR, [cell(T1078, 'prevent', 1, 1)])], credited, new Set())).toEqual([]);
  });
});

describe('linesOwed', () => {
  const counts: Array<ProvenPostureCounts> = [{ capabilityId: CAP_EDR, function: 'prevent', credited: 3, tested: 2, tests: 5, heldTests: 1 }];
  const key = provenPostureKey(CAP_EDR, 'prevent');

  it('owes a line to a key that has none', () => {
    expect(linesOwed(counts, new Map())).toEqual(counts);
  });

  it('owes nothing when no figure moved', () => {
    expect(linesOwed(counts, new Map([[key, counts[0]]]))).toEqual([]);
  });

  it.each([
    ['credited', { credited: 4 }],
    ['tested', { tested: 1 }],
    ['tests', { tests: 4 }],
    ['heldTests', { heldTests: 2 }],
  ])('owes a line when %s moved', (_, last) => {
    expect(linesOwed(counts, new Map([[key, { ...counts[0], ...last }]]))).toEqual(counts);
  });

  it('owes a zero line to a key the counts no longer carry', () => {
    const withdrawn: ProvenPostureCounts = { capabilityId: CAP_NDR, function: 'detect', credited: 2, tested: 1, tests: 1, heldTests: 1 };

    expect(linesOwed(counts, new Map([[key, counts[0]], [provenPostureKey(CAP_NDR, 'detect'), withdrawn]]))).toEqual([
      { capabilityId: CAP_NDR, function: 'detect', credited: 0, tested: 0, tests: 0, heldTests: 0 },
    ]);
  });

  it('owes nothing to a key already closed by a zero line', () => {
    const closed: ProvenPostureCounts = { capabilityId: CAP_NDR, function: 'detect', credited: 0, tested: 0, tests: 0, heldTests: 0 };

    expect(linesOwed([], new Map([[provenPostureKey(CAP_NDR, 'detect'), closed]]))).toEqual([]);
  });
});

describe('evidenceAsOf', () => {
  it('leaves out a row before its first verdict', () => {
    expect(evidenceAsOf([timelineRow()], daysAgo(11))).toEqual([]);
  });

  it('reads the verdict in force between two verdicts', () => {
    const row = timelineRow({
      evaluatedAt: daysAgo(2),
      verdicts: [
        { id: 'history-1', state: 'dismissed', observedAt: daysAgo(10), recordedAt: daysAgo(10) },
        { id: 'history-2', state: 'applicable', observedAt: daysAgo(2), recordedAt: daysAgo(2) },
      ],
    });

    expect(evidenceAsOf([row], daysAgo(5))[0]).toMatchObject({ runVerdict: 'dismissed', runAt: daysAgo(10) });
    expect(evidenceAsOf([row], daysAgo(1))[0]).toMatchObject({ runVerdict: 'applicable', runAt: daysAgo(2) });
  });

  it('casts no vote from the day a test could not tell, the pass before it no longer counting', () => {
    const row = timelineRow({
      evaluatedAt: daysAgo(2),
      verdicts: [
        { id: 'history-1', state: 'dismissed', observedAt: daysAgo(10), recordedAt: daysAgo(10) },
        { id: 'history-2', state: null, observedAt: daysAgo(4), recordedAt: daysAgo(4) },
      ],
    });

    expect(evidenceAsOf([row], daysAgo(5))[0]).toMatchObject({ runVerdict: 'dismissed', runAt: daysAgo(10) });
    expect(evidenceAsOf([row], daysAgo(1))).toEqual([]);
  });

  it('reads a late verdict from the day it was delivered, dated by its test', () => {
    const row = timelineRow({
      evaluatedAt: daysAgo(2),
      verdicts: [
        { id: 'history-1', state: 'dismissed', observedAt: daysAgo(10), recordedAt: daysAgo(10) },
        { id: 'history-2', state: 'applicable', observedAt: daysAgo(8), recordedAt: daysAgo(2) },
      ],
    });

    expect(evidenceAsOf([row], daysAgo(5))[0]).toMatchObject({ runVerdict: 'dismissed', runAt: daysAgo(10) });
    expect(evidenceAsOf([row], daysAgo(1))[0]).toMatchObject({ runVerdict: 'applicable', runAt: daysAgo(8) });
  });

  it('keeps an evaluation already made and clips a later one to the instant', () => {
    const row = timelineRow({ evaluatedAt: daysAgo(3) });

    expect(evidenceAsOf([row], daysAgo(1))[0]?.evaluatedAt).toEqual(daysAgo(3));
    expect(evidenceAsOf([row], daysAgo(5))[0]?.evaluatedAt).toEqual(daysAgo(5));
  });

  it('drops a result from the day its finding stopped standing, and takes it back when it stands again', () => {
    const row = timelineRow({
      standing: [
        { at: daysAgo(10), standing: true },
        { at: daysAgo(6), standing: false },
        { at: daysAgo(2), standing: true },
      ],
    });

    expect(evidenceAsOf([row], daysAgo(7))).toHaveLength(1);
    expect(evidenceAsOf([row], daysAgo(6))).toEqual([]);
    expect(evidenceAsOf([row], daysAgo(3))).toEqual([]);
    expect(evidenceAsOf([row], daysAgo(1))).toHaveLength(1);
  });

  it('drops a result from the day its last observation closed, and one with no observation at all', () => {
    const row = timelineRow({ observations: [{ seenAt: daysAgo(8), closedAt: daysAgo(4) }] });

    expect(evidenceAsOf([row], daysAgo(5))).toHaveLength(1);
    expect(evidenceAsOf([row], daysAgo(4))).toEqual([]);
    expect(evidenceAsOf([timelineRow({ observations: [] })], daysAgo(5))).toEqual([]);
  });

  it('keeps a result while one of its observations is still open', () => {
    const row = timelineRow({ observations: [{ seenAt: daysAgo(8), closedAt: daysAgo(4) }, { seenAt: daysAgo(9), closedAt: null }] });

    expect(evidenceAsOf([row], daysAgo(1))).toHaveLength(1);
  });

  it('drops a result whose observations were all last seen before the window, reading a later sighting as the day itself', () => {
    const old = timelineRow({ observations: [{ seenAt: daysAgo(10), closedAt: null }] });
    const seenSince = timelineRow({ observations: [{ seenAt: daysAgo(1), closedAt: null }] });

    expect(evidenceAsOf([old], daysAgo(1), daysAgo(9))).toEqual([]);
    expect(evidenceAsOf([old], daysAgo(1), daysAgo(10))).toHaveLength(1);
    expect(evidenceAsOf([seenSince], daysAgo(5), daysAgo(5))).toHaveLength(1);
  });

  it('lets a result unreplayed for longer than the validity window expire', () => {
    const row = timelineRow({ evaluatedAt: daysAgo(60), verdicts: [{ id: 'history-1', state: 'dismissed', observedAt: daysAgo(60), recordedAt: daysAgo(60) }] });
    const derive = (at: Date) => deriveControlValidation(
      {
        rows: evidenceAsOf([row], at),
        edges: [edge(CAP_EDR, T1078)],
        definitionControls: [{ definitionId: EDR_DEFINITION, capabilityId: CAP_EDR }],
        techniqueExternalIds: new Map(),
      },
      { policy: { measuredValidityDays: 30 }, now: at },
    );

    expect(derive(daysAgo(40))).toHaveLength(1);
    expect(derive(daysAgo(20))).toEqual([]);
  });
});

describe('replayDays', () => {
  it('starts on the midnight after the first verdict and stops before now', () => {
    const days = replayDays(new Date('2026-08-16T08:00:00Z'), NOW);

    expect(days).toEqual([
      new Date('2026-08-17T00:00:00Z'),
      new Date('2026-08-18T00:00:00Z'),
      new Date('2026-08-19T00:00:00Z'),
    ]);
  });

  it('goes back no further than the retention', () => {
    const days = replayDays(daysAgo(400), NOW);

    expect(days).toHaveLength(365);
    expect(days[0].getTime()).toBeGreaterThanOrEqual(daysAgo(365).getTime());
  });

  it('replays nothing for a first verdict today, or none at all', () => {
    expect(replayDays(new Date('2026-08-19T01:00:00Z'), NOW)).toEqual([]);
    expect(replayDays(null, NOW)).toEqual([]);
  });
});
