import type { ExpectationType, MisconfigurationCheck, MisconfigurationKind } from './constants';
import type { ObservationLocation, ObservationMessage } from './observation-message';
import type { ReportedSoftware } from './types';
import { isTlsPqcCheckKind, MISCONFIGURATION_DETAIL_MAX_LENGTH, REPORTED_CWE_IDS_MAX, TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_NAMES, UNRECOGNISED_LINE_KIND } from './constants';
import {
  OBSERVATION_CWE_ID,
  OBSERVATION_MESSAGE_VERSION,
  OBSERVATION_SHORT_TEXT_MAX_LENGTH,
  OBSERVATION_SOFTWARE_MAX,
  OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH,
  OBSERVATION_TECHNIQUE_ID,
  OBSERVATION_TEXT_MAX_LENGTH,
  OBSERVATION_VERSION_MAX_LENGTH,
} from './observation-message';
import { findingIsExpectation, observationResult } from './observation-status';

export interface ConnectorRow {
  supportingAssetId: string,
  sourceFindingId: string,
  evaluatedAt: Date,
  isExposed: boolean,
  scope?: string,
  cveId: string | null,
  mitreTechniqueId: string | null,
  expectationType: ExpectationType | null,
  securityPlatformType?: string | null,
  misconfigurationCheck?: MisconfigurationCheck | null,
  misconfigurationKind?: MisconfigurationKind | null,
  misconfigurationDetail?: string | null,
  sourceScenarioName?: string | null,
  sourceSimulationId?: string | null,
  sourceInjectId?: string | null,
  sourceInjectorContractId?: string | null,
  externalReference?: string | null,
  reportedSeverity?: string | null,
  reportedCweIds?: ReadonlyArray<string> | null,
  installedVersion?: string | null,
  fixedVersion?: string | null,
  fixAvailable?: boolean | null,
  readsVersion?: boolean,
  software?: ReadonlyArray<ReportedSoftware>,
  location?: ObservationLocation,
}

/** What the row names by OpenCRQ's ids, read for the message: the CVE's published id, the technique's ATT&CK id and name. */
export interface ConnectorRowReferences {
  cveCode: string | null,
  technique?: { externalId: string, name: string } | null,
}

const TLS_PQC_SUB_SOURCE = 'tls-pqc';

const TESTED_FUNCTION: Readonly<Record<ExpectationType, 'prevent' | 'detect'>> = { prevention: 'prevent', detection: 'detect' };

const tlsPqcSubject = (kind: MisconfigurationKind | null | undefined): ObservationMessage['subject'] => {
  if (kind === UNRECOGNISED_LINE_KIND) {
    return { code: UNRECOGNISED_LINE_KIND };
  }
  return kind !== null && kind !== undefined && isTlsPqcCheckKind(kind) ? { code: TLS_PQC_CHECK_CODES[kind], name: TLS_PQC_CHECK_NAMES[kind] } : {};
};

// The row is filed as it is and its message is only checked, so a value past the message's bounds is
// cut here: a connector's row is never refused for a length the stored columns accept.
const clamp = (value: string | null, max: number): string | null => value?.slice(0, max) ?? null;

const anyValue = (block: Record<string, unknown>): boolean => Object.values(block).some((value) => value !== null && value !== undefined);

