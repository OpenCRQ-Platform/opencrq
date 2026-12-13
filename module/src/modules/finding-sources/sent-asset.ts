import type { ObservationAssetHints } from '../supporting-assets/observation-message';
import { UNAPPLIED_SENT_MAX_LENGTH } from './constants';

const cut = (value: string): string => (value.length > UNAPPLIED_SENT_MAX_LENGTH ? `${value.slice(0, UNAPPLIED_SENT_MAX_LENGTH - 1)}…` : value);

/** The hints a message sent, as `name=value` pairs in the order it sent them, null when it sent none. */
export const sentHintsText = (hints: ObservationAssetHints | null): string | null => {
  const pairs = Object.entries(hints ?? {}).flatMap(([name, value]) => {
    if (Array.isArray(value)) {
      return value.length === 0 ? [] : [`${name}=${value.join(' ')}`];
    }
    return typeof value === 'string' && value.trim() !== '' ? [`${name}=${value.trim()}`] : [];
  });
  return pairs.length === 0 ? null : cut(pairs.join(', '));
};

export const sentSourceAssetIdText = (sourceAssetId: string | null): string | null => (sourceAssetId === null ? null : cut(sourceAssetId));
