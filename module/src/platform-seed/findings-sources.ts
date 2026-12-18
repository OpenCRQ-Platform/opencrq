import type { ExpectationType, TlsPqcCheckKind } from '../modules/supporting-assets/constants';
import type { FindingsSource } from '../modules/supporting-assets/findings-source';
import { TESTED_MISCONFIGURATION_CHECK, TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_NAMES } from '../modules/supporting-assets/constants';
import { fitDefenceFamily } from '../modules/supporting-assets/message-bounds';
import { OBSERVATION_MESSAGE_VERSION } from '../modules/supporting-assets/observation-message';
import { portMetadata } from '../modules/supporting-assets/observation-metadata';
import { defenceFamilyEffects, tlsPqcCheckEffects } from '../modules/supporting-assets/openaev-effects';

/** One walk of the seeded Microsoft Defender over its devices: every CVE still open on each, observed when the device was last seen. */
export const seededDefenderMessages: FindingsSource<{
  observedAt: Date,
  findings: ReadonlyArray<{ assetId: string, deviceId: string, cve: string }>,
}> = ({ observedAt, findings }) => findings.map((finding) => ({
  version: OBSERVATION_MESSAGE_VERSION,
  id: `${finding.deviceId}:${finding.cve}`,
  observedAt,
  asset: { assetId: finding.assetId },
  kind: 'vulnerability',
  subject: { code: finding.cve },
  status: 'open',
  provenance: { link: finding.deviceId },
  evidence: 'Reported by Microsoft Defender',
}));

const TESTED_FUNCTIONS: Readonly<Record<ExpectationType, 'prevent' | 'detect'>> = { prevention: 'prevent', detection: 'detect' };
const VERDICTS: Readonly<Record<ExpectationType, { failed: string, passed: string }>> = {
  prevention: { failed: 'Not prevented', passed: 'Prevented' },
  detection: { failed: 'Not detected', passed: 'Detected' },
};

/** The defences the seeded OpenAEV tested on techniques, one message per verdict, keyed as its sync keys them. */
export const seededTechniqueTestMessages: FindingsSource<ReadonlyArray<{
  openaevAssetId: string,
  assetId: string,
  observedAt: Date,
  technique: { externalId: string, name: string },
  expectationType: ExpectationType,
  securityPlatformType: string,
  failed: boolean,
  scenario: { id: string, name: string },
  simulation: { id: string, name: string },
  injectId: string,
}>> = (tests) => tests.map((test) => {
  const defenceFamily = fitDefenceFamily(test.securityPlatformType);
  const verdict = VERDICTS[test.expectationType][test.failed ? 'failed' : 'passed'];
  return {
    version: OBSERVATION_MESSAGE_VERSION,
    id: `${test.openaevAssetId}:${test.technique.externalId}:${test.expectationType}:${test.securityPlatformType}:${test.scenario.id}`,
    observedAt: test.observedAt,
    asset: { assetId: test.assetId },
    kind: 'attack_simulation',
    subject: { code: `${test.technique.externalId}:${test.expectationType}:${defenceFamily}`, name: test.technique.name },
    tests: { techniques: [test.technique.externalId], function: TESTED_FUNCTIONS[test.expectationType], defenceFamily },
    result: test.failed ? 'fail' : 'pass',
    status: 'open',
    scope: test.scenario.id,
    provenance: { scenario: test.scenario.name, run: test.simulation.id, runName: test.simulation.name, inject: test.injectId },
    evidence: `${verdict} by ${test.securityPlatformType}`,
    effects: defenceFamilyEffects(defenceFamily),
  };
});

/** One run of the seeded OpenAEV `tls-pqc` test: each check of each port it tested, failed by the line of the defect it reported there. */
export const seededTlsPqcCheckMessages: FindingsSource<{
  run: { simulationId: string, simulationName: string, injectId: string, finishedAt: Date },
  checks: ReadonlyArray<{ openaevAssetId: string, assetId: string, kind: TlsPqcCheckKind, port: number, line: string | null }>,
}> = ({ run, checks }) => checks.map((check) => ({
  version: OBSERVATION_MESSAGE_VERSION,
  id: `${check.openaevAssetId}:tls-pqc:${check.kind}:${check.port}`,
  observedAt: run.finishedAt,
  asset: { assetId: check.assetId },
  kind: 'compliance_check',
  subSource: TESTED_MISCONFIGURATION_CHECK,
  subject: { code: TLS_PQC_CHECK_CODES[check.kind], name: TLS_PQC_CHECK_NAMES[check.kind] },
  result: check.line === null ? 'pass' : 'fail',
  status: 'open',
  scope: `tls-pqc:${check.openaevAssetId}:${check.port}`,
  metadata: [portMetadata(check.port)],
  provenance: { run: run.simulationId, runName: run.simulationName, inject: run.injectId, link: check.line === null ? null : `${run.injectId}:${check.kind}:${check.port}` },
  evidence: check.line,
  effects: tlsPqcCheckEffects(check.kind),
}));
