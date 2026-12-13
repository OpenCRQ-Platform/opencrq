import type { EvidenceSourceOrigin, ObservationResult, ObservationStatus } from './constants';

/**
 * Whether a finding is an expectation, the kind `finding_definition_of` files it under: a technique
 * expectation, or a `tls-pqc` check other than an unrecognised line, which is a misconfiguration.
 */
export const findingIsExpectation = (finding: {
  mitreTechniqueId: string | null,
  misconfigurationCheck?: string | null,
  misconfigurationKind?: string | null,
}): boolean => finding.mitreTechniqueId !== null
  || (finding.misconfigurationCheck === 'tls-pqc' && finding.misconfigurationKind !== 'unrecognised_line');

export const observationResult = (expectation: boolean, exposed: boolean): ObservationResult | null => {
  if (!expectation) {
    return null;
  }
  return exposed ? 'fail' : 'pass';
};

/**
 * Where an observation stands, from what `isSourceStillReporting` reads of it. Migration `0059` and
 * the source-closing trigger on `integration_settings` apply the same rule in SQL.
 */
export const observationStatus = (observation: {
  expectation: boolean,
  origin: EvidenceSourceOrigin,
  withdrawn: boolean,
  exposed: boolean,
  reporting: boolean,
}): ObservationStatus => {
  if (observation.origin === 'manual') {
    return 'open';
  }
  if (observation.withdrawn) {
    return 'withdrawn';
  }
  if (!observation.reporting) {
    return observation.expectation ? 'retired' : 'not_reported';
  }
  return observation.expectation || observation.exposed ? 'open' : 'fixed';
};
