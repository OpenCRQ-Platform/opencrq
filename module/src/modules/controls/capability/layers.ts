import type { CoverageBucket, StrengthRung } from './constants';
import { coverageCoefficient } from './constants';

/**
 * A layer is a catalogue row with a parent control: it keeps its own edges, level, coverage and
 * measurement, its control's page lists it, and every list of controls leaves it out.
 */
export const isLayer = (control: { readonly parentId?: string | null }): boolean => control.parentId != null;

/** A control's name where it stands without its parent's page around it: "DIT · Post-quantum key exchange" for a layer. */
export const controlLabel = (control: { readonly name: string, readonly parentExternalId: string | null }): string =>
  (control.parentExternalId === null ? control.name : `${control.parentExternalId} · ${control.name}`);

/** A layer's control as the engine reads it: its identity and its posture on the scope. */
export interface LayerParentPosture {
  readonly controlId: string,
  readonly capabilityExternalId: string,
  readonly strengthRung: StrengthRung,
  readonly coverageBucket: CoverageBucket,
}

/**
 * The most a layer's declared coverage counts at: its control's coverage, none when its control is
 * absent, since a layer only runs inside its control. 1 for a control that is no layer.
 */
export const layerCoverageCap = (parent: Pick<LayerParentPosture, 'strengthRung' | 'coverageBucket'> | undefined): number =>
  (parent === undefined ? 1 : (parent.strengthRung === 'L0' ? 0 : coverageCoefficient(parent.coverageBucket)));

/** A declared bucket's coverage, at most `cap`. */
export const cappedCoverage = (bucket: CoverageBucket, cap: number): number => Math.min(coverageCoefficient(bucket), cap);
