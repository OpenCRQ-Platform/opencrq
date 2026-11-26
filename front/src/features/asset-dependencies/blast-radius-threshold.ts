import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { useState } from 'react';
import { useUrlListFilters } from '../../hooks';
import { graphWrite } from './graph-view-address-utils';
import { blastThresholdSearchSchema } from './blast-radius-threshold-search';
import { normalizeBlastThreshold, resolveBlastThreshold } from './blast-radius-threshold-utils';

/**
 * The strengths a blast radius counts and how to change them: the address's `threshold`, so a fresh
 * visit starts on the default and a shared link shows its sender's count, each change a step of the
 * graph's history. `inAddress: false` keeps the choice in this hook instead, for a card sharing its
 * page with others, which the address would make share it.
 */
export const useBlastThreshold = (options?: { inAddress?: boolean }): {
  shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  setShown: (shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>) => void,
  /** Back to the default of the blast radius, leaving the address holding no choice. */
  resetShown: () => void,
} => {
  const { filters, setFilters } = useUrlListFilters(blastThresholdSearchSchema);
  const [local, setLocal] = useState<ReadonlyArray<PrimaryToPrimaryLinkStrength> | undefined>(undefined);
  if (options?.inAddress === false) {
    return {
      shown: resolveBlastThreshold(local),
      setShown: (next) => setLocal(normalizeBlastThreshold(next)),
      resetShown: () => setLocal(undefined),
    };
  }
  return {
    shown: resolveBlastThreshold(filters.threshold),
    setShown: (next) => setFilters({ threshold: normalizeBlastThreshold(next) }, graphWrite('filter')),
    resetShown: () => setFilters({ threshold: undefined }, graphWrite('filter')),
  };
};
