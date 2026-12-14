/**
 * What one misconfiguration counts against, as its "fix this asset" what-if reads it: a control or
 * layer its definition measures, which has a lever per failing asset, else another control its
 * mapping lowers, else nothing.
 */
export type MisconfigurationCounting =
  | { readonly state: 'measured', readonly capabilityExternalId: string, readonly controlName: string }
  | { readonly state: 'not-measured', readonly controlName: string }
  | { readonly state: 'no-rule' };

/** A control or layer the mapping of the misconfiguration's definition decides, and whether it measures it. */
export interface MisconfigurationTarget {
  readonly capabilityExternalId: string,
  readonly capabilityName: string,
  readonly measures: boolean,
}

export const misconfigurationCountingOf = (targets: ReadonlyArray<MisconfigurationTarget>): MisconfigurationCounting => {
  const measured = targets.find((target) => target.measures);
  if (measured !== undefined) {
    return { state: 'measured', capabilityExternalId: measured.capabilityExternalId, controlName: measured.capabilityName };
  }
  const other = targets.at(0);
  return other === undefined ? { state: 'no-rule' } : { state: 'not-measured', controlName: other.capabilityName };
};
