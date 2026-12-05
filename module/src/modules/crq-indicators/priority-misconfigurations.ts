import type { FailingFixLever } from './failing-fix-lever';
import { failingFixAmount } from './failing-fix-lever';

export interface RankedMisconfiguration {
  id: string,
  name: string | null,
  derivedName: string | null,
  kind: string,
  port: number | null,
  gain: FailingFixLever,
}

/**
 * Largest "fix this asset" gain first, an unpriced one counting as 0; then by asset, defect and port,
 * the id breaking the last tie so the list never reorders between two reads.
 */
export const comparePriorityMisconfigurations = (one: RankedMisconfiguration, other: RankedMisconfiguration): number =>
  failingFixAmount(other.gain) - failingFixAmount(one.gain)
  || (one.name ?? one.derivedName ?? '').localeCompare(other.name ?? other.derivedName ?? '')
  || one.kind.localeCompare(other.kind)
  || (one.port ?? -1) - (other.port ?? -1)
  || one.id.localeCompare(other.id);
