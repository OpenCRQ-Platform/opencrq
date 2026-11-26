import { describe, expect, it } from 'vitest';
import { weakestLinkSortKey } from './stake-table-utils';

describe('weakestLinkSortKey', () => {
  it('ranks an unqualified chain first, then critical down to unknown', () => {
    const order = [null, 'critical', 'important', 'minor', 'unknown'] as const;
    const keys = order.map(weakestLinkSortKey);
    expect(keys).toEqual([...keys].sort((first, second) => first - second));
    expect(new Set(keys).size).toBe(order.length);
  });
});
