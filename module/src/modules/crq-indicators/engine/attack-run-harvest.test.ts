import { describe, expect, it } from 'vitest';
import type { AttackRunActorClass, AttackRunConstants, AttackRunControl, AttackRunGroup, AttackRunLawInputs, AttackRunTechnique } from './attack-run-law';
import type { DoorEstate } from './attack-run-door';
import type { AttackRunEvaluation } from './attack-run-evaluation';
import type { EngineRunControl, EngineRunInputs, EngineRunResult } from './engine-run';
import type { DecryptLaterLoss } from './decrypt-later';
import { compileAttackRunLaw } from './attack-run-law';
import { evaluateAttackRun, evaluateBaseline, evaluateWhatIf, prepareWorld, refreshWorld } from './attack-run-evaluation';
import { buildObstacles } from './attack-run-obstacles';
import { HARVEST_STEP } from './attack-walk';
import { createEngineRun } from './engine-run';
import { decryptedWhileSensitive } from './decrypt-later';

/**
 * An outcome ending on a harvest: a foothold, then one step playing the harvest techniques whatever
 * their tactic, on the assets holding the scenario's data, or the capture alone around the door.
 */

const CONSTANTS: AttackRunConstants = {
  visitQuota: 5,
  populationDetectionCap: 7,
  unknownFlawFloorScale: 0.04,
  detectionScale: 0.0383,
  signalGain: 0.3,
  execFloor: 0.3,
  postDetectionRate: 0.7,
  coupleSuccessCap: 0.98,
  actorExploitedCveFloor: 0.9,
};

const STATE_SPONSORED: AttackRunActorClass = { capability: 0.9, stealth: 0.8, patience: 0.05, attackRunDays: 90 };

const technique = (
  externalId: string,
  tacticExternalIds: ReadonlyArray<string>,
  prevalence?: number,
  families: AttackRunTechnique['families'] = ['host'],
): AttackRunTechnique => ({ externalId, tacticExternalIds, families, pathFamilies: families, populationScoped: false, prevalence });

const HARVEST = ['T1040', 'T1020'];

/** A door, a discovery technique, and two harvest techniques of other tactics: no lateral movement anywhere. */
const REPERTOIRE: ReadonlyArray<AttackRunTechnique> = [
  technique('X1', ['TA0001']),
  technique('X3', ['TA0007']),
  technique('T1040', ['TA0006', 'TA0007']),
  technique('T1020', ['TA0010']),
];

const group = (id: string, matched: boolean, exposure: AttackRunGroup['exposure'] = 'internal', assets = 10): AttackRunGroup => ({
  id,
  family: 'host',
  assets,
  exposure,
  criticality: 'medium',
  matchedByScenarioGroup: matched,
});

const DATA_HOLDERS = group('data-holders', true);
const OTHERS = group('others', false, 'internal', 200);

/** One asset whose exploit is certain, so the door clears at the cap whatever the world. */
const OPEN_DOOR: DoorEstate = {
  techniques: ['X1'],
  families: ['host'],
  cves: [{ cveId: 'c1', threat: 1, priced: true }],
  assets: [{ family: 0, openings: [{ cve: 0, technique: 0, opening: 1 }], target: false }],
  applicable: [Float64Array.from([1])],
  targetApplicable: [Float64Array.from([0])],
  phishing: null,
};

/** No flaw and no floor: no campaign gets in. */
const CLOSED_DOOR: DoorEstate = { ...OPEN_DOOR, cves: [], assets: [] };

const sniffingBlock = (efficacy: number): { control: AttackRunControl, efficacy: number } => ({
  control: { capabilityExternalId: 'NDR', preventTechniqueExternalIds: HARVEST, detectTechniqueExternalIds: [] },
  efficacy,
});

const law = (over: Partial<AttackRunLawInputs> = {}): AttackRunLawInputs => ({
  terminalTacticExternalId: HARVEST_STEP,
  terminalTechniqueExternalIds: HARVEST,
  actorClass: STATE_SPONSORED,
  repertoire: REPERTOIRE,
  groups: [DATA_HOLDERS, OTHERS],
  controls: [],
  constants: CONSTANTS,
  door: OPEN_DOOR,
  unknownExposureCountsAs: 'internal',
  unknownCriticalityCountsAs: 'low',
  ...over,
});

