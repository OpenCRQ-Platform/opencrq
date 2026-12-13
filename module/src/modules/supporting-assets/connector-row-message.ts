import type { ExpectationType, MisconfigurationCheck, MisconfigurationKind, ObservationSource } from './constants';
import type { ObservationMessage, ObservationNamespaces } from './observation-message';
import { isTlsPqcCheckKind, TLS_PQC_CHECK_CODES, UNRECOGNISED_LINE_KIND } from './constants';
import { OBSERVATION_MESSAGE_VERSION } from './observation-message';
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
}

const TLS_PQC_NAMESPACE = 'tls-pqc';
const OPENAEV_NAMESPACE = 'openaev';

/** The code a `tls-pqc` row's definition is filed under: what its check passes on, or the unrecognised line. */
const tlsPqcCode = (kind: MisconfigurationKind | null | undefined): string | null => {
  if (kind === UNRECOGNISED_LINE_KIND) {
    return UNRECOGNISED_LINE_KIND;
  }
  return kind !== null && kind !== undefined && isTlsPqcCheckKind(kind) ? TLS_PQC_CHECK_CODES[kind] : null;
};

const subjectOf = (row: ConnectorRow, registration: { source: ObservationSource } & ObservationNamespaces): ObservationMessage['subject'] => {
  if (row.misconfigurationCheck === 'tls-pqc') {
    return { namespace: TLS_PQC_NAMESPACE, code: tlsPqcCode(row.misconfigurationKind) };
  }
  if (row.mitreTechniqueId !== null) {
    // The row names its technique by OpenCRQ's id: the subject only has to tell one test from another.
    return { namespace: OPENAEV_NAMESPACE, code: [row.mitreTechniqueId, row.expectationType ?? '', row.securityPlatformType ?? ''].join(':') };
  }
  return { namespace: registration.source === 'openaev' ? OPENAEV_NAMESPACE : registration.defaultNamespace, name: row.misconfigurationDetail ?? null };
};

/**
 * The message a connector's row stands for under its registration: a CVE is a vulnerability, `open`
 * or `fixed`; a test, a technique or a `tls-pqc` check, is an `open` expectation answering `pass` or
 * `fail`; anything else, the unrecognised `tls-pqc` line included, is a misconfiguration. `cveCode` is
 * the published id of the row's CVE.
 */
export const connectorRowMessage = (
  row: ConnectorRow,
  registration: { source: ObservationSource } & ObservationNamespaces,
  cveCode: string | null,
): ObservationMessage => {
  const base = {
    version: OBSERVATION_MESSAGE_VERSION,
    id: row.sourceFindingId,
    observedAt: row.evaluatedAt,
    asset: { assetId: row.supportingAssetId },
    scope: row.scope ?? '',
  };
  if (row.cveId !== null) {
    return { ...base, kind: 'vulnerability', subject: { namespace: 'cve', code: cveCode }, status: row.isExposed ? 'open' : 'fixed' };
  }
  if (findingIsExpectation(row)) {
    return { ...base, kind: 'expectation', subject: subjectOf(row, registration), result: observationResult(true, row.isExposed), status: 'open' };
  }
  return { ...base, kind: 'misconfiguration', subject: subjectOf(row, registration), status: row.isExposed ? 'open' : 'fixed' };
};
