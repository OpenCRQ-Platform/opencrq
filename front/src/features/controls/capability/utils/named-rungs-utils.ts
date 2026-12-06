import type { StrengthRung } from '@app/module/client';
import { STRENGTH_RUNGS } from '@app/module/client';
import { splitFirstSentence } from './first-sentence';

export interface NamedRung {
  name: string,
  meaning: string,
}

export type NamedRungs = Readonly<Record<StrengthRung, NamedRung>>;

/** The catalogue writes a layer's rung label as its level's name, a colon, then what that level holds. */
const NAMED_LABEL = /^([^:.]+):\s+([\s\S]+)$/;

/**
 * A layer's own level names, read off its catalogue rung labels; null for a control, which keeps the
 * generic names, and for a layer missing one of them.
 */
export const namedRungsOf = (control: {
  parentId: string | null,
  rungs: ReadonlyArray<{ rung: string, label: string }>,
}): NamedRungs | null => {
  if (control.parentId === null) {
    return null;
  }
  const nameOf = (rung: StrengthRung): NamedRung | null => {
    const match = NAMED_LABEL.exec(control.rungs.find((candidate) => candidate.rung === rung)?.label ?? '');
    if (match === null) {
      return null;
    }
    const { first } = splitFirstSentence(match[2]);
    return { name: match[1].trim(), meaning: `${first.charAt(0).toUpperCase()}${first.slice(1)}` };
  };
  const [L0, L1, L2, L3] = STRENGTH_RUNGS.map(nameOf);
  return L0 == null || L1 == null || L2 == null || L3 == null ? null : { L0, L1, L2, L3 };
};
