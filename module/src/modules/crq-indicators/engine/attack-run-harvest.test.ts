import { describe, expect, it } from 'vitest';
import type { AttackRunActorClass, AttackRunConstants, AttackRunControl, AttackRunGroup, AttackRunLawInputs, AttackRunTechnique } from './attack-run-law';
import type { DoorEstate } from './attack-run-door';
import type { AttackRunEvaluation } from './attack-run-evaluation';
import type { EngineRunInputs, EngineRunResult } from './engine-run';
import { compileAttackRunLaw } from './attack-run-law';
import { evaluateAttackRun, prepareWorld } from './attack-run-evaluation';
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

const evaluate = (inputs: AttackRunLawInputs, preventEfficacy = 0): AttackRunEvaluation => {
  const compiled = compileAttackRunLaw(inputs);
  return evaluateAttackRun(prepareWorld(compiled, {
    deployed: compiled.controls.map(() => true),
    preventEfficacy: compiled.controls.map(() => preventEfficacy),
    detectEfficacy: compiled.controls.map(() => 0),
    knockoutUniform: compiled.controls.map(() => compiled.obstacles.map(() => 1)),
    reactionTimeHours: { min: 8, likely: 8, max: 8 },
    cveUniform: new Float64Array(inputs.door.cves.length).fill(0),
    familyUniform: new Float64Array(inputs.door.families.length).fill(1),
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

  it('records only the assets that transmit or store the scenario data', () => {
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
    const toSupplier = (endpointsOutsideEstate: number) => law({
      door: CLOSED_DOOR,
      withoutInitialAccess: { key: 'outside_perimeter', share: 1, techniqueExternalIds: HARVEST, mode: 'uncontested', endpointsOutsideEstate },
    });
    expect(evaluate(toSupplier(1)).outcomes.impactUndetected).toBe(1);
    expect(compileAttackRunLaw(toSupplier(1)).unplayableObstacleKeys).toEqual([]);
    expect(impact(evaluate(toSupplier(0)))).toBe(0);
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
});
