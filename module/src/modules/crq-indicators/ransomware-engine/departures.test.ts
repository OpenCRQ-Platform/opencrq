import { describe, expect, it } from 'vitest';
import type { AppliedControl, DepartureId, EntryLineId, PointEvaluation, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePoint } from './types';
import { REFERENCE_CONFIG } from './constants';
import { evaluateAtPoint } from './evaluate';
import { priceLevers } from './levers';
import { REFERENCE_WIZARD_INPUTS, REFERENCE_WIZARD_POINT } from './reference-fixture';
import { drawWorlds, pointAt } from './worlds';

const only = (...ids: Array<DepartureId>): RansomwareEngineConfig => ({
  ...REFERENCE_CONFIG,
  departures: { ...REFERENCE_CONFIG.departures, ...Object.fromEntries(ids.map((id) => [id, true])) },
});

const point = REFERENCE_WIZARD_POINT;
const inputs = REFERENCE_WIZARD_INPUTS;

const linesOf = (evaluation: PointEvaluation, technique: EntryLineId) =>
  evaluation.classes.flatMap((entry) => entry.lines).filter((line) => line.technique === technique);
const attemptsOf = (evaluation: PointEvaluation, technique: EntryLineId): number =>
  linesOf(evaluation, technique).reduce((sum, line) => sum + line.attempts, 0);
const enterOf = (evaluation: PointEvaluation, technique: EntryLineId): number => linesOf(evaluation, technique)[0].enter;

const withControl = (base: RansomwarePoint, id: string, strength: number, coverage: number): RansomwarePoint => ({
  ...base,
  strength: { ...base.strength, [id]: strength },
  coverage: { ...base.coverage, [id]: coverage },
});

describe('splitRemoteEntry: T1190 and T1133 are two initial access techniques', () => {
  const remote: RansomwareEngineInputs = { ...inputs, techniqueUses: { T1190: 13, T1133: 13, T1078: 24, T1566: 16, T1199: 3 } };
  const config = only('splitRemoteEntry', 'entrySharesFromTenant');
  const grouped = evaluateAtPoint(point, remote, only('entrySharesFromTenant'));
  const split = evaluateAtPoint(point, remote, config);

  it('keeps the attempts of the two techniques equal to those of the grouped one', () => {
    expect(attemptsOf(split, 'T1190') + attemptsOf(split, 'T1133')).toBeCloseTo(attemptsOf(grouped, 'T1190+T1133'), 12);
    expect(attemptsOf(split, 'T1190+T1133')).toBe(0);
  });

  it('lowers T1133 and leaves T1190 as it was when ZTNA is deployed', () => {
    const deployed = evaluateAtPoint(withControl(point, 'ZTNA', 0.44, 1), remote, config);
    expect(enterOf(deployed, 'T1133')).toBeLessThan(enterOf(split, 'T1133'));
    expect(enterOf(deployed, 'T1190')).toBe(enterOf(split, 'T1190'));
  });

  it('reads PATCH nowhere else than in the open share: with it fixed, no PATCH strength moves the entry', () => {
    const patched = evaluateAtPoint(withControl(point, 'PATCH', 0.88, 1), remote, config);
    expect(enterOf(patched, 'T1190')).toBe(enterOf(split, 'T1190'));
    expect(enterOf(patched, 'T1133')).toBe(enterOf(split, 'T1133'));
    expect(linesOf(patched, 'T1190')[0].applied.some((entry) => entry.controlId === 'PATCH')).toBe(false);
  });

  it('lowers T1190 when the open share falls, which is how PATCH acts', () => {
    const fewer = evaluateAtPoint({ ...point, openShare: point.openShare / 2 }, remote, config);
    expect(enterOf(fewer, 'T1190')).toBeLessThan(enterOf(split, 'T1190'));
  });

  it('lowers T1133 when the identity platform gets stronger', () => {
    const stronger = evaluateAtPoint(withControl(point, 'IDP', 0.8, 1), remote, config);
    expect(enterOf(stronger, 'T1133')).toBeLessThan(enterOf(split, 'T1133'));
  });
});

