import { STRENGTH_RUNGS } from '@app/module/client';
import type { FindingScoreBreakdown } from '../finding-score';
import type { MisconfigurationTarget } from './misconfiguration-reading-utils';

export type DeclaredControl = NonNullable<FindingScoreBreakdown['columns']['mitigations']>[number];

export type ControlScoreReading = 'counted' | 'earns-nothing' | 'struck-down';

/**
 * The service already narrows the catalogue to controls with an edge on the exploitation
 * techniques; what is left to drop is what does not defend the asset's family. Ordinal rungs sort
 * on their vocabulary index, never alphabetically.
 */
export const controlsStandingOnFinding = (mitigations: ReadonlyArray<DeclaredControl> | null): Array<DeclaredControl> =>
  (mitigations ?? [])
    .filter((control) => control.protectsAssetFamily)
    .toSorted((a, b) => STRENGTH_RUNGS.indexOf(b.strengthRung) - STRENGTH_RUNGS.indexOf(a.strengthRung));

/** A control the engine never credits earns nothing whatever a test said of it. */
export const controlScoreReading = (control: Pick<DeclaredControl, 'scoredHere' | 'knockedDownHere'>): ControlScoreReading => {
  if (!control.scoredHere) {
    return 'earns-nothing';
  }
  return control.knockedDownHere ? 'struck-down' : 'counted';
};

/**
 * Which of the asset's protecting controls a row of the check's targets opens: a layer opens its
 * control, else its own entry when the asset lists the layer and not the control; null when the
 * asset lists neither, as when no fresh result on the asset speaks for them.
 */
export const targetDrawerControlId = (
  target: Pick<MisconfigurationTarget, 'capability' | 'control'>,
  listedIds: ReadonlySet<string>,
): string | null => {
  const candidates = target.control === null ? [target.capability.id] : [target.control.id, target.capability.id];
  return candidates.find((id) => listedIds.has(id)) ?? null;
};
