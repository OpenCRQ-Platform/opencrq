import type { ExpectationType, TlsPqcCheckKind } from '../modules/supporting-assets/constants';
import type { FindingsSource } from '../modules/supporting-assets/findings-source';
import type { TestVerdict } from '../modules/supporting-assets/observation-wording';
import { openaevPlatformTypeControls } from '../modules/openaev-connector/platform-type-controls';
import { TESTED_MISCONFIGURATION_CHECK, TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_NAMES } from '../modules/supporting-assets/constants';
import { OBSERVATION_MESSAGE_VERSION } from '../modules/supporting-assets/observation-message';
import { portMetadata } from '../modules/supporting-assets/observation-metadata';
import { REPORTED_BY_DEFENDER, testVerdictWording } from '../modules/supporting-assets/observation-wording';
import { tlsPqcCheckDeclaration } from '../modules/supporting-assets/openaev-effects';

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
  evidence: REPORTED_BY_DEFENDER,
}));

const TESTED_FUNCTIONS: Readonly<Record<ExpectationType, 'prevent' | 'detect'>> = { prevention: 'prevent', detection: 'detect' };
const VERDICTS: Readonly<Record<ExpectationType, { failed: TestVerdict, passed: TestVerdict }>> = {
  prevention: { failed: 'Not prevented', passed: 'Prevented' },
  detection: { failed: 'Not detected', passed: 'Detected' },
};

/**
 * The defences the seeded OpenAEV tested on techniques, one message per verdict and control its
 * platform type stands for, keyed as its sync keys them.
 */
export const seededTechniqueTestMessages: FindingsSource<ReadonlyArray<{
  openaevAssetId: string,
  assetId: string,
  observedAt: Date,
  technique: { externalId: string, name: string },
  expectationType: ExpectationType,
  securityPlatformType: string,
  failed: boolean,
  scenario: { id: string, name: string },
}>> = (tests) => tests.flatMap((test) => {
  const verdict = VERDICTS[test.expectationType][test.failed ? 'failed' : 'passed'];
  const controls = openaevPlatformTypeControls(test.securityPlatformType);
  return (controls.length === 0 ? [null] : controls).map((control) => ({
    version: OBSERVATION_MESSAGE_VERSION,
    id: `${test.openaevAssetId}:${test.technique.externalId}:${test.expectationType}:${test.securityPlatformType}:${test.scenario.id}${control === null ? '' : `:${control}`}`,
    observedAt: test.observedAt,
    asset: { assetId: test.assetId },
    kind: 'attack_simulation' as const,
    test: { control, function: TESTED_FUNCTIONS[test.expectationType], technique: test.technique.externalId, procedure: null },
    result: test.failed ? 'fail' as const : 'pass' as const,
    status: 'open' as const,
    provenance: { campaign: { id: test.scenario.id, name: test.scenario.name } },
    evidence: testVerdictWording(verdict, test.securityPlatformType),
  }));
});

/** One run of the seeded OpenAEV `tls-pqc` test: each check of each port it tested, failed by the line of the defect it reported there. */
export const seededTlsPqcCheckMessages: FindingsSource<{
  run: { finishedAt: Date },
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
  evidence: check.line,
  ...tlsPqcCheckDeclaration(check.kind),
}));