const sharedFields = (row: ConnectorRow) => {
  const provenance = {
    scenario: clamp(row.sourceScenarioName ?? null, OBSERVATION_TEXT_MAX_LENGTH),
    run: clamp(row.sourceSimulationId ?? null, OBSERVATION_TEXT_MAX_LENGTH),
    inject: clamp(row.sourceInjectId ?? null, OBSERVATION_TEXT_MAX_LENGTH),
    injectorContract: clamp(row.sourceInjectorContractId ?? null, OBSERVATION_TEXT_MAX_LENGTH),
    link: clamp(row.externalReference ?? null, OBSERVATION_TEXT_MAX_LENGTH),
  };
  const severity = { reported: clamp(row.reportedSeverity ?? null, OBSERVATION_SHORT_TEXT_MAX_LENGTH) };
  const versions = {
    installed: clamp(row.installedVersion ?? null, OBSERVATION_VERSION_MAX_LENGTH),
    fixed: clamp(row.fixedVersion ?? null, OBSERVATION_VERSION_MAX_LENGTH),
    fixAvailable: row.fixAvailable ?? null,
    read: row.readsVersion,
  };
  return {
    version: OBSERVATION_MESSAGE_VERSION,
    id: row.sourceFindingId,
    observedAt: row.evaluatedAt,
    asset: { assetId: row.supportingAssetId },
    scope: (row.scope ?? '').slice(0, OBSERVATION_TEXT_MAX_LENGTH),
    ...(anyValue(provenance) ? { provenance } : {}),
    ...(anyValue(severity) ? { severity } : {}),
    ...(anyValue(versions) ? { versions } : {}),
    ...(row.software === undefined ? {} : { software: row.software.slice(0, OBSERVATION_SOFTWARE_MAX).map((software) => ({
      vendor: clamp(software.vendor, OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH),
      name: software.name.slice(0, OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH),
      version: software.version.slice(0, OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH),
    })) }),
    ...(row.location === undefined ? {} : { location: row.location }),
  };
};

/**
 * The message a connector's row stands for. A test (a technique or a `tls-pqc` check) is always `open`
 * and answers `pass` or `fail`, and the unrecognised `tls-pqc` line stays a misconfiguration.
 */
export const connectorRowMessage = (row: ConnectorRow, references: ConnectorRowReferences): ObservationMessage => {
  const base = sharedFields(row);
  const cweIds = (row.reportedCweIds ?? []).filter((id) => OBSERVATION_CWE_ID.test(id)).slice(0, REPORTED_CWE_IDS_MAX);
  const cwe = cweIds.length > 0 ? { cwe: cweIds } : {};
  if (row.cveId !== null) {
    return { ...base, kind: 'vulnerability', subject: { code: references.cveCode, ...cwe }, status: row.isExposed ? 'open' : 'fixed' };
  }
  if (row.misconfigurationCheck === 'tls-pqc') {
    const subject = { ...tlsPqcSubject(row.misconfigurationKind), ...cwe };
    return findingIsExpectation(row)
      ? { ...base, kind: 'expectation', subSource: TLS_PQC_SUB_SOURCE, subject, result: observationResult(true, row.isExposed), status: 'open' }
      : { ...base, kind: 'misconfiguration', subSource: TLS_PQC_SUB_SOURCE, subject, status: row.isExposed ? 'open' : 'fixed' };
  }
  if (findingIsExpectation(row)) {
    const { technique } = references;
    const testedFunction = row.expectationType === null ? null : TESTED_FUNCTION[row.expectationType];
    return {
      ...base,
      kind: 'expectation',
      // The code `finding_definition_of` files the test under, told apart by its expectation and platform types.
      subject: {
        code: [technique?.externalId ?? row.mitreTechniqueId ?? '', row.expectationType ?? '', row.securityPlatformType ?? ''].join(':').slice(0, MISCONFIGURATION_DETAIL_MAX_LENGTH),
        name: clamp(technique?.name ?? null, MISCONFIGURATION_DETAIL_MAX_LENGTH),
        ...cwe,
      },
      tests: {
        ...(technique && OBSERVATION_TECHNIQUE_ID.test(technique.externalId) ? { techniques: [technique.externalId] } : {}),
        function: testedFunction,
        defenceFamily: clamp(row.securityPlatformType ?? null, OBSERVATION_SHORT_TEXT_MAX_LENGTH),
      },
      result: observationResult(true, row.isExposed),
      status: 'open',
    };
  }
  return { ...base, kind: 'misconfiguration', subject: { name: clamp(row.misconfigurationDetail ?? null, MISCONFIGURATION_DETAIL_MAX_LENGTH), ...cwe }, status: row.isExposed ? 'open' : 'fixed' };
};
