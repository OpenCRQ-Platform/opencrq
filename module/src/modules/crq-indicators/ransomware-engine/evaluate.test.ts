import { describe, expect, it } from 'vitest';
import type { EntryLineId, RansomwarePoint } from './types';
import { REFERENCE_CONFIG } from './constants';
import { evaluateAtPoint } from './evaluate';
import { REFERENCE_WIZARD } from './reference-fixture';

const { inputs, point } = REFERENCE_WIZARD;
const evaluation = evaluateAtPoint(point, inputs, REFERENCE_CONFIG);

const lineOf = (attackerClass: 'middle' | 'state', technique: EntryLineId) => {
  const found = evaluation.classes.find((entry) => entry.attackerClass === attackerClass)?.lines.find((line) => line.technique === technique);
  if (found === undefined) {
    throw new Error(`no line ${attackerClass} ${technique}`);
  }
  return found;
};

describe('evaluateAtPoint on the reference model wizard stage', () => {
  it('gives the loss at the centre', () => {
    expect(evaluation.ale).toBeCloseTo(11_870.52, 2);
  });

  it('gives the number of encryptions a year', () => {
    expect(evaluation.lef).toBeCloseTo(0.0114878, 7);
  });

  it('counts the attempts of each technique', () => {
    const attempts = (technique: EntryLineId) => lineOf('middle', technique).attempts + lineOf('state', technique).attempts;
    expect(attempts('T1190+T1133')).toBeCloseTo(0.032029, 6);
    expect(attempts('T1078')).toBeCloseTo(0.029565, 6);
    expect(attempts('T1566')).toBeCloseTo(0.019710, 6);
    expect(attempts('T1199')).toBeCloseTo(0.003696, 6);
  });

  it.each([
    ['middle', 'T1190+T1133', 0.137869, 0.050419],
    ['middle', 'T1078', 0.402936, 0.150021],
    ['middle', 'T1566', 0.349673, 0.129387],
    ['middle', 'T1199', 0.1, 0.036570],
    ['state', 'T1190+T1133', 0.167578, 0.091418],
    ['state', 'T1078', 0.441297, 0.243456],
    ['state', 'T1566', 0.488132, 0.268312],
    ['state', 'T1199', 0.1, 0.054553],
  ] as const)('gives the chance to enter and to get to the end of %s %s', (attackerClass, technique, enter, end) => {
    expect(lineOf(attackerClass, technique).enter).toBeCloseTo(enter, 6);
    expect(lineOf(attackerClass, technique).encrypted).toBeCloseTo(end, 6);
  });

  it('gives the loss of each technique', () => {
    const loss = (technique: EntryLineId) => lineOf('middle', technique).loss + lineOf('state', technique).loss;
    expect(loss('T1190+T1133')).toBeCloseTo(2212.09, 2);
    expect(loss('T1078')).toBeCloseTo(5725.87, 2);
    expect(loss('T1566')).toBeCloseTo(3765.28, 2);
    expect(loss('T1199')).toBeCloseTo(167.28, 2);
  });

  it('gives the chance to enter over the mixture of the classes', () => {
    const entered = (technique: EntryLineId) => {
      const middle = lineOf('middle', technique);
      const state = lineOf('state', technique);
      return (middle.attempts * middle.enter + state.attempts * state.enter) / (middle.attempts + state.attempts);
    };
    expect(entered('T1190+T1133')).toBeCloseTo(0.14975, 5);
    expect(entered('T1078')).toBeCloseTo(0.41828, 5);
    expect(entered('T1566')).toBeCloseTo(0.40506, 5);
    expect(entered('T1199')).toBeCloseTo(0.1, 6);
  });
});

describe('evaluateAtPoint, directions and edges', () => {
  const withControls = (strength: Record<string, number>, coverage: Record<string, number>): RansomwarePoint => ({ ...point, strength, coverage });

  it('gives each chance its maximum with no control at all', () => {
    const bare = evaluateAtPoint(withControls({}, {}), inputs, REFERENCE_CONFIG);
    for (const [index, entry] of bare.classes.entries()) {
      for (const [lineIndex, line] of entry.lines.entries()) {
        const declared = evaluation.classes[index].lines[lineIndex];
        expect(line.enter).toBeGreaterThanOrEqual(declared.enter);
        expect(line.encrypted).toBeGreaterThanOrEqual(declared.encrypted);
      }
    }
    expect(bare.ale).toBeGreaterThan(evaluation.ale);
  });

  it('never raises the loss when a control gets stronger', () => {
    for (const id of Object.keys(point.strength)) {
      const stronger = evaluateAtPoint(withControls({ ...point.strength, [id]: point.strength[id] + 0.2 }, point.coverage), inputs, REFERENCE_CONFIG);
      expect(stronger.ale, id).toBeLessThanOrEqual(evaluation.ale);
      const wider = evaluateAtPoint(withControls(point.strength, { ...point.coverage, [id]: Math.min(1, point.coverage[id] + 0.2) }), inputs, REFERENCE_CONFIG);
      expect(wider.ale, id).toBeLessThanOrEqual(evaluation.ale);
    }
  });

  it('splits every attempt into not entered, stopped in the chain, contained or encrypted', () => {
    for (const entry of evaluation.classes) {
      for (const line of entry.lines) {
        expect(line.enter).toBeGreaterThanOrEqual(line.containment + line.encrypted - 1e-12);
      }
    }
  });

  it('gives the remote entry no chance without an internet-facing line, and keeps its attempts', () => {
    const closed = evaluateAtPoint(point, { ...inputs, exposedTargets: [] }, REFERENCE_CONFIG);
    const line = closed.classes[0].lines.find((candidate) => candidate.technique === 'T1190+T1133');
    expect(line?.enter).toBe(0);
    expect(line?.attempts).toBeGreaterThan(0);
  });

  it('gives phishing no chance without people', () => {
    const none = evaluateAtPoint(point, { ...inputs, people: null }, REFERENCE_CONFIG);
    expect(none.classes[0].lines.find((candidate) => candidate.technique === 'T1566')?.enter).toBe(0);
  });

  it('lets an absent control, or one at zero, block nothing', () => {
    const absent = evaluateAtPoint(withControls({ ...point.strength, EDR: 0 }, point.coverage), inputs, REFERENCE_CONFIG);
    const { EDR: _dropped, ...withoutEdr } = point.strength;
    const missing = evaluateAtPoint({ ...point, strength: withoutEdr }, inputs, REFERENCE_CONFIG);
    expect(missing.ale).toBeCloseTo(absent.ale, 6);
  });

  it('skips an attacker class with no share', () => {
    const none = evaluateAtPoint({ ...point, stateShare: 0 }, inputs, REFERENCE_CONFIG);
    expect(none.classes.map((entry) => entry.attackerClass)).toEqual(['middle']);
  });
});
