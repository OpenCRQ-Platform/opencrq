import type { ObservationResult, ObservationStatus } from './constants';

/**
 * Whether a finding is a test, of a kind that can pass, read off its columns: a technique a defence
 * was tested on or the cell of an attack, a `tls-pqc` check other than an unrecognised line, which is
 * a misconfiguration, or a check by its name.
 */
export const findingIsTest = (finding: {
  mitreTechniqueId: string | null,
  misconfigurationCheck?: string | null,
  misconfigurationKind?: string | null,
  attackCapabilityId?: string | null,
  checkName?: string | null,
}): boolean => finding.mitreTechniqueId !== null
  || (finding.attackCapabilityId ?? null) !== null
  || (finding.checkName ?? null) !== null
  || (finding.misconfigurationCheck === 'tls-pqc' && finding.misconfigurationKind !== 'unrecognised_line');

export const observationResult = (expectation: boolean, exposed: boolean): ObservationResult | null => {
  if (!expectation) {
    return null;
  }
  return exposed ? 'fail' : 'pass';
};

/**
 * Where an observation stands, from whether its source still reports it. Migration `0059` and
 * the source-closing trigger on `integration_settings` apply the same rule in SQL.
 */
export const observationStatus = (observation: {
  expectation: boolean,
  withdrawn: boolean,
  exposed: boolean,
  reporting: boolean,
}): ObservationStatus => {
  if (observation.withdrawn) {
    return 'withdrawn';
  }
  if (!observation.reporting) {
    return observation.expectation ? 'retired' : 'not_reported';
  }
  return observation.expectation || observation.exposed ? 'open' : 'fixed';
};
