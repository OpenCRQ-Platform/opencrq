import { t } from '@lingui/core/macro';

type RungNames = Readonly<Record<'L0' | 'L1' | 'L2' | 'L3', string>>;

/**
 * The controls whose catalogue rungs carry names of their own, the name each rung label opens with.
 * The generic names would misstate them: "Basic" says nothing of a server still accepting a
 * classical key exchange.
 */
const NAMED_RUNGS: Readonly<Record<string, () => RungNames>> = {
  PQC: () => ({
    L0: t({ message: 'Absent', context: 'post-quantum cryptography rung' }),
    L1: t`Hybrid offered`,
    L2: t`Hybrid offered, and exported backups protected`,
    L3: t`Hybrid enforced`,
  }),
};

const isRung = (rung: string): rung is keyof RungNames => rung === 'L0' || rung === 'L1' || rung === 'L2' || rung === 'L3';

/**
 * A strength rung as a reader names it: the control's own rung name when the catalogue gives it one,
 * else the generic name. The stored codes stay L0-L3.
 */
export const strengthLabel = (rung: string, controlExternalId?: string | null): string => {
  const named = controlExternalId == null ? undefined : NAMED_RUNGS[controlExternalId];
  if (named !== undefined && isRung(rung)) {
    return named()[rung];
  }
  switch (rung) {
    case 'L0': return t`Not deployed`;
    case 'L1': return t`Basic`;
    case 'L2': return t`Intermediate`;
    case 'L3': return t`Master`;
    default: return rung;
  }
};

/** `strengthLabel` bound to one control, for the components taking a label function. */
export const strengthLabelOf = (controlExternalId: string | null | undefined) => (rung: string): string => strengthLabel(rung, controlExternalId);