const evaluate = (inputs: AttackRunLawInputs, preventEfficacy = 0, decryptionArrivalYear?: number): AttackRunEvaluation => {
  const compiled = compileAttackRunLaw(inputs);
  return evaluateAttackRun(prepareWorld(compiled, {
    deployed: compiled.controls.map(() => true),
    preventEfficacy: compiled.controls.map(() => preventEfficacy),
    detectEfficacy: compiled.controls.map(() => 0),
    knockoutUniform: compiled.controls.map(() => compiled.obstacles.map(() => 1)),
    reactionTimeHours: { min: 8, likely: 8, max: 8 },
    cveUniform: new Float64Array(inputs.door.cves.length).fill(0),
    familyUniform: new Float64Array(inputs.door.families.length).fill(1),
    ...(decryptionArrivalYear === undefined ? {} : { decryptionArrivalYear }),
  }));
};

const impact = (evaluation: AttackRunEvaluation): number => evaluation.outcomes.impactDetected + evaluation.outcomes.impactUndetected;

describe('the harvest step', () => {
  it('follows the foothold directly, with no lateral movement to a crown jewel', () => {
    expect(buildObstacles(HARVEST_STEP).map((obstacle) => obstacle.key)).toEqual(['foothold', HARVEST_STEP]);
    expect(impact(evaluate(law()))).toBeGreaterThan(0);
  });

  it('plays the harvest techniques whatever their tactic, and nothing else', () => {
    const compiled = compileAttackRunLaw(law());
    const played = compiled.obstacles[1].techniques.map((index) => REPERTOIRE[index].externalId);
    expect(played).toEqual(['T1040', 'T1020']);
  });

  it('plays the harvest techniques at equal shares when the class documents none of them', () => {
    const unheld = REPERTOIRE.map((entry) => (HARVEST.includes(entry.externalId) ? { ...entry, prevalence: 0 } : entry));
    const compiled = compileAttackRunLaw(law({ repertoire: unheld }));
    expect(compiled.obstacles[1].techniques.map((index) => unheld[index].externalId)).toEqual(['T1040', 'T1020']);
    expect(compiled.obstacles[1].groups[0].choice).toEqual([0.5, 0.5]);
    expect(compiled.playedTechniques).toEqual([true, true, true, true]);
    expect(impact(evaluate(law({ repertoire: unheld })))).toBeGreaterThan(0);
  });

  it('records only the groups the scenario matches as its harvest targets', () => {
    const compiled = compileAttackRunLaw(law());
    expect(compiled.obstacles[1].groups.map((entry) => entry.groupIndex)).toEqual([0]);

    const withoutData = law({ groups: [OTHERS] });
    expect(impact(evaluate(withoutData))).toBe(0);
    expect(compileAttackRunLaw(withoutData).unplayableObstacleKeys).toEqual([HARVEST_STEP]);
  });

  it('is contested by a control blocking the harvest techniques', () => {
    const { control, efficacy } = sniffingBlock(0.9);
    expect(impact(evaluate(law({ controls: [control] }), efficacy))).toBeLessThan(impact(evaluate(law())));
  });

  it('reads a chosen initial access in place of the class own door techniques', () => {
    const chosen = REPERTOIRE.map((entry) => entry).concat(technique('X9', ['TA0001'], 0));
    const compiled = compileAttackRunLaw(law({ repertoire: chosen, doorTechniqueExternalIds: ['X9'] }));
    expect(compiled.obstacles[0].techniques.map((index) => chosen[index].externalId)).toEqual(['X9']);
    expect(compiled.playedTechniques[chosen.length - 1]).toBe(true);
  });
});

