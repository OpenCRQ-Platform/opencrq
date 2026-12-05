import { describe, expect, it } from 'vitest';
import { harvestEntryOf, sensitivityLifetimeOfScenario } from './harvest-entry';

const HARVEST = ['T1020', 'T1040'];

describe('harvestEntryOf', () => {
  it('walks the whole chain from any initial access by default', () => {
    expect(harvestEntryOf({ entryPath: 'any_initial_access', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST)).toEqual({});
  });

  it('plays the chosen initial access alone at the door, at the parent grain', () => {
    expect(harvestEntryOf({ entryPath: 'chosen_initial_access', framing: 'full_chain', initialAccessTechniqueExternalId: 'T1566.002' }, HARVEST))
      .toEqual({ doorTechniqueExternalIds: ['T1566'] });
    expect(() => harvestEntryOf({ entryPath: 'chosen_initial_access', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST))
      .toThrow();
  });

  it('sends every attack around the door from inside the estate or outside the perimeter', () => {
    expect(harvestEntryOf({ entryPath: 'already_inside', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST)).toEqual({
      withoutInitialAccess: { key: 'already_inside', share: 1, techniqueExternalIds: HARVEST, mode: 'held_foothold' },
    });
    expect(harvestEntryOf({ entryPath: 'outside_perimeter', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST)).toEqual({
      withoutInitialAccess: { key: 'outside_perimeter', share: 1, techniqueExternalIds: HARVEST, mode: 'uncontested' },
    });
  });

  it('counts the supplier endpoints receiving the data on the path outside the perimeter alone', () => {
    expect(harvestEntryOf({ entryPath: 'outside_perimeter', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST, 2)).toEqual({
      withoutInitialAccess: { key: 'outside_perimeter', share: 1, techniqueExternalIds: HARVEST, mode: 'uncontested', endpointsOutsideEstate: 2 },
    });
    expect(harvestEntryOf({ entryPath: 'already_inside', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST, 2)).toEqual({
      withoutInitialAccess: { key: 'already_inside', share: 1, techniqueExternalIds: HARVEST, mode: 'held_foothold' },
    });
  });

  it('takes the capture as given with the access to the traffic assumed, whatever the entry path', () => {
    for (const entryPath of ['any_initial_access', 'already_inside', 'outside_perimeter'] as const) {
      expect(harvestEntryOf({ entryPath, framing: 'access_assumed', initialAccessTechniqueExternalId: null }, HARVEST)).toEqual({
        withoutInitialAccess: { key: 'access_assumed', share: 1, techniqueExternalIds: HARVEST, mode: 'given' },
      });
    }
  });
});

describe('sensitivityLifetimeOfScenario', () => {
  it('reads the longest lifetime of the primary assets', () => {
    expect(sensitivityLifetimeOfScenario([5, 30, 12])).toBe(30);
  });

  it('reads a primary asset with no lifetime, or no primary asset, as sensitive forever', () => {
    expect(sensitivityLifetimeOfScenario([5, null])).toBeNull();
    expect(sensitivityLifetimeOfScenario([])).toBeNull();
  });
});
