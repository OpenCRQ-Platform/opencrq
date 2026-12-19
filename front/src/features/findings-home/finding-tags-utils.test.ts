import { describe, expect, it } from 'vitest';
import { toggleFindingTag } from './finding-tags-utils';

describe('toggleFindingTag', () => {
  it('adds a tag that is not chosen, after the others', () => {
    expect(toggleFindingTag(['pci'], 'dmz')).toEqual(['pci', 'dmz']);
  });

  it('removes a tag that is chosen', () => {
    expect(toggleFindingTag(['pci', 'dmz'], 'pci')).toEqual(['dmz']);
  });
});
