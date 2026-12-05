import { t } from '@lingui/core/macro';

type Rung = 'L0' | 'L1' | 'L2' | 'L3';

const RUNGS: ReadonlyArray<Rung> = ['L0', 'L1', 'L2', 'L3'];

interface NamedRung {
  name: string,
  meaning: string,
}

/**
 * The controls whose catalogue rungs carry names of their own, the name each rung label opens with.
 * The generic names would misstate them: "Basic" says nothing of a server still accepting a
 * classical key exchange.
 */
const NAMED_RUNGS: Readonly<Record<string, () => Readonly<Record<Rung, NamedRung>>>> = {
  PQC: () => ({
    L0: {
      name: t({ message: 'Absent', context: 'post-quantum cryptography rung' }),
      meaning: t`Classical key exchange only: every session recorded today becomes readable once a quantum computer breaks it.`,
    },
    L1: {
      name: t`Hybrid offered`,
      meaning: t`The hybrid exchange is accepted but classical is still allowed, so the sessions that fall back to it stay recordable.`,
    },
    L2: {
      name: t`Hybrid offered, and exported backups protected`,
      meaning: t`As offered, with the keys of exported backups protected too: sessions that fall back to classical still stay recordable.`,
    },
    L3: {
      name: t`Hybrid enforced`,
      meaning: t`Classical key exchange is refused, so every session uses the hybrid exchange.`,
    },
  }),
};

const isRung = (rung: string): rung is Rung => RUNGS.some((candidate) => candidate === rung);

/**
 * A strength rung as a reader names it: the control's own rung name when the catalogue gives it one,
 * else the generic name. The stored codes stay L0-L3.
 */
export const strengthLabel = (rung: string, controlExternalId?: string | null): string => {
  const named = controlExternalId == null ? undefined : NAMED_RUNGS[controlExternalId];
  if (named !== undefined && isRung(rung)) {
    return named()[rung].name;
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

export type ScaleRung = NamedRung & { rung: Rung };

/** The rungs of a control naming its own, lowest first; null for a control that names none. */
export const namedRungScale = (controlExternalId: string | null | undefined): Array<ScaleRung> | null => {
  const named = controlExternalId == null ? undefined : NAMED_RUNGS[controlExternalId];
  if (named === undefined) {
    return null;
  }
  const rungs = named();
  return RUNGS.map((rung) => ({ rung, ...rungs[rung] }));
};
