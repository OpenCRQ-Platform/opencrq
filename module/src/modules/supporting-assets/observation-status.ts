import type { ObservationResult, ObservationStatus } from './constants';

/**
 * Whether a finding is a test, of a kind that can pass, read off its columns: a technique a defence
 * was tested on, the cell of an attack, or a check by its name.
 */
export const findingIsTest = (finding: {
  mitreTechniqueId: string | null,
  attackCapabilityId?: string | null,
  checkName?: string | null,
}): boolean => finding.mitreTechniqueId !== null
  || (finding.attackCapabilityId ?? null) !== null
  || (finding.checkName ?? null) !== null;

/**
 * Whether a finding's observation exposes it, read the one way every reader reads a result: a failed
 * test, or a defect still reported, exposes it, a pass does not, and a `warning` says neither (null).
 */
export const exposureOf = (observation: { status: ObservationStatus, result?: ObservationResult | null }): boolean | null => {
  if (observation.status !== 'open') {
    return false;
  }
  if (observation.result === 'warning') {
    return null;
  }
  return observation.result !== 'pass';
};

/** A test's result from its exposure, `exposureOf` read backwards: null is a `warning`. */
export const observationResult = (expectation: boolean, exposed: boolean | null): ObservationResult | null => {
  if (!expectation) {
    return null;
  }
  if (exposed === null) {
    return 'warning';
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
