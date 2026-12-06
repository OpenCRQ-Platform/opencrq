import { describe, expect, it } from 'vitest';
import type { ControlAsset, ControlAssetTest } from './control-assets';
import type { MisconfigurationRuleTarget } from '../control-points/misconfiguration-rules';
import { compareControlAssets, controlAssetToComplete, controlAssetVerdictOf, misconfigurationsCountedAgainst } from './control-assets';

const NOW = new Date('2026-12-06T12:00:00Z');
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * 86_400_000);

const test = (verdict: ControlAssetTest['verdict'], days: number, injectId = `inject-${verdict}-${days}`): ControlAssetTest => ({
  verdict,
  source: 'trace',
  checkedAt: daysAgo(days),
  injectId,
  simulationId: 'simulation',
  openaevScenarioId: 'scenario',
  openaevAssetId: 'openaev-asset',
  openaevTenantId: 'openaev-tenant',
  openaevAssetIsEndpoint: true,
  injectGone: false,
  controlPoint: { id: 'point', name: 'Weekly check' },
});

const NO_EXPIRY = { measuredValidityDays: null };
const THIRTY_DAYS = { measuredValidityDays: 30 };

describe('controlAssetVerdictOf', () => {
  it('fails an asset on a fresh failure of any reading, even beside a later pass', () => {
    const failure = test('failed', 5);
    expect(controlAssetVerdictOf([], [test('passed', 1), failure], NO_EXPIRY, NOW)).toEqual({ verdict: 'failed', test: failure });
  });

  it('passes an asset whose fresh verdicts all passed, on the latest of them', () => {
    const latest = test('passed', 1);
    expect(controlAssetVerdictOf([], [test('passed', 9), latest], NO_EXPIRY, NOW)).toEqual({ verdict: 'passed', test: latest });
  });

  it('expires a verdict older than the validity, a failure included', () => {
    const old = test('failed', 41);
    expect(controlAssetVerdictOf([old], [old], THIRTY_DAYS, NOW)).toEqual({ verdict: 'expired', test: old });
  });

  it('keeps a verdict of any age with no validity set', () => {
    expect(controlAssetVerdictOf([], [test('failed', 400)], NO_EXPIRY, NOW).verdict).toBe('failed');
  });

  it('reads an asset reached only by skipped runs as untested, with the latest of them', () => {
    const skip = test('skipped', 2);
    expect(controlAssetVerdictOf([skip], [], NO_EXPIRY, NOW)).toEqual({ verdict: 'untested', test: skip });
  });

  it('reads an asset no test reached as untested, with no test', () => {
    expect(controlAssetVerdictOf([], [], NO_EXPIRY, NOW)).toEqual({ verdict: 'untested', test: null });
  });
});

describe('misconfigurationsCountedAgainst', () => {
  const RULES: Array<MisconfigurationRuleTarget> = [
    { check: 'tls-pqc', kind: 'no_hybrid_key_exchange', capabilityId: 'layer', capabilityExternalId: 'DIT-PQC' },
    { check: 'tls-pqc', kind: 'legacy_protocol', capabilityId: 'dit', capabilityExternalId: 'DIT' },
    { check: 'tls-pqc', kind: 'ca_on_p256', capabilityId: 'pki', capabilityExternalId: 'PKI' },
  ];
  const FOUND = [
    { check: 'tls-pqc' as const, kind: 'no_hybrid_key_exchange' as const, port: 443 },
    { check: 'tls-pqc' as const, kind: 'legacy_protocol' as const, port: 443 },
    { check: 'tls-pqc' as const, kind: 'ca_on_p256' as const, port: null },
    { check: 'tls-pqc' as const, kind: 'no_tls13' as const, port: 443 },
  ];

  it('keeps the kinds a rule counts against the control or its layers, with the one each counts against', () => {
    expect(misconfigurationsCountedAgainst(FOUND, 'web_application', RULES, ['DIT', 'DIT-PQC'])).toEqual([
      { check: 'tls-pqc', kind: 'no_hybrid_key_exchange', port: 443, capabilityExternalId: 'DIT-PQC' },
      { check: 'tls-pqc', kind: 'legacy_protocol', port: 443, capabilityExternalId: 'DIT' },
    ]);
  });

  it('counts none on an asset of a family the control does not protect', () => {
    expect(misconfigurationsCountedAgainst(FOUND, 'identity', RULES, ['DIT', 'DIT-PQC'])).toEqual([]);
  });
});

describe('compareControlAssets', () => {
  const asset = (supportingAssetId: string, verdict: ControlAsset['verdict'], name: string | null): ControlAsset => ({
    supportingAssetId,
    name,
    derivedName: null,
    verdict,
    test: null,
    misconfigurations: [],
    scenarios: [],
    openaevEndpoint: null,
    toComplete: null,
  });

  it('lists the failing assets first, then the expired, untested and passing ones, each by name', () => {
    const sorted = [asset('1', 'passed', 'a'), asset('2', 'untested', 'b'), asset('3', 'failed', 'z'), asset('4', 'failed', 'c'), asset('5', 'expired', 'd')]
      .sort(compareControlAssets);
    expect(sorted.map((row) => row.supportingAssetId)).toEqual(['4', '3', '5', '2', '1']);
  });
});

describe('controlAssetToComplete', () => {
  const LINK = { id: 'link', primaryAssetName: 'Customer records' };
  const nothingMissing = { tested: true, internetFacing: true, linkedToData: true, unqualifiedLinks: [], exposureToSet: false };

  it('links a tested internet-facing asset linked to no data', () => {
    expect(controlAssetToComplete({ ...nothingMissing, linkedToData: false })).toEqual({ action: 'link' });
  });

  it('proposes no link for an untested or not internet-facing asset linked to no data', () => {
    expect(controlAssetToComplete({ ...nothingMissing, linkedToData: false, tested: false })).toBeNull();
    expect(controlAssetToComplete({ ...nothingMissing, linkedToData: false, internetFacing: false })).toBeNull();
  });

  it('chooses the role of a link with none before setting the exposure', () => {
    expect(controlAssetToComplete({ ...nothingMissing, unqualifiedLinks: [LINK], exposureToSet: true })).toEqual({ action: 'role', links: [LINK] });
  });

  it('sets the exposure of a carrier whose exposure is to set', () => {
    expect(controlAssetToComplete({ ...nothingMissing, exposureToSet: true })).toEqual({ action: 'exposure' });
  });

  it('leaves an asset that misses nothing', () => {
    expect(controlAssetToComplete(nothingMissing)).toBeNull();
  });
});
