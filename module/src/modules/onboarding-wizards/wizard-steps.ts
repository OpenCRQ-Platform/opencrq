import { DECLARED_ESTATE_KIND_VALUES } from '../declared-estate/constants';

export type OnboardingStepStatus = 'done' | 'started' | 'todo';

export const ONBOARDING_STEPS = ['company', 'assets', 'threats', 'defenses', 'finances', 'tolerance', 'protect', 'scenarios'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export type OnboardingSteps = Readonly<Record<OnboardingStep, OnboardingStepStatus>>;

/** The steps made of several answers, which can be started: every other step is done or todo. */
export const STEPS_THAT_CAN_START = ['assets', 'defenses', 'finances'] as const satisfies ReadonlyArray<OnboardingStep>;

/** What the steps' statuses are computed from, however it was read: one tenant's, or every wizard's. */
export interface WizardFacts {
  sectorId: string | null,
  countryId: string | null,
  /** How many kinds of asset the risk scope answered. */
  declaredKinds: number,
  hasSupportingAsset: boolean,
  hasThreat: boolean,
  capabilities: { assessed: number, total: number },
  /** Absent when the risk scope has no financial profile. */
  financeProgress: { answered: number, total: number } | undefined,
  hasTolerance: boolean,
  hasPrimaryAsset: boolean,
  /** One of the scope's scenarios is priced by its latest run. */
  hasComputedScenario: boolean,
}

/** Todo with nothing answered, started with some answers, done once every one of `total` is. */
const progressStatus = (answered: number, total: number): OnboardingStepStatus => {
  if (answered === 0) {
    return 'todo';
  }
  return answered >= total ? 'done' : 'started';
};

const flagStatus = (done: boolean): OnboardingStepStatus => (done ? 'done' : 'todo');

/** The one place a step's status is decided, for the page and for the usage telemetry alike. */
export const stepStatusesOf = (facts: WizardFacts): OnboardingSteps => {
  const assets: OnboardingStepStatus = facts.declaredKinds >= DECLARED_ESTATE_KIND_VALUES.length
    ? 'done'
    : facts.declaredKinds > 0 || facts.hasSupportingAsset ? 'started' : 'todo';
  return {
    company: flagStatus(facts.sectorId !== null && facts.countryId !== null),
    assets,
    threats: flagStatus(facts.hasThreat),
    defenses: progressStatus(facts.capabilities.assessed, facts.capabilities.total),
    finances: facts.financeProgress === undefined ? 'todo' : progressStatus(facts.financeProgress.answered, facts.financeProgress.total),
    tolerance: flagStatus(facts.hasTolerance),
    protect: flagStatus(facts.hasPrimaryAsset),
    scenarios: flagStatus(facts.hasComputedScenario),
  };
};

export const isFinished = (steps: OnboardingSteps): boolean => Object.values(steps).every((status) => status !== 'todo');