describe('firewallOnce: the firewall counts once per technique', () => {
  const appliedOf = (evaluation: PointEvaluation): ReadonlyArray<AppliedControl> => evaluation.classes[0].lines.flatMap((line) => line.applied);
  const countByTechnique = (applied: ReadonlyArray<AppliedControl>, controlId: string): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const entry of applied.filter((candidate) => candidate.controlId === controlId)) {
      counts.set(entry.techniqueId, (counts.get(entry.techniqueId) ?? 0) + 1);
    }
    return counts;
  };

  it('counts it twice on the remote entry in the reference model', () => {
    const counts = countByTechnique(evaluateAtPoint(point, inputs, REFERENCE_CONFIG).classes[0].lines.filter((line) => line.technique === 'T1190+T1133').flatMap((line) => line.applied), 'NGFW');
    expect(Math.max(...counts.values())).toBeGreaterThan(1);
  });

  it('applies it at most once to any technique', () => {
    const applied = evaluateAtPoint(point, inputs, only('firewallOnce')).classes[0].lines.filter((line) => line.technique === 'T1190+T1133').flatMap((line) => line.applied);
    expect(applied.some((entry) => entry.controlId === 'NGFW' && entry.step === 'entry')).toBe(true);
    expect(applied.some((entry) => entry.controlId === 'NGFW' && entry.step === 'reach')).toBe(true);
    expect(Math.max(...countByTechnique(applied, 'NGFW').values())).toBe(1);
  });

  it('does not apply it in the reach step when no lateral technique is one it stops', () => {
    const uncovered: RansomwareEngineInputs = {
      ...inputs,
      controls: inputs.controls.map((control) => (control.id === 'NGFW' ? { ...control, prevents: [] } : control)),
    };
    const applied = appliedOf(evaluateAtPoint(point, uncovered, only('firewallOnce')));
    expect(applied.some((entry) => entry.controlId === 'NGFW' && entry.step === 'reach')).toBe(false);
  });

  it('gives the segmentation control a lever only once it is read', () => {
    const withSegmentation: RansomwareEngineInputs = {
      ...inputs,
      controls: [...inputs.controls, { id: 'MSEG', strengthRung: 'L1', coverageBucket: 'L1', prevents: ['reach-b'] }],
    };
    const priced = (config: RansomwareEngineConfig) => {
      const worlds = drawWorlds(withSegmentation, config, 1000, 'mseg');
      const baseline = new Float64Array(1000).map((_, world) => evaluateAtPoint(pointAt(worlds, world, 1), withSegmentation, config).ale);
      return priceLevers(withSegmentation, config, worlds, baseline).find((lever) => lever.controlExternalId === 'MSEG' && lever.dimension === 'strength');
    };
    expect(priced(REFERENCE_CONFIG)?.aleReductionMean).toBe(0);
    expect(priced(only('firewallOnce'))?.aleReductionMean).toBeGreaterThan(0);
  });
});

describe('stepsFromEdges: the step shares are computed from the step techniques', () => {
  it('gives back the rounded shares of the reference model from techniques weighted 40/60, 50/20/30 and 60/40', () => {
    const rounded = evaluateAtPoint(point, inputs, REFERENCE_CONFIG);
    const computed = evaluateAtPoint(point, inputs, only('stepsFromEdges'));
    for (const [index, entry] of rounded.classes.entries()) {
      const line = entry.lines[0];
      const other = computed.classes[index].lines[0];
      expect(other.rightsPass).toBeCloseTo(line.rightsPass, 9);
      expect(other.reachPass).toBeCloseTo(line.reachPass, 9);
      expect(other.encryptPass).toBeCloseTo(line.encryptPass, 9);
    }
    expect(computed.ale).toBeCloseTo(rounded.ale, 6);
  });

  it('lets nothing stop a step with no technique', () => {
    const none = evaluateAtPoint(point, { ...inputs, stepTechniques: { rights: [], reach: [], encrypt: [] } }, only('stepsFromEdges'));
    expect(none.classes[0].lines[0].reachPass).toBe(1);
  });
});

