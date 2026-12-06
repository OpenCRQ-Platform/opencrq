import { t } from '@lingui/core/macro';
import type { StrengthRung } from '@app/module/client';
import type { NamedRung, NamedRungs } from '../utils/named-rungs-utils';

const RUNGS: ReadonlyArray<StrengthRung> = ['L0', 'L1', 'L2', 'L3'];

const isRung = (rung: string): rung is StrengthRung => RUNGS.some((candidate) => candidate === rung);

/**
 * A strength rung as a reader names it: a layer's own level name, which its catalogue labels give
 * (`namedRungsOf`), else the generic name. The stored codes stay L0-L3.
 */
export const strengthLabel = (rung: string, named?: NamedRungs | null): string => {
  if (named != null && isRung(rung)) {
    return named[rung].name;
  }
  switch (rung) {
    case 'L0': return t`Not deployed`;
    case 'L1': return t`Basic`;
    case 'L2': return t`Intermediate`;
    case 'L3': return t`Master`;
    default: return rung;
  }
};

/** `strengthLabel` bound to one control's names, for the components taking a label function. */
export const strengthLabelOf = (named: NamedRungs | null | undefined) => (rung: string): string => strengthLabel(rung, named);

export type ScaleRung = NamedRung & { rung: StrengthRung };

/** A layer's levels, lowest first; null for a control, which names none of its own. */
export const namedRungScale = (named: NamedRungs | null | undefined): Array<ScaleRung> | null =>
  (named == null ? null : RUNGS.map((rung) => ({ rung, ...named[rung] })));
