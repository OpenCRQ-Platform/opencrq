import type { StrengthRung } from '../../controls/capability/constants';
import type { EntryEffectKey, EntryLineId, EntryStrengthCell, RansomwareConstants } from './types';
import { ENTRY_EFFECT_KEYS, isRansomwareControlId } from './constants';
import { entryKeysOf } from './worlds';

/** The entry lines an entry key acts on. */
export const linesOfKey = (key: EntryEffectKey): ReadonlyArray<EntryLineId> => {
  switch (key) {
    case 'T1566-delivery':
    case 'T1566-click':
    case 'T1566-credential':
      return ['T1566'];
    case 'T1133-credential':
    case 'T1133-flaw':
      return ['T1133', 'T1190+T1133'];
    case 'privileged-credential':
      return ['T1078', 'T1566'];
    case 'T1190':
      return ['T1190', 'T1190+T1133'];
    case 'T1078':
    case 'T1199':
      return [key];
  }
};

/** The key a control reads on an entry line, the first of `ENTRY_EFFECT_KEYS` it holds a cell for there. */
export const entryKeyOfLine = (constants: RansomwareConstants, controlId: string, line: EntryLineId): EntryEffectKey | undefined => {
  const keys = entryKeysOf(constants, controlId);
  return ENTRY_EFFECT_KEYS.find((candidate) => keys.includes(candidate) && linesOfKey(candidate).includes(line));
};

/** The cell a control reads on an entry line at a rung, undefined when it has none for that line. */
export const entryCellOf = (constants: RansomwareConstants, controlId: string, line: EntryLineId, rung: StrengthRung): EntryStrengthCell | undefined => {
  const key = entryKeyOfLine(constants, controlId, line);
  if (key === undefined || rung === 'L0' || !isRansomwareControlId(controlId)) {
    return undefined;
  }
  return constants.entryStrength.value[controlId]?.[key]?.[rung];
};
