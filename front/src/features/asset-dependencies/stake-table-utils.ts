import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';

/** Ascending order puts the chain with no qualified link first, then the strongest weakest link. */
export const weakestLinkSortKey = (weakest: PrimaryToPrimaryLinkStrength | null): number =>
  weakest === null ? -1 : PRIMARY_TO_PRIMARY_LINK_STRENGTHS.indexOf(weakest);
