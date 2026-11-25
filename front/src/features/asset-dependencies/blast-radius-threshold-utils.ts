import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';

/** Most of what a minor or unknown link carries is noise for "what stops", so a reader starts on the two others. */
export const DEFAULT_BLAST_THRESHOLD: ReadonlyArray<PrimaryToPrimaryLinkStrength> = ['critical', 'important'];

/** The strengths kept, once each and in their canonical order, whatever order or repeats the source held. */
export const normalizeBlastThreshold = (kept: ReadonlyArray<unknown>): Array<PrimaryToPrimaryLinkStrength> =>
  PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((strength) => kept.includes(strength));

/** What a browser tab's storage held, or `undefined` when it held nothing usable. */
export const parseStoredBlastThreshold = (raw: string | null): Array<PrimaryToPrimaryLinkStrength> | undefined => {
  if (raw === null) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizeBlastThreshold(parsed) : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The strengths a blast radius counts: the address's, even when it keeps none, since a link says what
 * its sender saw; else the one the reader's tab stored; else the default.
 */
export const resolveBlastThreshold = (
  fromAddress: ReadonlyArray<PrimaryToPrimaryLinkStrength> | undefined,
  stored: ReadonlyArray<PrimaryToPrimaryLinkStrength> | undefined,
): Array<PrimaryToPrimaryLinkStrength> => normalizeBlastThreshold(fromAddress ?? stored ?? DEFAULT_BLAST_THRESHOLD);
