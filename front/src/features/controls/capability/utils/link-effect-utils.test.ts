import { describe, expect, it } from 'vitest';
import { addableEffectsOf, unreadLinkCounts } from './link-effect-utils';

const unread = (techniqueId: string, effect: 'evicts' | 'recovers') => ({ techniqueId, techniqueExternalId: techniqueId, techniqueName: techniqueId, effect });

describe('link effect utils', () => {
  it('groups the effects a tenant can add under the function that reads them', () => {
    expect(addableEffectsOf('prevent')).toEqual(['removes_flaw', 'blocks_access', 'resists', 'contains']);
    expect(addableEffectsOf('detect')).toEqual(['identifies_flaw', 'collects', 'watches', 'recognizes']);
  });

  it('counts the unread links per effect, eviction first', () => {
    expect(unreadLinkCounts([unread('T1', 'recovers'), unread('T2', 'evicts'), unread('T3', 'evicts')]))
      .toEqual([{ effect: 'evicts', count: 2 }, { effect: 'recovers', count: 1 }]);
  });
});
