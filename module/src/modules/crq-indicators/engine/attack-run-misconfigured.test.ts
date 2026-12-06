import { describe, expect, it } from 'vitest';
import type { AttackRunControl, AttackRunGroup, AttackRunTechnique, AttackRunTestedCell, CompiledAttackRunLaw } from './attack-run-law';
import type { AttackRunWorldDraw, PreparedWorld } from './attack-run-evaluation';
import type { DoorEstate } from './attack-run-door';
import type { TestedResult } from '../../controls/capability/tested-efficacy';
import { coverageCoefficient, STRENGTH_BY_RUNG } from '../../controls/capability/constants';
import { ATTACK_RUN_CONSTANTS } from './attack-run-constants';
import { compileAttackRunLaw } from './attack-run-law';
import { evaluateAttackRun, prepareWorld, setControlState } from './attack-run-evaluation';

/**
 * A control a misconfiguration counts against: 4 of the scope's 20 hosts carry one, read as 4 failed
 * tests, so a declaration of about 50 % reads 80 % of itself on every technique and function.
 */

const DECLARED = STRENGTH_BY_RUNG.L2 * coverageCoefficient('L2');
const HOST = 'host';

const REPERTOIRE: ReadonlyArray<AttackRunTechnique> = [
  { externalId: 'T1566', tacticExternalIds: ['TA0001'], families: [HOST] },
  { externalId: 'T1040', tacticExternalIds: ['TA0006', 'TA0007'], families: [HOST] },
  { externalId: 'T1557', tacticExternalIds: ['TA0006', 'TA0009'], families: [HOST] },
  { externalId: 'T1486', tacticExternalIds: ['TA0040'], families: [HOST] },
];

const GROUPS: ReadonlyArray<AttackRunGroup> = [
  { id: 'hosts', family: HOST, assets: 20, exposure: 'internal', criticality: 'medium', matchedByScenarioGroup: false },
];

const DOOR: DoorEstate = {
  techniques: ['T1566'],
  families: [HOST],
  cves: [],
  assets: [],
  applicable: [Float64Array.from([20])],
  targetApplicable: [new Float64Array(1)],
  phishing: null,
};

const MISCONFIGURED: TestedResult = { rate: 0, hostsTested: 4, scopeHosts: 20 };

const tls = (over: Partial<AttackRunControl> = {}): AttackRunControl => ({
  capabilityExternalId: 'TLS',
  preventTechniqueExternalIds: ['T1040', 'T1557'],
  detectTechniqueExternalIds: ['T1557'],
  ...over,
});

const lawOf = (controls: ReadonlyArray<AttackRunControl>): CompiledAttackRunLaw => compileAttackRunLaw({
  terminalTacticExternalId: 'TA0040',
  actorClass: { capability: 0.7, stealth: 0.4, patience: 0.2, attackRunDays: 5 },
  repertoire: REPERTOIRE,
  groups: GROUPS,
  controls,
  constants: ATTACK_RUN_CONSTANTS,
  door: DOOR,
  unknownExposureCountsAs: 'internal',
  unknownCriticalityCountsAs: 'low',
});

const worldOf = (law: CompiledAttackRunLaw, efficacy = DECLARED): PreparedWorld => prepareWorld(law, {
  deployed: law.controls.map(() => true),
  preventEfficacy: law.controls.map(() => efficacy),
  detectEfficacy: law.controls.map(() => efficacy),
  knockoutUniform: law.controls.map(() => law.obstacles.map(() => 1)),
  reactionTimeHours: { min: 8, likely: 8, max: 8 },
  cveUniform: new Float64Array(0),
  familyUniform: new Float64Array(DOOR.families.length),
} satisfies AttackRunWorldDraw);

const at = (world: PreparedWorld, externalId: string): number =>
  REPERTOIRE.findIndex((entry) => entry.externalId === externalId) * world.law.familyCount;

describe('a control a misconfiguration counts against', () => {
  const declared = worldOf(lawOf([tls()]));
  const misconfigured = worldOf(lawOf([tls({ misconfigured: MISCONFIGURED })]));

  it('reads the declaration less the misconfigured hosts\' share on every technique and function', () => {
    expect(1 - misconfigured.preventByFamily[at(misconfigured, 'T1040')]).toBeCloseTo(0.8 * DECLARED, 12);
    expect(1 - misconfigured.preventByFamily[at(misconfigured, 'T1557')]).toBeCloseTo(0.8 * DECLARED, 12);
    expect(1 - misconfigured.detectByFamily[at(misconfigured, 'T1557')]).toBeCloseTo(0.8 * DECLARED, 12);
  });

  it('reads the declaration to the bit with no misconfiguration', () => {
    expect(declared.preventByFamily[at(declared, 'T1040')]).toBe(1 - DECLARED);
  });

  it('reads the weaker of a technique\'s result and the misconfigurations where both speak', () => {
    const heldEverywhere: AttackRunTestedCell = { techniqueExternalId: 'T1040', function: 'prevent', rate: 1, hostsTested: 20, scopeHosts: 20 };
    const failedEverywhere: AttackRunTestedCell = { ...heldEverywhere, rate: 0 };
    const held = worldOf(lawOf([tls({ tested: [heldEverywhere], misconfigured: MISCONFIGURED })]));
    const failed = worldOf(lawOf([tls({ tested: [failedEverywhere], misconfigured: MISCONFIGURED })]));
    expect(1 - held.preventByFamily[at(held, 'T1040')]).toBeCloseTo(0.8 * DECLARED, 12);
    expect(1 - failed.preventByFamily[at(failed, 'T1040')]).toBeCloseTo(0, 12);
  });

  it('never reads above a lower declaration it then audits', () => {
    const law = lawOf([tls({ misconfigured: MISCONFIGURED })]);
    const world = worldOf(law, 0.2);
    expect(1 - world.preventByFamily[at(world, 'T1040')]).toBeCloseTo(0.16, 12);
  });

  it('returns every product to its bits when a lever moved the declaration and undid it', () => {
    const world = worldOf(lawOf([tls({ misconfigured: MISCONFIGURED })]));
    const prevent = Float64Array.from(world.preventByFamily);
    const state = world.controlStates[0];
    setControlState(world, 0, { deployed: true, preventEfficacy: 0.7, detectEfficacy: 0.7 });
    expect(1 - world.preventByFamily[at(world, 'T1040')]).toBeCloseTo(0.8 * 0.7, 12);
    setControlState(world, 0, state);
    for (let index = 0; index < prevent.length; index += 1) {
      expect(world.preventByFamily[index]).toBeCloseTo(prevent[index], 14);
    }
  });

  it('lets more of the attack through than the declaration alone', () => {
    expect(evaluateAttackRun(misconfigured).outcomes.blocked).toBeLessThanOrEqual(evaluateAttackRun(declared).outcomes.blocked);
  });
});
