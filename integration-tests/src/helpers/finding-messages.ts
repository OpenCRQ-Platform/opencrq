import type { MisconfigurationKind, ObservationMessage } from '@app/module';
import { defenceFamilyEffects, fitDefenceFamily, isTlsPqcCheckKind, OBSERVATION_MESSAGE_VERSION, TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_NAMES, tlsPqcCheckEffects, UNRECOGNISED_LINE_KIND, UNRECOGNISED_LINE_NAME } from '@app/module';
import type { TestServices } from '../setup/test-context';

/** What every fixture message names: its id at the source, the OpenCRQ asset it is on and when the source saw it. */
interface Observed {
  id: string,
  assetId: string,
  observedAt: Date,
  scope?: string,
  evidence?: string | null,
  provenance?: ObservationMessage['provenance'],
}

const observed = (fixture: Observed) => ({
  version: OBSERVATION_MESSAGE_VERSION,
  id: fixture.id,
  observedAt: fixture.observedAt,
  asset: { assetId: fixture.assetId },
  ...(fixture.scope === undefined ? {} : { scope: fixture.scope }),
  ...(fixture.evidence === undefined ? {} : { evidence: fixture.evidence }),
  ...(fixture.provenance === undefined ? {} : { provenance: fixture.provenance }),
});

/** A CVE a source reports on an asset, open unless it says it is fixed. */
export const cveMessage = (fixture: Observed & {
  cve: string,
  fixed?: boolean,
  cwe?: Array<string>,
  severity?: ObservationMessage['severity'],
  versions?: ObservationMessage['versions'],
  software?: ObservationMessage['software'],
}): ObservationMessage => ({
  ...observed(fixture),
  kind: 'vulnerability',
  subject: { code: fixture.cve, ...(fixture.cwe === undefined ? {} : { cwe: fixture.cwe }) },
  status: fixture.fixed ? 'fixed' : 'open',
  ...(fixture.severity === undefined ? {} : { severity: fixture.severity }),
  ...(fixture.versions === undefined ? {} : { versions: fixture.versions }),
  ...(fixture.software === undefined ? {} : { software: fixture.software }),
});

/**
 * A defence tested on a technique within a scenario, failed unless it passed, with the controls OpenAEV
 * declares for its family: the finding is keyed by all four and the defence family.
 */
export const techniqueMessage = (fixture: Observed & {
  technique: string,
  tested: 'detect' | 'prevent',
  family: string,
  scenario?: string,
  passed?: boolean,
  name?: string,
}): ObservationMessage => ({
  ...observed({ ...fixture, scope: fixture.scenario ?? fixture.scope }),
  kind: 'expectation',
  subject: { code: `${fixture.technique}:${fixture.tested === 'detect' ? 'detection' : 'prevention'}:${fitDefenceFamily(fixture.family)}`, name: fixture.name },
  tests: { techniques: [fixture.technique], function: fixture.tested, defenceFamily: fitDefenceFamily(fixture.family) },
  result: fixture.passed ? 'pass' : 'fail',
  status: 'open',
  effects: defenceFamilyEffects(fitDefenceFamily(fixture.family)),
});

/**
 * A `tls-pqc` check on a port, failed or passed, with what OpenAEV declares it touches; the line the
 * reader does not recognise is a misconfiguration, open, touching nothing.
 */
export const tlsPqcMessage = (fixture: Observed & { kind: MisconfigurationKind, port: number | null, failed: boolean }): ObservationMessage => ({
  ...observed(fixture),
  subSource: 'tls-pqc',
  ...(fixture.port === null ? {} : { location: { port: fixture.port } }),
  status: 'open',
  ...(isTlsPqcCheckKind(fixture.kind)
    ? { kind: 'expectation' as const, subject: { code: TLS_PQC_CHECK_CODES[fixture.kind], name: TLS_PQC_CHECK_NAMES[fixture.kind] }, result: fixture.failed ? 'fail' as const : 'pass' as const, effects: tlsPqcCheckEffects(fixture.kind) }
    : { kind: 'misconfiguration' as const, subject: { code: fixture.kind, name: fixture.kind === UNRECOGNISED_LINE_KIND ? UNRECOGNISED_LINE_NAME : null } }),
});

/** A weakness a source names in its own words, open unless it says it is fixed. */
export const weaknessMessage = (fixture: Observed & { name: string, fixed?: boolean }): ObservationMessage => ({
  ...observed(fixture),
  kind: 'misconfiguration',
  subject: { name: fixture.name },
  status: fixture.fixed ? 'fixed' : 'open',
});

/** Applies a connector's messages and fails unless every one of them was accepted, so a fixture never goes missing unnoticed. */
export const fileObservations = async (
  services: ReturnType<TestServices['withOrigin']>,
  connectorId: string,
  messages: ReadonlyArray<ObservationMessage>,
): Promise<void> => {
  const answers = await services.supportingAssets.applyObservations(connectorId, messages);
  const unaccepted = answers.filter(({ answer }) => answer.outcome !== 'accepted');
  if (unaccepted.length > 0) {
    throw new Error(`fixture observations not accepted: ${JSON.stringify(unaccepted)}`);
  }
};