describe('the paths around the door', () => {
  it('records the traffic outside the perimeter whatever the estate controls, on an exposed data holder', () => {
    const outside = (groups: ReadonlyArray<AttackRunGroup>, controls: ReadonlyArray<AttackRunControl> = []) => law({
      door: CLOSED_DOOR,
      groups,
      controls,
      withoutInitialAccess: { key: 'outside_perimeter', share: 1, techniqueExternalIds: HARVEST, mode: 'uncontested' },
    });
    const exposed = group('exposed-holders', true, 'internet_facing');
    const { control, efficacy } = sniffingBlock(0.99);

    const captured = evaluate(outside([exposed, OTHERS], [control]), efficacy);
    expect(captured.outcomes).toEqual({ blocked: 0, evicted: 0, impactDetected: 0, impactUndetected: 1 });
    expect(captured.paths.withoutInitialAccess).toBe(1);

    const internalOnly = outside([DATA_HOLDERS, group('exposed-others', false, 'internet_facing')]);
    expect(impact(evaluate(internalOnly))).toBe(0);
    expect(compileAttackRunLaw(internalOnly).unplayableObstacleKeys).toEqual(['outside_perimeter']);
  });

  it('records the traffic to the endpoints outside the estate receiving the data, with no data holder exposed', () => {
    const toThirdParty = (endpointsOutsideEstate: number) => law({
      door: CLOSED_DOOR,
      withoutInitialAccess: { key: 'outside_perimeter', share: 1, techniqueExternalIds: HARVEST, mode: 'uncontested', endpointsOutsideEstate },
    });
    expect(evaluate(toThirdParty(1)).outcomes.impactUndetected).toBe(1);
    expect(compileAttackRunLaw(toThirdParty(1)).unplayableObstacleKeys).toEqual([]);
    expect(impact(evaluate(toThirdParty(0)))).toBe(0);
  });

  it('takes the capture as given with the access to the traffic assumed, whatever the estate holds', () => {
    const assumed = law({
      door: CLOSED_DOOR,
      groups: [OTHERS],
      withoutInitialAccess: { key: 'access_assumed', share: 1, techniqueExternalIds: HARVEST, mode: 'given' },
    });
    expect(evaluate(assumed).outcomes.impactUndetected).toBe(1);
    expect(compileAttackRunLaw(assumed).unplayableObstacleKeys).toEqual([]);
  });

  it('starts from a foothold already held, the door closed, and stays contested', () => {
    const inside = (controls: ReadonlyArray<AttackRunControl> = []) => law({
      door: CLOSED_DOOR,
      controls,
      withoutInitialAccess: { key: 'already_inside', share: 1, techniqueExternalIds: HARVEST, mode: 'held_foothold' },
    });
    const free = evaluate(inside());
    expect(evaluate(law({ door: CLOSED_DOOR })).outcomes.blocked).toBe(1);
    expect(impact(free)).toBeGreaterThan(0);
    const { control, efficacy } = sniffingBlock(0.9);
    expect(impact(evaluate(inside([control]), efficacy))).toBeLessThan(impact(free));
  });
});

describe('the loss of a decrypt-later outcome', () => {
  it('counts a world while the decryption arrives before the data stops being sensitive', () => {
    expect(decryptedWhileSensitive({ harvestYear: 2026, sensitivityLifetimeYears: 10 }, 2035.9)).toBe(true);
    expect(decryptedWhileSensitive({ harvestYear: 2026, sensitivityLifetimeYears: 10 }, 2036)).toBe(false);
    expect(decryptedWhileSensitive({ harvestYear: 2026, sensitivityLifetimeYears: null }, 2090)).toBe(true);
    expect(decryptedWhileSensitive({ harvestYear: 2026, sensitivityLifetimeYears: null }, Number.POSITIVE_INFINITY)).toBe(false);
  });

  const inputsOf = (over: Partial<EngineRunInputs> = {}): EngineRunInputs => ({
    terminalTacticExternalId: HARVEST_STEP,
    terminalTechniqueExternalIds: HARVEST,
    controls: [],
    actors: [{
      key: 'state',
      name: null,
      actorClass: 'state_sponsored',
      knobs: STATE_SPONSORED,
      share: 1,
      repertoire: REPERTOIRE,
      groups: [DATA_HOLDERS, OTHERS],
    }],
    tef: { min: 0.5, likely: 1, max: 3 },
    lossDrivers: [{ min: 100000, likely: 400000, max: 2000000 }],
    reactionTimeHours: { min: 0.5, likely: 8, max: 96 },
    constants: CONSTANTS,
    door: OPEN_DOOR,
    phishing: { declaredSusceptibility: null },
    unknownExposureCountsAs: 'internal',
    unknownCriticalityCountsAs: 'low',
    worlds: 200,
    seed: 'harvest',
    whatIfs: { techniques: false, cves: false, leverControlIds: new Set() },
    ...over,
  });

  const runAll = (inputs: EngineRunInputs): EngineRunResult => {
    const run = createEngineRun(inputs);
    while (!run.done()) {
      run.advance(8);
    }
    return run.result();
  };

  it('costs the full loss of the harvest year in every world whose arrival comes before the end of the lifetime', () => {
    const plain = runAll(inputsOf());
    const allArrivalsInTime = runAll(inputsOf({ decryptLater: { harvestYear: 2026, sensitivityLifetimeYears: 100 } }));
    const forever = runAll(inputsOf({ decryptLater: { harvestYear: 2026, sensitivityLifetimeYears: null } }));

    expect(allArrivalsInTime.ale).toEqual(forever.ale);
    expect(forever.ale.mean).toBeGreaterThan(0);
    expect(forever.ale.mean).toBeLessThan(plain.ale.mean);
    expect(forever.vulnerability).toEqual(plain.vulnerability);
  });

  it('costs nothing in a world whose arrival comes after the end of the lifetime', () => {
    const expired = runAll(inputsOf({ decryptLater: { harvestYear: 1900, sensitivityLifetimeYears: 1 } }));
    expect(expired.ale.mean).toBe(0);
    expect(expired.lef.mean).toBeGreaterThan(0);
  });

  it('dates the loss at the arrival year over the worlds that price it', () => {
    const forever = runAll(inputsOf({ decryptLater: { harvestYear: 2026, sensitivityLifetimeYears: null } }));
    const fiveYears = runAll(inputsOf({ decryptLater: { harvestYear: 2026, sensitivityLifetimeYears: 5 } }));

    const { p10, p50, p90 } = forever.lossYear!;
    expect([p10, p50, p90].every(Number.isInteger)).toBe(true);
    expect(p10).toBeLessThanOrEqual(p50);
    expect(p50).toBeLessThanOrEqual(p90);
    expect(p10).toBeGreaterThanOrEqual(2025);
    expect(p90).toBeLessThanOrEqual(2055);
    expect(fiveYears.lossYear!.p90).toBeLessThan(2031);
  });

  it('dates no loss where no world prices it, nor for an outcome read in no later year', () => {
    expect(runAll(inputsOf({ decryptLater: { harvestYear: 1900, sensitivityLifetimeYears: 1 } })).lossYear).toBeNull();
    expect(runAll(inputsOf()).lossYear).toBeNull();
  });
});

