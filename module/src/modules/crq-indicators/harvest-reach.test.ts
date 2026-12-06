import { describe, expect, it } from 'vitest';
import { carriersToExpose, outsideHarvestReachesNoCarrier } from './harvest-reach';

const outside = { entryPath: 'outside_perimeter' as const, framing: 'full_chain' as const };
const own = (exposure: 'internet_facing' | 'internal' | 'unknown') => ({ exposure, thirdPartyIds: [] });

describe('outsideHarvestReachesNoCarrier', () => {
  it('reaches no carrier outside the perimeter when unknown exposure counts as internal', () => {
    expect(outsideHarvestReachesNoCarrier(outside, [own('unknown'), own('internal')], 'internal')).toBe(true);
  });

  it('reaches a carrier of unknown exposure when the settings count it internet-facing', () => {
    expect(outsideHarvestReachesNoCarrier(outside, [own('unknown')], 'internet_facing')).toBe(false);
  });

  it('reaches a third-party endpoint whatever its exposure', () => {
    expect(outsideHarvestReachesNoCarrier(outside, [{ exposure: 'unknown', thirdPartyIds: ['third-party-1'] }], 'internal')).toBe(false);
  });

  it.each([
    [{ entryPath: 'any_initial_access' as const, framing: 'full_chain' as const }],
    [{ entryPath: 'outside_perimeter' as const, framing: 'access_assumed' as const }],
  ])('says nothing of a scenario not playing the full chain outside the perimeter: %j', (scenario) => {
    expect(outsideHarvestReachesNoCarrier(scenario, [own('internal')], 'internal')).toBe(false);
  });
});

describe('carriersToExpose', () => {
  const carriers = [own('unknown'), own('internal'), own('internet_facing'), { exposure: 'unknown' as const, thirdPartyIds: ['third-party-1'] }];

  it('names the own carriers of unknown exposure', () => {
    expect(carriersToExpose(carriers, false)).toEqual([own('unknown')]);
  });

  it('names every own carrier not internet-facing when the harvest outside the perimeter reaches none', () => {
    expect(carriersToExpose(carriers, true)).toEqual([own('unknown'), own('internal')]);
  });
});
