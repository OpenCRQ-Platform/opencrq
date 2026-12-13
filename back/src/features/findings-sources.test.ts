import { describe, expect, it } from 'vitest';
import type { ObservationMessage } from '@app/module';
import { parseObservationMessage } from '@app/module';
import { FINDINGS_SOURCES } from './findings-sources';

const ASSET_ID = '0193f2a0-0000-7000-8000-000000000001';
const assetIdMap = new Map([['oaev-asset-7', ASSET_ID]]);
const at = '2026-12-10T21:44:00.000Z';

const READS: { [Name in keyof typeof FINDINGS_SOURCES]: Parameters<(typeof FINDINGS_SOURCES)[Name]>[0] } = {
  'xtm-one-push': [
    { cveId: 'CVE-2024-38063', source: 'tenable', externalId: 'x-1', asset: { supportingAssetId: ASSET_ID }, status: 'open', observedAt: new Date(at), cwes: ['CWE-191'] },
    { weakness: 'codeql: js/sql-injection', source: 'github', externalId: 'x-2', asset: { sourceAssetId: 'xtm-asset-1' }, status: 'fixed', observedAt: new Date(at) },
  ],
  'xtm-one-withdrawal': {
    findings: [{ source: 'tenable', externalId: 'x-1' }],
    heldById: new Map([['xtm_one:tenable:x-1', { supportingAssetId: ASSET_ID, cveCode: 'CVE-2024-38063', misconfigurationDetail: null }]]),
  },
  'manual-entry': [
    { id: 'manual-1', observedAt: new Date(at), assetId: ASSET_ID, cveCode: 'CVE-2024-38063', mitreTechniqueId: null, expectationType: null },
    { id: 'manual-2', observedAt: new Date(at), assetId: ASSET_ID, cveCode: null, mitreTechniqueId: 'technique-row-1', expectationType: 'detection' },
  ],
  'microsoft-defender-vulnerabilities': {
    findings: [{ DeviceId: 'device-1', CveId: 'CVE-2024-38063', VulnerabilitySeverityLevel: 'High', software: [{ vendor: 'openssl', name: 'openssl', version: '3.0.7' }] }],
    devices: [{ DeviceId: 'device-1', LastSeen: at }],
    assetIdMap: new Map([['device-1', ASSET_ID]]),
    heldCves: new Set(['CVE-2024-38063']),
  },
  'openaev-vulnerabilities': {
    observations: [{
      id: 'v-1', updated_at: at, asset_id: 'oaev-asset-7', last_finding_id: 'finding-1', last_scenario_id: 'scenario-1', last_simulation_id: 'sim-1',
      last_simulation_name: 'Drill', finding_type: 'CVE', finding_value: 'CVE-2024-38063', last_verified_at: at,
    }],
    heldCves: new Set(['CVE-2024-38063']),
    assetIdMap,
  },
  'openaev-weaknesses': {
    observations: [{
      id: 'v-2', updated_at: at, asset_id: 'oaev-asset-7', last_finding_id: 'finding-2', last_scenario_id: null, last_simulation_id: null,
      last_simulation_name: null, finding_type: 'weakness', finding_value: 'SMB signing not required', last_verified_at: at, injector_type: 'openaev_nmap',
    }],
    assetIdMap,
  },
  'openaev-tls-pqc-checks': {
    run: {
      injectId: 'inject-1', simulationId: 'sim-1', finishedAt: new Date(at), failed: false, targetAssetIds: [], targetAssetGroupIds: [],
      findings: [{ finding_id: 'f-1', finding_type: 'vulnerability', finding_value: 'pay.example:8443: TLS 1.3 not supported', finding_assets: [{ asset_id: 'oaev-asset-7' }] }],
      endpoints: [{ openaevAssetId: 'oaev-asset-7', port: 8443, reachable: true, hybridKeyExchange: false, acceptedVersions: ['TLSv1.2'] }],
    },
    openaevAssetId: 'oaev-asset-7',
    supportingAssetId: ASSET_ID,
  },
  'openaev-techniques': {
    observations: [{
      id: 'obs-1', updated_at: at, asset_id: 'oaev-asset-7', scenario_id: 'scenario-1', scenario_name: 'Ransomware', last_simulation_id: 'sim-1',
      last_simulation_name: 'Drill', last_simulation_start_date: at, last_simulation_status: 'FINISHED', last_inject_id: 'inject-1',
      attack_pattern_external_id: 'T1059.001', expectation_type: 'PREVENTION', expectation_status: 'FAILED', platform_types_reporting: ['EDR'],
      platform_types_succeeded: [], last_verified_at: at,
    }],
    assetIdMap,
    techniqueNames: new Map([['T1059.001', 'PowerShell']]),
  },
  'openaev-legacy-techniques': {
    relevant: [{
      inject_expectation_id: 'exp-1', inject_expectation_type: 'DETECTION', inject_expectation_status: 'FAILED', inject_expectation_inject: 'inject-1',
      inject_expectation_asset: 'oaev-asset-7', inject_expectation_expected_score: 100, inject_expectation_results: [{ sourceId: 's', sourcePlatform: 'SIEM', score: 0 }],
    }],
    assetIdMap,
    exerciseInjectPatterns: new Map([['inject-1', ['T1059.001']]]),
    injectTitleMap: new Map([['inject-1', 'PowerShell download']]),
    injectorContractIdMap: new Map([['inject-1', 'contract-55']]),
    techniqueNames: new Map([['T1059.001', 'PowerShell']]),
    scenarioId: 'scenario-1',
    scenarioName: 'Ransomware',
    exerciseId: 'sim-1',
    exerciseUpdatedAt: at,
    exerciseName: 'Drill',
  },
  'openaev-legacy-vulnerabilities': {
    rawCveRows: [{ cveIdentifier: 'CVE-2024-38063', supportingAssetId: 'oaev-asset-7', findingId: 'finding-1', injectId: 'inject-1', simulationId: 'sim-1', simulationName: 'Drill', findingUpdatedAt: at }],
    heldCves: new Set(['CVE-2024-38063']),
    cveAssetIdMap: assetIdMap,
  },
  'platform-seed-defender-vulnerabilities': {
    observedAt: new Date(at),
    findings: [{ assetId: ASSET_ID, deviceId: 'device-1', cve: 'CVE-2024-38063' }],
  },
  'platform-seed-technique-tests': [{
    openaevAssetId: 'oaev-asset-7', assetId: ASSET_ID, observedAt: new Date(at), technique: { externalId: 'T1059.001', name: 'PowerShell' },
    expectationType: 'prevention', securityPlatformType: 'EDR', failed: true, scenario: { id: 'scenario-1', name: 'Ransomware' }, simulationId: 'sim-1', injectId: 'inject-1',
  }],
  'platform-seed-tls-pqc-checks': {
    run: { simulationId: 'sim-1', injectId: 'inject-1', finishedAt: new Date(at) },
    checks: [
      { openaevAssetId: 'oaev-asset-7', assetId: ASSET_ID, kind: 'no_hybrid_key_exchange', port: 8443, line: 'pay.example:8443: no hybrid key exchange' },
      { openaevAssetId: 'oaev-asset-7', assetId: ASSET_ID, kind: 'no_tls13', port: 8443, line: null },
    ],
  },
};

const sent = (name: keyof typeof FINDINGS_SOURCES): ReadonlyArray<ObservationMessage> => {
  const source: (read: never) => ReadonlyArray<ObservationMessage> = FINDINGS_SOURCES[name];
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- each read is typed against its own source in READS
  return source(READS[name] as never);
};

describe('the sources of findings', () => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the keys of the registry, which Object.keys types as strings
  it.each(Object.keys(FINDINGS_SOURCES) as Array<keyof typeof FINDINGS_SOURCES>)('%s sends observation messages the schema accepts', (name) => {
    const messages = sent(name);

    expect(messages.length).toBeGreaterThan(0);
    expect(messages.map((message) => parseObservationMessage(message))).toEqual(messages.map(() => ({ message: expect.anything() })));
  });
});
