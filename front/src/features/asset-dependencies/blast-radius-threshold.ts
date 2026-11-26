import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { useUrlListFilters } from '../../hooks';
import { graphWrite } from './graph-view-address-utils';
import { blastThresholdSearchSchema } from './blast-radius-threshold-search';
import { normalizeBlastThreshold, resolveBlastThreshold } from './blast-radius-threshold-utils';

/**
 * The strengths a blast radius counts and how to change them: the address's `threshold`, which is
 * the only place a choice lives, so a fresh visit starts on the default and a shared link shows
 * its sender's count. Each change is a step of the graph's history.
 */
export const useBlastThreshold = (): {
  shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  setShown: (shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>) => void,
  /** Back to the default of the blast radius, leaving the address holding no choice. */
  resetShown: () => void,
} => {
  const { filters, setFilters } = useUrlListFilters(blastThresholdSearchSchema);
  return {
    shown: resolveBlastThreshold(filters.threshold),
    setShown: (next) => setFilters({ threshold: normalizeBlastThreshold(next) }, graphWrite('filter')),
    resetShown: () => setFilters({ threshold: undefined }, graphWrite('filter')),
  };
};
