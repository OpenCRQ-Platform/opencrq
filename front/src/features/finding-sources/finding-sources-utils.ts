import { FINDING_SOURCE_TYPE_PATTERN, RESERVED_FINDING_SOURCE_TYPES } from '@app/module/client';

/** Why a source type cannot be registered, or null when it can; the server checks the same and whether it is taken. */
export const sourceTypeRefusal = (sourceType: string): 'malformed' | 'reserved' | null => {
  if (!FINDING_SOURCE_TYPE_PATTERN.test(sourceType)) {
    return 'malformed';
  }
  return RESERVED_FINDING_SOURCE_TYPES.includes(sourceType) ? 'reserved' : null;
};