describe('the decrypt-later step', () => {
  const postQuantum: AttackRunControl = {
    capabilityExternalId: 'DIT-PQC',
    preventTechniqueExternalIds: [],
    detectTechniqueExternalIds: [],
    rendersUnusable: [{ techniqueExternalId: 'T1040', duration: 'beyond_quantum_horizon' }, { techniqueExternalId: 'T1020', duration: 'beyond_quantum_horizon' }],
  };
  const classical: AttackRunControl = {
    capabilityExternalId: 'DIT',
    preventTechniqueExternalIds: [],
    detectTechniqueExternalIds: [],
    rendersUnusable: [{ techniqueExternalId: 'T1040', duration: 'classical' }, { techniqueExternalId: 'T1020', duration: 'classical' }],
  };
  const tenYears = { harvestYear: 2026, sensitivityLifetimeYears: 10 };

  it('follows a successful capture, leaving readable what the links let through', () => {
    const captured = impact(evaluate(law()));
    const decrypted = evaluate(law({ controls: [postQuantum] }), 0.6);
    expect(impact(decrypted)).toBeCloseTo(captured * 0.4, 12);
    expect(decrypted.outcomes.blocked + decrypted.outcomes.evicted + impact(decrypted)).toBeCloseTo(1, 12);
  });

  it('is the only step played with the access to the traffic assumed', () => {
    const assumed = law({
      door: CLOSED_DOOR,
      groups: [OTHERS],
      controls: [postQuantum],
      withoutInitialAccess: { key: 'access_assumed', share: 1, techniqueExternalIds: HARVEST, mode: 'given' },
    });
    expect(evaluate(assumed, 0.6).outcomes).toEqual({ blocked: 0.6, evicted: 0, impactDetected: 0, impactUndetected: 1 - 0.6 });
  });

  it('reads a capture the links leave alone whole', () => {
    const elsewhere: AttackRunControl = { ...postQuantum, rendersUnusable: [{ techniqueExternalId: 'T1530', duration: 'beyond_quantum_horizon' }] };
    expect(evaluate(law({ controls: [elsewhere] }), 0.6).outcomes).toEqual(evaluate(law()).outcomes);
  });

  it('counts a classical link only in the worlds where the data stops being sensitive before the arrival', () => {
    const withClassical = law({ controls: [classical], decryptLater: tenYears });
    const captured = impact(evaluate(law({ decryptLater: tenYears })));
    expect(impact(evaluate(withClassical, 0.6, 2030))).toBe(captured);
    expect(impact(evaluate(withClassical, 0.6, Number.POSITIVE_INFINITY))).toBeCloseTo(captured * 0.4, 12);
    expect(impact(evaluate(withClassical, 0.6, 2036))).toBeCloseTo(captured * 0.4, 12);
    expect(impact(evaluate(law({ controls: [classical] }), 0.6, Number.POSITIVE_INFINITY))).toBe(captured);
  });

  it('counts a post-quantum link in every world', () => {
    const withPostQuantum = law({ controls: [postQuantum], decryptLater: tenYears });
    expect(impact(evaluate(withPostQuantum, 0.6, 2030))).toBe(impact(evaluate(withPostQuantum, 0.6, 2090)));
  });

  it('answers a what-if moving a control it alone reads as a whole evaluation does', () => {
    const compiled = compileAttackRunLaw(law({ controls: [postQuantum, classical], decryptLater: tenYears }));
    const draw = {
      deployed: [true, true],
      preventEfficacy: [0.3, 0.5],
      detectEfficacy: [0, 0],
      knockoutUniform: compiled.controls.map(() => compiled.obstacles.map(() => 1)),
      reactionTimeHours: { min: 8, likely: 8, max: 8 },
      cveUniform: new Float64Array(OPEN_DOOR.cves.length).fill(0),
      familyUniform: new Float64Array(OPEN_DOOR.families.length).fill(1),
      decryptionArrivalYear: 2040,
    };
    const world = prepareWorld(compiled, draw);
    const baseline = evaluateBaseline(world);
    refreshWorld(world, draw, { controlIndex: 0, state: { deployed: true, preventEfficacy: 0.8, detectEfficacy: 0 } });
    const resumed = evaluateWhatIf(world);
    expect(resumed.outcomes).toEqual(evaluateAttackRun(world).outcomes);
    expect(impact(resumed)).toBeLessThan(impact(baseline));
  });

  it('is read by no other outcome', () => {
    const exfiltration = law({ terminalTacticExternalId: 'TA0010', terminalTechniqueExternalIds: undefined });
    expect(compileAttackRunLaw({ ...exfiltration, controls: [postQuantum] }).decryptLater).toBeNull();
    expect(evaluate({ ...exfiltration, controls: [postQuantum] }, 0.6).outcomes).toEqual(evaluate(exfiltration).outcomes);
  });

  const runInputs = (controls: ReadonlyArray<EngineRunControl>, decryptLater: DecryptLaterLoss = tenYears): EngineRunInputs => ({
    terminalTacticExternalId: HARVEST_STEP,
    terminalTechniqueExternalIds: HARVEST,
    decryptLater,
    controls,
    actors: [{ key: 'state', name: null, actorClass: 'state_sponsored', knobs: STATE_SPONSORED, share: 1, repertoire: REPERTOIRE, groups: [DATA_HOLDERS, OTHERS] }],
    tef: { min: 0.5, likely: 1, max: 3 },
    lossDrivers: [{ min: 100000, likely: 400000, max: 2000000 }],
    reactionTimeHours: { min: 0.5, likely: 8, max: 96 },
    constants: CONSTANTS,
    door: OPEN_DOOR,
    phishing: { declaredSusceptibility: null },
    unknownExposureCountsAs: 'internal',
    unknownCriticalityCountsAs: 'low',
    worlds: 200,
    seed: 'decrypt-later',
  });
  const run = (controls: ReadonlyArray<EngineRunControl>, decryptLater: DecryptLaterLoss = tenYears): EngineRunResult => {
    const engine = createEngineRun(runInputs(controls, decryptLater));
    while (!engine.done()) {
      engine.advance(8);
    }
    return engine.result();
  };
  const declared = ({ parent: _parent, ...control }: AttackRunControl, strengthRung: EngineRunControl['strengthRung'], coverageBucket: EngineRunControl['coverageBucket']): EngineRunControl =>
    ({ ...control, controlId: control.capabilityExternalId, strengthRung, coverageBucket });
  const layerOf = (
    control: AttackRunControl,
    strengthRung: EngineRunControl['strengthRung'],
    coverageBucket: EngineRunControl['coverageBucket'],
    parent: Pick<NonNullable<EngineRunControl['parent']>, 'strengthRung' | 'coverageBucket'>,
  ): EngineRunControl => ({ ...declared(control, strengthRung, coverageBucket), parent: { controlId: 'DIT', capabilityExternalId: 'DIT', ...parent } });

  it('counts a layer declared wider than its control at its control\'s coverage, and nothing over an absent control', () => {
    const atControl = run([layerOf(postQuantum, 'L3', 'L1', { strengthRung: 'L2', coverageBucket: 'L1' })]);
    const wider = run([layerOf(postQuantum, 'L3', 'L3', { strengthRung: 'L2', coverageBucket: 'L1' })]);
    expect(wider.ale).toEqual(atControl.ale);
    expect(wider.vulnerability).toEqual(atControl.vulnerability);
    expect(wider.vulnerability.mean).toBeGreaterThan(run([declared(postQuantum, 'L3', 'L3')]).vulnerability.mean);

    const none = run([]);
    const overAbsent = run([layerOf(postQuantum, 'L3', 'L3', { strengthRung: 'L0', coverageBucket: 'L0' })]);
    expect(overAbsent.ale).toEqual(none.ale);
    expect(overAbsent.vulnerability).toEqual(none.vulnerability);
  });

  it('counts the measured passes of a layer whose control is declared absent, and only them', () => {
    const measured = { assets: 4, passed: 2, failed: 1, reach: 1 };
    const overAbsent = run([{ ...layerOf(postQuantum, 'L1', 'L3', { strengthRung: 'L0', coverageBucket: 'L0' }), measured }]);
    const passesOnly = run([{ ...declared(postQuantum, 'L1', 'L0'), measured }]);
    expect(overAbsent.vulnerability.mean).toBeLessThan(run([]).vulnerability.mean);
    expect(overAbsent.ale).toEqual(passesOnly.ale);
  });

  it('lifts a layer\'s cap in a plan moving its control, and only there', () => {
    const layer = layerOf(postQuantum, 'L3', 'L3', { strengthRung: 'L2', coverageBucket: 'L1' });
    const engine = (plans: EngineRunInputs['plans']) => {
      const created = createEngineRun({ ...runInputs([layer]), plans });
      while (!created.done()) {
        created.advance(8);
      }
      return created.result();
    };
    const result = engine([{ planId: 'deploy-tls', moves: [{ controlId: 'DIT', targetStrengthRung: null, targetCoverageBucket: 'L3' }] }]);
    const uncapped = run([layerOf(postQuantum, 'L3', 'L3', { strengthRung: 'L2', coverageBucket: 'L3' })]);
    expect(result.planValues[0].aleReduction.mean).toBeCloseTo(result.ale.mean - uncapped.ale.mean, 6);
    expect(result.planValues[0].aleReduction.mean).toBeGreaterThan(0);

    const atCap = run([layerOf(postQuantum, 'L3', 'L1', { strengthRung: 'L2', coverageBucket: 'L1' })]);
    expect(atCap.controlValues[0].levers.find((lever) => lever.dimension === 'coverage')?.zeroReason).toBe('already-maximal');
  });

  it('counts a control and its layer on one technique as one defense, at the better of the two', () => {
    const tls = 0.3;
    const layer = 0.5;
    const capturedShare = (controls: ReadonlyArray<AttackRunControl>): number => {
      const compiled = compileAttackRunLaw(law({ controls, decryptLater: tenYears }));
      return impact(evaluateAttackRun(prepareWorld(compiled, {
        deployed: [true, true],
        preventEfficacy: [tls, layer],
        detectEfficacy: [0, 0],
        knockoutUniform: compiled.controls.map(() => compiled.obstacles.map(() => 1)),
        reactionTimeHours: { min: 8, likely: 8, max: 8 },
        cveUniform: new Float64Array(OPEN_DOOR.cves.length).fill(0),
        familyUniform: new Float64Array(OPEN_DOOR.families.length).fill(1),
        decryptionArrivalYear: Number.POSITIVE_INFINITY,
      })));
    };
    const captured = impact(evaluate(law({ decryptLater: tenYears })));

    expect(capturedShare([classical, { ...postQuantum, parent: { capabilityExternalId: 'DIT' } }])).toBeCloseTo(captured * (1 - layer), 12);
    expect(capturedShare([classical, { ...postQuantum, parent: { capabilityExternalId: 'BKP' } }])).toBeCloseTo(captured * (1 - tls) * (1 - layer), 12);
    expect(capturedShare([classical, postQuantum])).toBe(capturedShare([classical, { ...postQuantum, parent: { capabilityExternalId: 'BKP' } }]));
  });

  it('takes a layer down with whatever takes its control down', () => {
    const impairing = technique('T1600', ['TA0112']);
    const compiled = compileAttackRunLaw(law({
      repertoire: [...REPERTOIRE, impairing],
      controls: [classical, { ...postQuantum, parent: { capabilityExternalId: 'DIT' } }, postQuantum],
    }));
    const [control, layer, alone] = compiled.controls;
    expect(control.impairedBy.length).toBeGreaterThan(0);
    expect(layer.impairedBy).toEqual(control.impairedBy);
    expect(alone.impairedBy).toEqual([]);
  });

  it('lowers the likelihood as the post-quantum control widens its coverage or enforces the exchange', () => {
    const none = run([]);
    const offeredPartly = run([declared(postQuantum, 'L1', 'L1')]);
    const offeredWidely = run([declared(postQuantum, 'L1', 'L3')]);
    const enforcedWidely = run([declared(postQuantum, 'L3', 'L3')]);

    expect(offeredPartly.vulnerability.mean).toBeLessThan(none.vulnerability.mean);
    expect(offeredWidely.vulnerability.mean).toBeLessThan(offeredPartly.vulnerability.mean);
    expect(enforcedWidely.vulnerability.mean).toBeLessThan(offeredWidely.vulnerability.mean);
    expect(enforcedWidely.ale.mean).toBeLessThan(none.ale.mean);
    const levers = offeredPartly.controlValues[0].levers;
    expect(levers.map((lever) => lever.dimension)).toEqual(['strength', 'coverage']);
    expect(levers.every((lever) => lever.aleReduction.mean > 0 && lever.zeroReason === null)).toBe(true);
  });

  it('prices fixing every failing asset of a measured control as a run with those assets passing', () => {
    const failing = run([{ ...declared(postQuantum, 'L1', 'L1'), measured: { assets: 4, passed: 1, failed: 2, reach: 1 } }]);
    const fixed = run([{ ...declared(postQuantum, 'L1', 'L1'), measured: { assets: 4, passed: 3, failed: 0, reach: 1 } }]);

    expect(failing.failingFixValues).toHaveLength(1);
    const [lever] = failing.failingFixValues;
    expect(lever.failingAssets).toBe(2);
    expect(lever.aleReduction.mean).toBeGreaterThan(0);
    expect(lever.aleReduction.mean).toBeCloseTo(failing.ale.mean - fixed.ale.mean, 6);
    expect(fixed.failingFixValues).toEqual([]);
  });

  it('lifts a control declared absent to its first rung when the fix gives it its first passing asset', () => {
    const failing = run([{ ...declared(postQuantum, 'L0', 'L0'), measured: { assets: 2, passed: 0, failed: 2, reach: 1 } }]);
    const fixed = run([{ ...declared(postQuantum, 'L1', 'L0'), measured: { assets: 2, passed: 2, failed: 0, reach: 1 } }]);

    expect(failing.failingFixValues[0].aleReduction.mean).toBeGreaterThan(0);
    expect(failing.failingFixValues[0].aleReduction.mean).toBeCloseTo(failing.ale.mean - fixed.ale.mean, 6);
  });

  it('prices a third party\'s failing endpoints in a lever of their own, out of the tenant\'s', () => {
    const measured = { assets: 5, passed: 1, failed: 3, reach: 1, failedEndpoints: 2, failedByThirdParty: [{ thirdPartyId: 'third-party-a', failed: 2 }] };
    const failing = run([{ ...declared(postQuantum, 'L1', 'L1'), measured }]);
    const ownFixed = run([{ ...declared(postQuantum, 'L1', 'L1'), measured: { assets: 5, passed: 2, failed: 2, reach: 1 } }]);
    const thirdPartyFixed = run([{ ...declared(postQuantum, 'L1', 'L1'), measured: { assets: 5, passed: 3, failed: 1, reach: 1 } }]);

    expect(failing.failingFixValues.map((value) => [value.thirdPartyId, value.failingAssets])).toEqual([[null, 1], ['third-party-a', 2]]);
    const [own, thirdParty] = failing.failingFixValues;
    expect(own.aleReduction.mean).toBeCloseTo(failing.ale.mean - ownFixed.ale.mean, 6);
    expect(thirdParty.aleReduction.mean).toBeCloseTo(failing.ale.mean - thirdPartyFixed.ale.mean, 6);
  });

  it('leaves the tenant no lever of its own when every failing asset is a third party\'s endpoint', () => {
    const measured = { assets: 2, passed: 0, failed: 1, reach: 1, failedEndpoints: 1, failedByThirdParty: [{ thirdPartyId: 'third-party-a', failed: 1 }] };
    expect(run([{ ...declared(postQuantum, 'L1', 'L1'), measured }]).failingFixValues.map((value) => value.thirdPartyId)).toEqual(['third-party-a']);
  });

  it('counts the worlds whose computer arrives while the data is sensitive, the only ones pricing a loss', () => {
    const tenYearsRun = run([]);
    const forever = run([], { harvestYear: tenYears.harvestYear, sensitivityLifetimeYears: null });
    const oneYear = run([], { harvestYear: tenYears.harvestYear, sensitivityLifetimeYears: 1 });

    expect(tenYearsRun.decryptedWhileSensitiveShare).toBeGreaterThan(0);
    expect(tenYearsRun.decryptedWhileSensitiveShare).toBeLessThan(1);
    expect(forever.decryptedWhileSensitiveShare!).toBeGreaterThanOrEqual(tenYearsRun.decryptedWhileSensitiveShare!);
    expect(oneYear.decryptedWhileSensitiveShare!).toBeLessThanOrEqual(tenYearsRun.decryptedWhileSensitiveShare!);
  });

  it('leaves a control with no measurement without the lever', () => {
    expect(run([declared(postQuantum, 'L1', 'L1')]).failingFixValues).toEqual([]);
  });

  it('prices enforcing the exchange of a measured control as a run at its top rung, the verdicts held', () => {
    const measured = { assets: 4, passed: 1, failed: 2, reach: 1 };
    const offered = run([{ ...declared(postQuantum, 'L1', 'L1'), measured }]);
    const enforced = run([{ ...declared(postQuantum, 'L3', 'L1'), measured }]);

    expect(offered.topRungValues).toHaveLength(1);
    const [lever] = offered.topRungValues;
    expect(lever).toMatchObject({ currentStrengthRung: 'L1', upgradedStrengthRung: 'L3' });
    expect(lever.aleReduction.mean).toBeGreaterThan(0);
    expect(lever.aleReduction.mean).toBeCloseTo(offered.ale.mean - enforced.ale.mean, 6);
    expect(enforced.topRungValues).toEqual([]);
  });

  it('offers the top rung neither to a control no check measures nor to one declared absent', () => {
    expect(run([declared(postQuantum, 'L1', 'L1')]).topRungValues).toEqual([]);
    expect(run([{ ...declared(postQuantum, 'L0', 'L1'), measured: { assets: 2, passed: 0, failed: 2, reach: 1 } }]).topRungValues).toEqual([]);
  });

  it('counts a pass at the reach of its test, so every asset passing still leaves a harvest a share', () => {
    const fullReach = run([{ ...declared(postQuantum, 'L3', 'L0'), measured: { assets: 4, passed: 4, failed: 0, reach: 1 } }]);
    const tlsReach = run([{ ...declared(postQuantum, 'L3', 'L0'), measured: { assets: 4, passed: 4, failed: 0, reach: 0.8 } }]);
    expect(tlsReach.vulnerability.mean).toBeGreaterThan(fullReach.vulnerability.mean);
  });

  it('returns the declared figures for a layer no test reached', () => {
    const untested = run([{ ...declared(postQuantum, 'L1', 'L2'), measured: { assets: 4, passed: 0, failed: 0, reach: 0.8 } }]);
    const declaredOnly = run([declared(postQuantum, 'L1', 'L2')]);
    expect(untested.ale).toEqual(declaredOnly.ale);
    expect(untested.vulnerability).toEqual(declaredOnly.vulnerability);
  });

  it('widens the likelihood\'s range as fewer of the carriers are tested', () => {
    const spread = ({ vulnerability }: EngineRunResult) => vulnerability.p95 - vulnerability.p5;
    const fewTested = run([{ ...declared(postQuantum, 'L3', 'L1'), measured: { assets: 10, passed: 2, failed: 0, reach: 0.8 } }]);
    const mostTested = run([{ ...declared(postQuantum, 'L3', 'L1'), measured: { assets: 10, passed: 8, failed: 0, reach: 0.8 } }]);
    expect(spread(fewTested)).toBeGreaterThan(spread(mostTested));
  });

  it('prices each shorter lifetime as a run with that lifetime, every control held', () => {
    const controls = [{ ...declared(postQuantum, 'L1', 'L1'), measured: { assets: 4, passed: 1, failed: 2, reach: 1 } }];
    const current = run(controls, tenYears);

    expect(current.retentionValues.map((value) => value.lifetimeYears)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const lifetimeYears of [3, 7]) {
      const shorter = run(controls, { ...tenYears, sensitivityLifetimeYears: lifetimeYears });
      const value = current.retentionValues.find((entry) => entry.lifetimeYears === lifetimeYears)!;
      expect(value.aleReduction.mean).toBeCloseTo(current.ale.mean - shorter.ale.mean, 6);
    }
    expect(current.retentionValues[0].aleReduction.mean).toBeGreaterThanOrEqual(current.retentionValues[8].aleReduction.mean);
  });

  it('prices no lifetime of data sensitive forever past the last arrival the worlds drew', () => {
    const forever = run([], { harvestYear: 2026, sensitivityLifetimeYears: null });
    const lifetimes = forever.retentionValues.map((value) => value.lifetimeYears);
    const longest = lifetimes[lifetimes.length - 1];

    expect(lifetimes[0]).toBe(1);
    expect(run([], { harvestYear: 2026, sensitivityLifetimeYears: longest + 1 }).ale.mean).toBeCloseTo(forever.ale.mean, 6);
  });

  it('lowers the likelihood by a classical link and never the loss, which those worlds no longer carry', () => {
    const none = run([], { harvestYear: 2026, sensitivityLifetimeYears: 5 });
    const encrypted = run([declared(classical, 'L3', 'L3')], { harvestYear: 2026, sensitivityLifetimeYears: 5 });
    const forever = run([declared(classical, 'L3', 'L3')], { harvestYear: 2026, sensitivityLifetimeYears: null });

    expect(encrypted.vulnerability.mean).toBeLessThan(none.vulnerability.mean);
    expect(encrypted.ale.mean).toBeCloseTo(none.ale.mean, 6);
    // Data sensitive forever outlasts classical encryption except where the arrival never comes.
    const foreverNone = run([], { harvestYear: 2026, sensitivityLifetimeYears: null });
    expect(forever.vulnerability.mean).toBeLessThan(foreverNone.vulnerability.mean);
    expect(forever.vulnerability.p50).toBe(foreverNone.vulnerability.p50);
    expect(forever.ale.mean).toBeCloseTo(foreverNone.ale.mean, 6);
  });
});
