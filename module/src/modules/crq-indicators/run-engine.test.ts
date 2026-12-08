import { describe, expect, it } from 'vitest';
import { AttackOutcome_Ransomware } from '../attack-outcomes/data/attack-outcomes-ids';
import { engineFor } from './run-engine';

describe('engineFor', () => {
  it('moves the ransomware scenario to the new engine when it is asked for', () => {
    expect(engineFor(AttackOutcome_Ransomware, 'ransomware-v4')).toBe('ransomware-v4');
  });

  it('keeps every other scenario on the attack run engine', () => {
    expect(engineFor('another-outcome', 'ransomware-v4')).toBe('attack-run');
    expect(engineFor(undefined, 'ransomware-v4')).toBe('attack-run');
  });

  it('keeps the attack run engine when nothing is asked', () => {
    expect(engineFor(AttackOutcome_Ransomware, 'attack-run')).toBe('attack-run');
  });
});
