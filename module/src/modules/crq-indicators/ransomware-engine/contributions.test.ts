import { describe, expect, it } from 'vitest';
import type { EntryLineId, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePoint } from './types';
import { ENTRY_EFFECT_KEYS, POC_CONFIG, REFERENCE_CONFIG } from './constants';
import { entryContributions } from './contributions';
import { REFERENCE_WIZARD_INPUTS, REFERENCE_WIZARD_POINT } from './reference-fixture';
import { runRansomwareEngine } from './run';
import { entryColumnKey } from './worlds';

const sourced: RansomwareEngineConfig = {
  ...REFERENCE_CONFIG,
  departures: { ...REFERENCE_CONFIG.departures, splitRemoteEntry: true, sourcedEntryStrength: true },
};
const targeted: RansomwareEngineConfig = { ...sourced, departures: { ...sourced.departures, entryTargets: true } };
const everyTarget: RansomwareEngineInputs = { ...REFERENCE_WIZARD_INPUTS, exposedTargets: ['remote-access', 'exposed-web-apps', 'exposed-servers'] };

const bare: RansomwarePoint = { ...REFERENCE_WIZARD_POINT, strength: {}, coverage: {} };

const withControl = (base: RansomwarePoint, id: string, strength: number, coverage: number): RansomwarePoint => {
  const entryStrength: Record<string, number> = { ...base.entryStrength };
  for (const key of ENTRY_EFFECT_KEYS) {
    entryStrength[entryColumnKey(id, key)] = strength;
  }
  return { ...base, strength: { ...base.strength, [id]: strength }, coverage: { ...base.coverage, [id]: coverage }, entryStrength };
};

const ofLine = (contributions: ReturnType<typeof entryContributions>, technique: EntryLineId) =>
  contributions.filter((entry) => entry.technique === technique);

describe('entryContributions', () => {
  it('gives the whole drop of a line to the only control acting on it', () => {
    const point = withControl(bare, 'IDP', 0.6, 1);
    const [entry, ...others] = ofLine(entryContributions(point, REFERENCE_WIZARD_INPUTS, sourced), 'T1199');
    expect(others).toEqual([]);
    expect(entry.controlId).toBe('IDP');
    expect(entry.before).toBeGreaterThan(entry.after);
    expect(entry.share / (entry.before - entry.after)).toBeCloseTo(1, 12);
  });

  it('gives two controls of equal effect on a multiplicative line equal shares', () => {
    const point = withControl(withControl(bare, 'IDP', 0.6, 1), 'PAM', 0.6, 1);
    const entries = ofLine(entryContributions(point, REFERENCE_WIZARD_INPUTS, sourced), 'T1199');
    expect(entries.map((entry) => entry.controlId).sort()).toEqual(['IDP', 'PAM']);
    expect(entries[0].share).toBeGreaterThan(0);
    expect(entries[0].share).toBeCloseTo(entries[1].share, 12);
  });

  it('sums the shares of a line with blended legs to what the controls take off it', () => {
    const point = withControl(withControl(bare, 'WAF', 0.7, 1), 'IPS', 0.5, 1);
    const entries = ofLine(entryContributions(point, everyTarget, targeted), 'T1190');
    expect(entries.map((entry) => entry.controlId).sort()).toEqual(['IPS', 'WAF']);
    const total = entries.reduce((sum, entry) => sum + entry.share, 0);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeCloseTo(entries[0].before - entries[0].after, 12);
  });

  it('gives a control with no strength no share', () => {
    const point = withControl(bare, 'IDP', 0, 1);
    expect(entryContributions(point, REFERENCE_WIZARD_INPUTS, sourced).filter((entry) => entry.controlId === 'IDP' && entry.share !== 0)).toEqual([]);
  });

  it('does not depend on the order of the controls', () => {
    const point = withControl(withControl(withControl(bare, 'IDP', 0.6, 1), 'PAM', 0.5, 0.8), 'SEG', 0.9, 1);
    const reversed: RansomwareEngineInputs = { ...REFERENCE_WIZARD_INPUTS, controls: [...REFERENCE_WIZARD_INPUTS.controls].reverse() };
    expect(entryContributions(point, reversed, sourced)).toEqual(entryContributions(point, REFERENCE_WIZARD_INPUTS, sourced));
  });
});

describe('a run under the proof of concept configuration', () => {
  const result = runRansomwareEngine(REFERENCE_WIZARD_INPUTS, POC_CONFIG, { worlds: 200, seed: 'contributions' });

  it('explains the entry at the mean point', () => {
    expect(result.entryContributions.length).toBeGreaterThan(0);
  });

  it('explains a lever by the grid cell of its upgraded rung', () => {
    const idp = result.levers.find((lever) => lever.controlExternalId === 'IDP' && lever.dimension === 'strength');
    expect(idp?.explanation?.sourceKey).toMatch(/^IDP\//);
    expect(['sourced', 'judgment']).toContain(idp?.explanation?.kind);
    expect(idp?.explanation?.rung).toBe(idp?.upgradedStrength);
  });

  it('leaves a control with no entry cell unexplained', () => {
    const edr = result.levers.find((lever) => lever.controlExternalId === 'EDR' && lever.dimension === 'strength');
    expect(edr).toBeDefined();
    expect(edr?.explanation).toBeNull();
  });
});
