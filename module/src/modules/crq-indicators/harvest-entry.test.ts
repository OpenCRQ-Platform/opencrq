import { describe, expect, it } from 'vitest';
import { harvestEntryOf, sensitivityLifetimeOfScenario } from './harvest-entry';

const HARVEST = ['T1020', 'T1040', 'T1530', 'T1039', 'T1602'];
const TRAFFIC = ['T1020', 'T1040'];
const INSIDE = { techniqueExternalIds: TRAFFIC, targetLinkRoles: ['transmits'] };
const OUTSIDE = { techniqueExternalIds: HARVEST, targetLinkRoles: ['transmits', 'stores'] };

describe('harvestEntryOf', () => {
  it('walks the whole chain from any initial access by default, to the traffic of the assets transmitting the data', () => {
    expect(harvestEntryOf({ entryPath: 'any_initial_access', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST)).toEqual(INSIDE);
  });

  it('plays the chosen initial access alone at the door, at the parent grain, then captures traffic alone', () => {
    expect(harvestEntryOf({ entryPath: 'chosen_initial_access', framing: 'full_chain', initialAccessTechniqueExternalId: 'T1566.002' }, HARVEST))
      .toEqual({ ...INSIDE, doorTechniqueExternalIds: ['T1566'] });
    expect(() => harvestEntryOf({ entryPath: 'chosen_initial_access', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST))
      .toThrow();
  });

  it('captures traffic alone from a foothold already held, and records storage too outside the perimeter', () => {
    expect(harvestEntryOf({ entryPath: 'already_inside', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST)).toEqual({
      ...INSIDE,
      withoutInitialAccess: { key: 'already_inside', share: 1, techniqueExternalIds: TRAFFIC, mode: 'held_foothold' },
    });
    expect(harvestEntryOf({ entryPath: 'outside_perimeter', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST)).toEqual({
      ...OUTSIDE,
      withoutInitialAccess: { key: 'outside_perimeter', share: 1, techniqueExternalIds: HARVEST, mode: 'uncontested' },
    });
  });

  it('plays no technique from inside when the step holds no traffic capture', () => {
    expect(harvestEntryOf({ entryPath: 'already_inside', framing: 'full_chain', initialAccessTechniqueExternalId: null }, ['T1530']).techniqueExternalIds)
      .toEqual([]);
  });

  it('counts the third-party endpoints receiving the data on the path outside the perimeter alone', () => {
    expect(harvestEntryOf({ entryPath: 'outside_perimeter', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST, 2)).toEqual({
      ...OUTSIDE,
      withoutInitialAccess: { key: 'outside_perimeter', share: 1, techniqueExternalIds: HARVEST, mode: 'uncontested', endpointsOutsideEstate: 2 },
    });
    expect(harvestEntryOf({ entryPath: 'already_inside', framing: 'full_chain', initialAccessTechniqueExternalId: null }, HARVEST, 2)).toEqual({
      ...INSIDE,
      withoutInitialAccess: { key: 'already_inside', share: 1, techniqueExternalIds: TRAFFIC, mode: 'held_foothold' },
    });
  });

  it('takes the whole capture as given with the access to the traffic assumed, whatever the entry path', () => {
    for (const entryPath of ['any_initial_access', 'already_inside', 'outside_perimeter'] as const) {
      expect(harvestEntryOf({ entryPath, framing: 'access_assumed', initialAccessTechniqueExternalId: null }, HARVEST)).toEqual({
        ...OUTSIDE,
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
