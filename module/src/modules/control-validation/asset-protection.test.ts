import { describe, expect, it } from 'vitest';
import type { EffectiveEdge } from '../controls/capability/effective-coverage';
import type { AssetCheckResult, AssetProtectionInput, FleetFolds, FleetTally } from './asset-protection';
import type { ValidationEvidenceRow } from './engine';
import { deriveAssetProtection } from './asset-protection';

const ASSET = 'asset-1';
const CAP_IDP = 'capability-idp';
const CAP_PAM = 'capability-pam';
const T1110 = 'technique-t1110';
const T1110_001 = 'technique-t1110-001';
const ISPM_PREVENTION = 'definition-ispm-prevention';
const ISPM_DETECTION = 'definition-ispm-detection';
const XDR_PREVENTION = 'definition-xdr-prevention';
const EDR_PREVENTION = 'definition-edr-prevention';

const NOW = new Date('2026-09-30T12:00:00Z');
const CONTEXT = { policy: { measuredValidityDays: null }, now: NOW };

const edge = (capabilityId: string, techniqueId: string, state: EffectiveEdge['state'] = 'recommended'): EffectiveEdge => ({
  capabilityId,
  techniqueId,
  function: 'prevent',
  source: 'catalogue',
  state,
});

const row = (overrides: Partial<ValidationEvidenceRow & { evidenceId: string }>): ValidationEvidenceRow & { evidenceId: string } => ({
  evidenceId: 'evidence-1',
  definitionId: ISPM_PREVENTION,
  supportingAssetId: ASSET,
  mitreTechniqueId: T1110,
  parentTechniqueId: null,
  expectationType: 'prevention',
  securityPlatformType: 'ISPM',
  sourceScenarioId: 'scenario-1',
  evaluatedAt: new Date('2026-09-28T12:00:00Z'),
  runVerdict: 'dismissed',
  runAt: new Date('2026-09-28T12:00:00Z'),
  onHost: false,
  ...overrides,
});

const input = (overrides: Partial<AssetProtectionInput>): AssetProtectionInput => ({
  categoryId: 'web_application',
  assetTechniqueIds: [T1110, T1110_001],
  techniques: new Map([
    [T1110, { id: T1110, externalId: 'T1110', name: 'Brute Force', parentTechniqueId: null }],
    [T1110_001, { id: T1110_001, externalId: 'T1110.001', name: 'Password Guessing', parentTechniqueId: T1110 }],
  ]),
  edges: [edge(CAP_IDP, T1110), edge(CAP_PAM, T1110)],
  protectedFamilies: [{ capabilityId: CAP_IDP, categoryId: 'web_application' }, { capabilityId: CAP_PAM, categoryId: 'identity' }],
  definitionControls: [{ definitionId: ISPM_PREVENTION, capabilityId: CAP_IDP }, { definitionId: ISPM_DETECTION, capabilityId: CAP_IDP }],
  votableIds: new Set([CAP_IDP]),
  postures: [],
  capabilities: [{ id: CAP_IDP, externalId: 'IDP', name: 'Identity Platform' }, { id: CAP_PAM, externalId: 'PAM', name: 'Privileged Access Management' }],
  rows: [],
  fleet: { tallies: [], coverage: [] },
  checks: [],
  defects: [],
  evidenceSources: new Map(),
  ...overrides,
});

const tally = (overrides: Partial<FleetTally>): FleetTally => ({
  techniqueId: T1110,
  definitionId: ISPM_PREVENTION,
  platformTypeKey: 'ISPM',
  expectationType: 'prevention',
  held: 1,
  total: 1,
  lastRunAt: new Date('2026-09-27T12:00:00Z'),
  ...overrides,
});

const fleetOf = (folds: Partial<FleetFolds>, techniqueId: string = T1110, overrides: Partial<AssetProtectionInput> = {}) => {
  const [iam] = deriveAssetProtection(input({ fleet: { tallies: [], coverage: [], ...folds }, ...overrides }), CONTEXT);
  return iam.standsOn.find((technique) => technique.mitreTechniqueId === techniqueId)?.fleet;
};

