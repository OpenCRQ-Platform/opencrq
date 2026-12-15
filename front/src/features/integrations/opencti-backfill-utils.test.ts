import { describe, expect, it } from 'vitest';
import { backfillRefetchInterval } from './opencti-backfill-utils';

describe('backfillRefetchInterval', () => {
  it('polls before the first answer', () => {
    expect(backfillRefetchInterval({ state: { data: undefined } })).toBe(15_000);
  });

  it('polls while the import is catching up', () => {
    expect(backfillRefetchInterval({ state: { data: { isCatchingUp: true } } })).toBe(15_000);
  });

  it('stops once the import is no longer catching up', () => {
    expect(backfillRefetchInterval({ state: { data: { isCatchingUp: false } } })).toBe(false);
  });
});
