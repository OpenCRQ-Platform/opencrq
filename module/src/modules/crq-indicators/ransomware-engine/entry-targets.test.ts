import { describe, expect, it } from 'vitest';
import type { EntryLineId, PointEvaluation, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePoint } from './types';
import { ENTRY_TARGETS, RANSOMWARE_CONTROL_IDS, REFERENCE_CONFIG } from './constants';
import { evaluateAtPoint } from './evaluate';
import { REFERENCE_WIZARD_INPUTS, REFERENCE_WIZARD_POINT } from './reference-fixture';
import { drawWorlds, entryColumnKey, targetColumnKey } from './worlds';

const targeted: RansomwareEngineConfig = {
  ...REFERENCE_CONFIG,
  departures: { ...REFERENCE_CONFIG.departures, splitRemoteEntry: true, sourcedEntryStrength: true, entryTargets: true },
};
const untargeted: RansomwareEngineConfig = { ...targeted, departures: { ...targeted.departures, entryTargets: false } };
const everyTarget: RansomwareEngineInputs = { ...REFERENCE_WIZARD_INPUTS, exposedTargets: ['remote-access', 'exposed-web-apps', 'exposed-servers'] };

const middleLine = (evaluation: PointEvaluation, technique: EntryLineId) =>
  evaluation.classes.find((entry) => entry.attackerClass === 'middle')?.lines.find((line) => line.technique === technique);
const enterOf = (point: RansomwarePoint, inputs: RansomwareEngineInputs, technique: EntryLineId, config = targeted): number =>
  middleLine(evaluateAtPoint(point, inputs, config), technique)?.enter ?? 0;

/** The reference point with a control set on its common and entry strengths, and covered as given, per target where named. */
const withControl = (
  base: RansomwarePoint,
  id: string,
  strength: number,
  coverage: number,
  byTarget: Partial<Record<string, number>> = {},
): RansomwarePoint => {
  const entryStrength: Record<string, number> = { ...base.entryStrength };
  for (const key of ['T1566-delivery', 'T1566-click', 'T1566-credential', 'T1078', 'T1133-credential', 'T1133-flaw', 'T1190', 'T1199', 'privileged-credential'] as const) {
    entryStrength[entryColumnKey(id, key)] = strength;
  }
  const targetCoverage: Record<string, number> = { ...base.targetCoverage };
  for (const [target, value] of Object.entries(byTarget)) {
    targetCoverage[`${id}:${target}`] = value ?? 0;
  }
  return {
    ...base,
    strength: { ...base.strength, [id]: strength },
    coverage: { ...base.coverage, [id]: coverage },
    entryStrength,
    targetCoverage,
  };
};

const bare: RansomwarePoint = { ...REFERENCE_WIZARD_POINT, strength: {}, coverage: {} };

describe('ENTRY_TARGETS', () => {
  it('names only controls the engine reads', () => {
    for (const { controls } of Object.values(ENTRY_TARGETS)) {
      for (const control of controls) {
        expect(RANSOMWARE_CONTROL_IDS).toContain(control);
      }
    }
  });
});

describe('entryTargets', () => {
  it('changes nothing, to the bit, when the departure is off', () => {
    const point = withControl(withControl(REFERENCE_WIZARD_POINT, 'WAF', 0.9, 1), 'IDP', 0.5, 1, { 'remote-access': 0 });
    expect(evaluateAtPoint(point, everyTarget, untargeted).ale).toBe(evaluateAtPoint({ ...point, targetCoverage: {} }, everyTarget, untargeted).ale);
  });

  it('lowers valid accounts and barely remote access when multi-factor covers the employees and not the remote access', () => {
    const covered = withControl(bare, 'IDP', 0.99, 1, { 'remote-access': 0 });
    expect(enterOf(covered, everyTarget, 'T1078')).toBeLessThan(enterOf(bare, everyTarget, 'T1078') * 0.05);
    expect(enterOf(covered, everyTarget, 'T1133')).toBe(enterOf(bare, everyTarget, 'T1133'));
  });

  it('counts one multi-factor on remote access when the identity platform and the access broker both hold one', () => {
    const idp = withControl(bare, 'IDP', 0.9, 1);
    const both = withControl(idp, 'ZTNA', 0.8, 1);
    const noFlaw: RansomwarePoint = { ...both, entryStrength: { ...both.entryStrength, [entryColumnKey('ZTNA', 'T1133-flaw')]: 0 } };
    expect(enterOf(noFlaw, everyTarget, 'T1133')).toBe(enterOf(idp, everyTarget, 'T1133'));
  });

  it('lets the web application firewall act only when a web application is exposed', () => {
    const servers: RansomwareEngineInputs = { ...REFERENCE_WIZARD_INPUTS, exposedTargets: ['exposed-servers', 'remote-access'] };
    const waf = withControl(bare, 'WAF', 0.7, 1);
    expect(enterOf(waf, servers, 'T1190')).toBe(enterOf(bare, servers, 'T1190'));
    expect(enterOf(waf, everyTarget, 'T1190')).toBeLessThan(enterOf(bare, everyTarget, 'T1190'));
  });

  it('lets intrusion prevention act on exposed servers and not on exposed web applications', () => {
    const web: RansomwareEngineInputs = { ...REFERENCE_WIZARD_INPUTS, exposedTargets: ['exposed-web-apps'] };
    const ips = withControl(bare, 'IPS', 0.7, 1);
    expect(enterOf(ips, web, 'T1190')).toBe(enterOf(bare, web, 'T1190'));
    expect(enterOf(ips, everyTarget, 'T1190')).toBeLessThan(enterOf(bare, everyTarget, 'T1190'));
  });

  it('no longer reads the firewall at initial access', () => {
    const ngfw = withControl(bare, 'NGFW', 0.9, 1);
    expect(enterOf(ngfw, everyTarget, 'T1190')).toBe(enterOf(bare, everyTarget, 'T1190'));
    expect(enterOf(ngfw, everyTarget, 'T1133')).toBe(enterOf(bare, everyTarget, 'T1133'));
  });

  it('enters no exposed service when only remote access is exposed, and no remote access when only a web application is', () => {
    expect(enterOf(bare, { ...REFERENCE_WIZARD_INPUTS, exposedTargets: ['remote-access'] }, 'T1190')).toBe(0);
    expect(enterOf(bare, { ...REFERENCE_WIZARD_INPUTS, exposedTargets: ['exposed-web-apps'] }, 'T1133')).toBe(0);
  });

  it('draws a coverage column for a target only where the control declares one', () => {
    const inputs: RansomwareEngineInputs = {
      ...everyTarget,
      controls: REFERENCE_WIZARD_INPUTS.controls.map((control) => (control.id === 'IDP' ? { ...control, targetCoverage: { 'remote-access': 'L0' } } : control)),
    };
    const worlds = drawWorlds(inputs, targeted, 50, 'targets');
    expect(Object.keys(worlds.targetCoverage)).toEqual([targetColumnKey('IDP', 'remote-access')]);
    expect(new Set(worlds.targetCoverage[targetColumnKey('IDP', 'remote-access')])).toEqual(new Set([0]));
    expect(Object.keys(drawWorlds(inputs, untargeted, 50, 'targets').targetCoverage)).toEqual([]);
  });
});
