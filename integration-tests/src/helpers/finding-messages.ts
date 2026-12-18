import type { CheckRef, EventOrigin, MisconfigurationKind, ObservationMessage, TlsPqcCheckKind } from '@app/module';
import { assetEvidenceSources, defenceFamilyControls, findingDefinitionIdentifier, fitDefenceFamily, isTlsPqcCheckKind, OBSERVATION_MESSAGE_VERSION, portMetadata, TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_KINDS, TLS_PQC_CHECK_NAMES, tlsPqcCheckDeclaration, UNRECOGNISED_LINE_KIND, UNRECOGNISED_LINE_NAME } from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { TestServices } from '../setup/test-context';
import { db } from '../setup/db';

interface DeclaredControl {
  id: string,
  measures?: { reach: number },
  techniques: Array<{ id: string, function: string }>,
}

/** Each control `effects` names, once, the cells of `degrades` read as the techniques under their control. */
export const declaredControls = (effects: NonNullable<ObservationMessage['effects']>): Array<DeclaredControl> => {
  const byId = new Map<string, DeclaredControl>();
  const held = (id: string): DeclaredControl => {
    const control = byId.get(id) ?? { id, techniques: [] };
    byId.set(id, control);
    return control;
  };
  for (const control of effects.controls ?? []) {
    const entry = held(control.id);
    entry.measures = control.measures ?? entry.measures;
    entry.techniques.push(...(control.techniques ?? []));
  }
  for (const cell of effects.degrades ?? []) {
    const entry = held(cell.control);
    if (cell.technique && cell.function) {
      entry.techniques.push({ id: cell.technique, function: cell.function });
    }
  }
  return [...byId.values()];
};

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
 * A defence tested on a technique within a campaign (`scenario` is its id), failed unless it passed,
 * on the cell of the first control its defence family stands for, or of `control`. Without either the
 * test names no control.
 */
export const techniqueMessage = (fixture: Observed & {
  technique: string,
  tested: 'detect' | 'prevent',
  family?: string,
  control?: string,
  scenario?: string,
  campaignName?: string,
  link?: string,
  passed?: boolean,
}): ObservationMessage => {
  const [familyControl = null] = fixture.family === undefined ? [] : defenceFamilyControls(fitDefenceFamily(fixture.family));
  return {
    ...observed({
      ...fixture,
      provenance: {
        ...fixture.provenance,
        ...(fixture.scenario === undefined ? {} : { campaign: { id: fixture.scenario, ...(fixture.campaignName === undefined ? {} : { name: fixture.campaignName }) } }),
        ...(fixture.link === undefined ? {} : { link: fixture.link }),
      },
    }),
    kind: 'attack_simulation',
    test: { control: fixture.control ?? familyControl, function: fixture.tested, technique: fixture.technique },
    result: fixture.passed ? 'pass' : 'fail',
    status: 'open',
  };
};

/**
 * What a `tls-pqc` check declares, in the shape of `effects` it replaces: the controls it checks as
 * measured controls, beside what its failure degrades. The rows an observation stores are the same.
 */
export const tlsPqcCheckEffects = (kind: TlsPqcCheckKind): NonNullable<ObservationMessage['effects']> => {
  const { compliance, effects } = tlsPqcCheckDeclaration(kind);
  return { ...effects, controls: (compliance.controls ?? []).map(({ control, reach }) => ({ id: control, measures: { reach: reach ?? 1 } })) };
};

/** The folded name that identifies a `tls-pqc` check. */
export const tlsPqcFoldedName = (kind: TlsPqcCheckKind): string => findingDefinitionIdentifier(null, TLS_PQC_CHECK_NAMES[kind])!;

/** A unique check of OpenAEV's `tls-pqc` test, by its name for a check, by its check and kind for a line no check names. */
export const tlsPqcCheckRef = (kind: MisconfigurationKind): CheckRef => (isTlsPqcCheckKind(kind)
  ? { checkName: tlsPqcFoldedName(kind) }
  : { check: 'tls-pqc', kind, detail: null });

/** The kind of the `tls-pqc` check a check name, folded or as displayed, identifies, or null when none does. */
export const tlsPqcKindOfCheckName = (checkName: string | null): TlsPqcCheckKind | null =>
  TLS_PQC_CHECK_KINDS.find((kind) => findingDefinitionIdentifier(null, TLS_PQC_CHECK_NAMES[kind]) === findingDefinitionIdentifier(null, checkName)) ?? null;

/**
 * A `tls-pqc` check on a port, failed or passed, with what OpenAEV declares it touches; the line the
 * reader does not recognise is a misconfiguration, open, touching nothing.
 */
export const tlsPqcMessage = (fixture: Observed & { kind: MisconfigurationKind, port: number | null, failed: boolean }): ObservationMessage => ({
  ...observed(fixture),
  subSource: 'tls-pqc',
  ...(fixture.port === null ? {} : { metadata: [portMetadata(fixture.port)] }),
  status: 'open',
  ...(isTlsPqcCheckKind(fixture.kind)
    ? { kind: 'compliance_check' as const, subject: { code: TLS_PQC_CHECK_CODES[fixture.kind], name: TLS_PQC_CHECK_NAMES[fixture.kind] }, result: fixture.failed ? 'fail' as const : 'pass' as const, ...tlsPqcCheckDeclaration(fixture.kind) }
    : { kind: 'misconfiguration' as const, subject: { code: fixture.kind, name: fixture.kind === UNRECOGNISED_LINE_KIND ? UNRECOGNISED_LINE_NAME : null } }),
});

/** A weakness a source names in its own words, open unless it says it is fixed. */
export const weaknessMessage = (fixture: Observed & { name: string, fixed?: boolean }): ObservationMessage => ({
  ...observed(fixture),
  kind: 'misconfiguration',
  subject: { name: fixture.name },
  status: fixture.fixed ? 'fixed' : 'open',
});

/** The tenant's OpenAEV connector, the one that reports technique tests, configured on first use. */
export const testingConnectorOf = async (services: TestServices, origin: EventOrigin): Promise<string> => {
  const settings = services.withOrigin(origin).integrationSettings;
  const held = await settings.getConnectorId('openaev');
  if (held) {
    return held;
  }
  const serviceAccountId = uuidv7();
  await services.withOrigin(origin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'OpenAEV bot' });
  await settings.configureIntegration('openaev', serviceAccountId);
  return (await settings.getConnectorId('openaev'))!;
};

/**
 * A technique test the testing connector reports on an asset (`techniqueMessage`), failed unless it
 * passed, filed through the service: returns the finding it is filed under.
 */
export const fileTechniqueTest = async (
  services: TestServices,
  origin: EventOrigin,
  fixture: Omit<Parameters<typeof techniqueMessage>[0], 'id' | 'observedAt'> & { id?: string, observedAt?: Date },
): Promise<string> => {
  const connectorId = await testingConnectorOf(services, origin);
  const message = techniqueMessage({ ...fixture, id: fixture.id ?? uuidv7(), observedAt: fixture.observedAt ?? new Date() });
  await fileObservations(services.withOrigin(origin), connectorId, [message]);
  const [observation] = await db.select({ findingId: assetEvidenceSources.assetEvidenceId }).from(assetEvidenceSources)
    .where(and(eq(assetEvidenceSources.connectorId, connectorId), eq(assetEvidenceSources.sourceFindingId, message.id)));
  return observation.findingId;
};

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
