import { describe, expect, it } from 'vitest';
import { seedAttackOutcomes, seedBusinessValueCategories, seedLossDrivers } from '../modules';
import { getSeeds } from '../seed-registry';

describe('boot seed order', () => {
  it('seeds the attack outcomes and the business value categories before the loss drivers that point at them', () => {
    const order = getSeeds();

    expect(order).toContain(seedAttackOutcomes);
    expect(order).toContain(seedBusinessValueCategories);
    expect(order.indexOf(seedLossDrivers)).toBeGreaterThan(order.indexOf(seedAttackOutcomes));
    expect(order.indexOf(seedLossDrivers)).toBeGreaterThan(order.indexOf(seedBusinessValueCategories));
  });
});