describe('deriveAssetProtection', () => {
  it('lets an edge on the parent carry the control onto the sub-technique', () => {
    const [iam] = deriveAssetProtection(input({}), CONTEXT);

    expect(iam.assetTechniqueCount).toBe(2);
  });

  it('keeps a sub-technique result under the sub-technique, never under its parent too', () => {
    const [iam] = deriveAssetProtection(input({
      rows: [row({ mitreTechniqueId: T1110_001, parentTechniqueId: T1110 })],
    }), CONTEXT);

    expect(iam.standsOn.map((technique) => [technique.externalId, technique.here.prevention])).toEqual([
      ['T1110.001', { held: 1, total: 1 }],
      ['T1110', null],
    ]);
    expect(iam.testedHere?.prevention).toEqual({ held: 1, total: 1 });
  });

  describe('fleet', () => {
    it('sums the tallies of the definitions voting for the control, dated by the latest', () => {
      const latest = new Date('2026-09-29T12:00:00Z');
      const fleet = fleetOf({
        tallies: [tally({ held: 3, total: 4 }), tally({ definitionId: XDR_PREVENTION, platformTypeKey: 'XDR', held: 0, total: 2, lastRunAt: latest })],
        coverage: [{ techniqueId: T1110, pairs: [{ definitionId: ISPM_PREVENTION, platformTypeKey: 'ISPM', expectationType: 'prevention' }], assetCount: 5 }],
      }, T1110, { definitionControls: [{ definitionId: ISPM_PREVENTION, capabilityId: CAP_IDP }, { definitionId: XDR_PREVENTION, capabilityId: CAP_IDP }] });

      expect(fleet).toEqual({ prevention: { held: 3, total: 6 }, detection: null, lastRunAt: latest, assetCount: 5 });
    });

    it('ignores a definition that does not vote for the control, and a function its edge does not cover', () => {
      const fleet = fleetOf({
        tallies: [tally({ definitionId: EDR_PREVENTION, platformTypeKey: 'EDR' }), tally({ definitionId: ISPM_DETECTION, expectationType: 'detection' })],
        coverage: [
          { techniqueId: T1110, pairs: [{ definitionId: EDR_PREVENTION, platformTypeKey: 'EDR', expectationType: 'prevention' }], assetCount: 3 },
          { techniqueId: T1110, pairs: [{ definitionId: ISPM_DETECTION, platformTypeKey: 'ISPM', expectationType: 'detection' }], assetCount: 4 },
        ],
      });

      expect(fleet).toEqual({ prevention: null, detection: null, lastRunAt: null, assetCount: 0 });
    });

    it('counts an asset once whichever of its pairs the control counts', () => {
      const fleet = fleetOf({
        tallies: [tally({ total: 2 }), tally({ definitionId: XDR_PREVENTION, platformTypeKey: 'XDR', total: 2 })],
        coverage: [{
          techniqueId: T1110,
          pairs: [{ definitionId: ISPM_PREVENTION, platformTypeKey: 'ISPM', expectationType: 'prevention' }, { definitionId: XDR_PREVENTION, platformTypeKey: 'XDR', expectationType: 'prevention' }],
          assetCount: 2,
        }],
      }, T1110, { definitionControls: [{ definitionId: ISPM_PREVENTION, capabilityId: CAP_IDP }, { definitionId: XDR_PREVENTION, capabilityId: CAP_IDP }] });

      expect(fleet?.assetCount).toBe(2);
    });

    it('counts the assets of the definition that votes, beside another of the same family and expectation type that does not', () => {
      const voting = { definitionId: ISPM_PREVENTION, platformTypeKey: 'ISPM', expectationType: 'prevention' } as const;
      const silent = { definitionId: XDR_PREVENTION, platformTypeKey: 'ISPM', expectationType: 'prevention' } as const;
      const fleet = fleetOf({
        tallies: [tally({ total: 3 }), tally({ definitionId: XDR_PREVENTION, total: 4 })],
        coverage: [
          { techniqueId: T1110, pairs: [voting], assetCount: 2 },
          { techniqueId: T1110, pairs: [silent], assetCount: 3 },
          { techniqueId: T1110, pairs: [voting, silent], assetCount: 1 },
        ],
      });

      expect(fleet).toEqual({ prevention: { held: 1, total: 3 }, detection: null, lastRunAt: new Date('2026-09-27T12:00:00Z'), assetCount: 3 });
    });

    it('lets the edge on the parent count the sub-technique results, kept under the sub-technique', () => {
      const fleet = fleetOf({ tallies: [tally({ techniqueId: T1110_001 })] }, T1110_001);

      expect(fleet?.prevention).toEqual({ held: 1, total: 1 });
      expect(fleetOf({ tallies: [tally({ techniqueId: T1110_001 })] })?.prevention).toBeNull();
    });
  });

  it('stops counting a technique the tenant removed from the control', () => {
    expect(deriveAssetProtection(input({ edges: [edge(CAP_IDP, T1110, 'removed')] }), CONTEXT)).toEqual([]);
  });

  it('keeps a required control nothing lists, standing on nothing and untested', () => {
    const [iam] = deriveAssetProtection(input({ edges: [edge(CAP_IDP, T1110, 'removed')], requiredIds: new Set([CAP_IDP]) }), CONTEXT);

    expect(iam).toEqual(expect.objectContaining({ externalId: 'IDP', standsOn: [], testedHere: null, result: 'untested', findingIds: [] }));
  });

  it('skips the category gate on an unclassified asset', () => {
    const listed = deriveAssetProtection(input({ categoryId: 'generic_asset' }), CONTEXT);

    expect(listed.map((control) => [control.externalId, control.protectsAssetCategory])).toEqual([['IDP', true], ['PAM', true]]);
  });

  it('reads a control nobody declared as not assessed, on the undeclared default', () => {
    const [iam] = deriveAssetProtection(input({}), CONTEXT);

    expect(iam).toMatchObject({ assessed: false, strengthRung: 'L0', coverageBucket: 'L0' });
  });

  describe('results on the asset', () => {
    const CAP_DIT = 'capability-dit';
    const RAN_AT = new Date('2026-09-29T12:00:00Z');
    const check = (overrides: Partial<AssetCheckResult>): AssetCheckResult => ({
      capabilityId: CAP_DIT,
      evidenceId: 'check-1',
      name: 'Legacy protocols refused',
      isExposed: false,
      observedAt: RAN_AT,
      ...overrides,
    });
    const dit = { id: CAP_DIT, externalId: 'DIT', name: 'Data in Transit Encryption' };

    it('lists a control only its checks speak for, passed while every check passed', () => {
      const listed = deriveAssetProtection(input({
        capabilities: [...input({}).capabilities, dit],
        checks: [check({}), check({ evidenceId: 'check-2', name: 'TLS 1.3 supported' })],
        evidenceSources: new Map([['check-1', ['openaev']], ['check-2', ['openaev']]]),
      }), CONTEXT).find((control) => control.externalId === 'DIT');

      expect(listed).toMatchObject({
        result: 'passed',
        compliance: { held: 2, total: 2 },
        defectCount: 0,
        lastResultAt: RAN_AT,
        sources: ['openaev'],
        findingIds: ['check-1', 'check-2'],
      });
      expect(listed?.results.map((line) => [line.checkName, line.failing, line.passed])).toEqual([
        ['Legacy protocols refused', 0, 1],
        ['TLS 1.3 supported', 0, 1],
      ]);
    });

    it('fails a control on one failed port of a check, its ports folded in one line', () => {
      const [line] = deriveAssetProtection(input({
        capabilities: [dit],
        edges: [],
        checks: [check({}), check({ evidenceId: 'check-2', isExposed: true })],
      }), CONTEXT).flatMap((control) => control.results);

      expect(line).toMatchObject({ type: 'check', failing: 1, passed: 1 });
    });

    it('fails a control on a defect, which no run reports passed', () => {
      const [control] = deriveAssetProtection(input({
        capabilities: [dit],
        edges: [],
        defects: [{ capabilityId: CAP_DIT, evidenceId: 'defect-1', kind: 'handshake_failed', changedAt: RAN_AT }],
      }), CONTEXT);

      expect(control).toMatchObject({ result: 'failed', defectCount: 1, compliance: null });
      expect(control.results).toEqual([{
        type: 'defect', misconfigurationKind: 'handshake_failed', checkName: null, failing: 1, passed: null, lastResultAt: RAN_AT, sources: [],
      }]);
    });

    it('fails a control on an attack let through, and reads untested with no result', () => {
      const [tested, untested] = deriveAssetProtection(input({
        categoryId: 'generic_asset',
        rows: [row({}), row({ evidenceId: 'evidence-2', runVerdict: 'applicable' })],
        evidenceSources: new Map([['evidence-1', ['openaev']]]),
      }), CONTEXT);

      expect(tested).toMatchObject({ externalId: 'IDP', result: 'failed', sources: ['openaev'], findingIds: ['evidence-1', 'evidence-2'] });
      expect(tested.results).toEqual([{
        type: 'simulated-attacks', misconfigurationKind: null, checkName: null, failing: 1, passed: 1, lastResultAt: new Date('2026-09-28T12:00:00Z'), sources: ['openaev'],
      }]);
      expect(untested).toMatchObject({ externalId: 'PAM', result: 'untested', lastResultAt: null, sources: [], findingIds: [] });
    });
  });
});
