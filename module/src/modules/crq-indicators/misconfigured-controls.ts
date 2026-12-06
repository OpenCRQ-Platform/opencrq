import type { AssetCategory } from '../supporting-assets/constants';
import type { TestedResult } from '../controls/capability/tested-efficacy';
import { CONTROL_FAMILY_PROTECTION } from '../controls/capability/data/control-family-protection';
import { measuredCheckOf } from '../controls/capability/measured-coverage';

export interface MisconfigurableControl {
  readonly controlId: string,
  readonly capabilityExternalId: string,
  readonly misconfigured?: TestedResult,
}

/** The asset families a control or layer protects: a misconfiguration on any other is none of its. */
export const protectedFamilies = (capabilityExternalId: string): ReadonlyArray<AssetCategory> =>
  (CONTROL_FAMILY_PROTECTION as Readonly<Record<string, ReadonlyArray<AssetCategory>>>)[capabilityExternalId] ?? [];

/**
 * Each control with the misconfigurations a rule counts against it, as failed tests on the families it
 * protects: `n` the estate's assets of those families carrying one, `N` all of them, a rate of 0. A
 * measured control is left out, its verdicts already deciding each asset, and so is a control with
 * no such asset. An asset of a family the control does not protect is none of its: the run never
 * applies the control there.
 */
export const withMisconfigurations = <Control extends MisconfigurableControl>(
  controls: ReadonlyArray<Control>,
  misconfigured: ReadonlyArray<{ capabilityId: string, categoryId: AssetCategory, assets: number }>,
  estate: ReadonlyArray<{ categoryId: AssetCategory, assets: number }>,
): Array<Control> => {
  if (misconfigured.length === 0) {
    return [...controls];
  }
  const estateByFamily = new Map(estate.map((row) => [row.categoryId, Number(row.assets)]));
  const byControl = Map.groupBy(misconfigured, (row) => row.capabilityId);
  return controls.map((control) => {
    const rows = byControl.get(control.controlId);
    if (rows === undefined || measuredCheckOf(control.capabilityExternalId) !== null) {
      return control;
    }
    const families = new Set(protectedFamilies(control.capabilityExternalId));
    const hostsTested = rows.reduce((sum, row) => sum + (families.has(row.categoryId) ? Number(row.assets) : 0), 0);
    const scopeHosts = [...families].reduce((sum, family) => sum + (estateByFamily.get(family) ?? 0), 0);
    return hostsTested === 0
      ? control
      : { ...control, misconfigured: { rate: 0, hostsTested, scopeHosts: Math.max(scopeHosts, hostsTested) } };
  });
};