describe('entrySharesFromTenant: the initial access techniques come from the tenant', () => {
  it('plays no phishing when the tenant uses none', () => {
    const noPhishing: RansomwareEngineInputs = { ...inputs, techniqueUses: { T1190: 26, T1078: 24, T1199: 3 } };
    const evaluation = evaluateAtPoint(point, noPhishing, only('entrySharesFromTenant'));
    expect(attemptsOf(evaluation, 'T1566')).toBe(0);
    expect(evaluateAtPoint(point, noPhishing, REFERENCE_CONFIG).classes[0].lines.map((line) => line.technique)).toContain('T1566');
  });

  it('plays nothing and costs nothing without any technique use', () => {
    const empty = evaluateAtPoint(point, { ...inputs, techniqueUses: {} }, only('entrySharesFromTenant'));
    expect(empty.ale).toBe(0);
    expect(empty.lef).toBe(0);
  });

  it('reads the fixed mixture of the reference model when the departure is off', () => {
    expect(evaluateAtPoint(point, { ...inputs, techniqueUses: {} }, REFERENCE_CONFIG).ale).toBeCloseTo(11_870.52, 2);
  });
});

describe('judgmentRanges: the judgments are drawn in ranges', () => {
  const size = 20_000;
  const centered: RansomwareEngineConfig = {
    ...only('judgmentRanges'),
    constants: {
      ...REFERENCE_CONFIG.constants,
      clickRange: { kind: 'judgment', value: { min: 0.02, likely: 0.05, max: 0.08 } },
      validCredentialShareRange: { kind: 'judgment', value: { min: 0.3, likely: 0.5, max: 0.7 } },
      credentialLureShareRange: { kind: 'judgment', value: { min: 0.5, likely: 0.7, max: 0.9 } },
    },
  };
  const worlds = drawWorlds(inputs, centered, size, 'judgments');
  const mean = (column: Float64Array): number => column.reduce((sum, value) => sum + value, 0) / size;

  it('draws a column per judgment, spread in the range', () => {
    for (const [name, column] of Object.entries(worlds.judgments)) {
      expect(Math.max(...column), name).toBeGreaterThan(Math.min(...column));
    }
    expect(Math.min(...worlds.judgments.click)).toBeGreaterThanOrEqual(0.02);
    expect(Math.max(...worlds.judgments.click)).toBeLessThanOrEqual(0.08);
  });

  it('keeps the mean at the reference model value when the range is centred on it', () => {
    expect(mean(worlds.judgments.click)).toBeCloseTo(0.05, 3);
    expect(Math.abs(mean(worlds.judgments.click) / 0.05 - 1)).toBeLessThan(0.01);
    expect(Math.abs(mean(worlds.judgments.validCredentialShare) / 0.5 - 1)).toBeLessThan(0.01);
    expect(Math.abs(mean(worlds.judgments.credentialLureShare) / 0.7 - 1)).toBeLessThan(0.01);
  });

  it('holds the judgments at the reference model values when the departure is off', () => {
    const off = drawWorlds(inputs, REFERENCE_CONFIG, 100, 'judgments');
    expect(new Set(off.judgments.click)).toEqual(new Set([0.05]));
  });
});

describe('logNormalAttempts: the attempts are read as a log-normal on the 5 % and 95 % bounds', () => {
  const size = 20_000;
  const pert = drawWorlds(inputs, REFERENCE_CONFIG, size, 'attempts').attempts;
  const logNormal = drawWorlds(inputs, only('logNormalAttempts'), size, 'attempts').attempts;
  const mean = (column: Float64Array): number => column.reduce((sum, value) => sum + value, 0) / size;

  it('has a higher mean than the PERT of the same bounds', () => {
    expect(mean(logNormal)).toBeGreaterThan(mean(pert));
  });

  it('falls back on the bounds at its 5 % and 95 % quantiles', () => {
    const sorted = Float64Array.from(logNormal).sort();
    expect(Math.abs(sorted[Math.floor(0.05 * size)] / 0.04 - 1)).toBeLessThan(0.01);
    expect(Math.abs(sorted[Math.floor(0.95 * size)] / 0.18 - 1)).toBeLessThan(0.01);
  });

  it('keeps the PERT when the low bound is not positive', () => {
    const zero = drawWorlds({ ...inputs, attemptsPerYear: { min: 0, likely: 0.085, max: 0.18 } }, only('logNormalAttempts'), 100, 'attempts').attempts;
    expect(Math.min(...zero)).toBeGreaterThanOrEqual(0);
  });
});
