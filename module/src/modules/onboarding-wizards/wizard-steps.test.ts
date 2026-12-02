import { describe, expect, it } from 'vitest';
import type { WizardFacts } from './wizard-steps';
import { ONBOARDING_STEPS, STEPS_THAT_CAN_START, stepStatusesOf } from './wizard-steps';

const flags = [false, true];
const progress = [undefined, { answered: 0, total: 4 }, { answered: 2, total: 4 }, { answered: 4, total: 4 }];

const everyFacts = function* (): Generator<WizardFacts> {
  for (const company of flags) {
    for (const declaredKinds of [0, 1, 100]) {
      for (const hasSupportingAsset of flags) {
        for (const assessed of [0, 3, 6]) {
          for (const financeProgress of progress) {
            for (const hasFlag of flags) {
              yield {
                sectorId: company ? 's' : null,
                countryId: company ? 'c' : null,
                declaredKinds,
                hasSupportingAsset,
                hasThreat: hasFlag,
                capabilities: { assessed, total: 6 },
                financeProgress,
                hasTolerance: hasFlag,
                hasPrimaryAsset: hasFlag,
                hasComputedScenario: hasFlag,
              };
            }
          }
        }
      }
    }
  }
};

describe('stepStatusesOf', () => {
  it('should start only the steps made of several answers, whatever the facts', () => {
    const started = new Set<string>();
    for (const facts of everyFacts()) {
      const steps = stepStatusesOf(facts);
      for (const step of ONBOARDING_STEPS) {
        if (steps[step] === 'started') {
          started.add(step);
        }
      }
    }

    expect([...started].sort()).toEqual([...STEPS_THAT_CAN_START].sort());
  });
});
