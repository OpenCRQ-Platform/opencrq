import type { OnboardingSteps } from './wizard-steps';
import { defineService } from '../../registry';
import { requireTenantId } from '../../security';
import { computeProgress } from '../financial-profiles/questionnaire-progress';
import { onboardingWizardsRepository } from './repository';
import { isFinished, stepStatusesOf } from './wizard-steps';

export interface OnboardingWizard {
  readonly id: string,
  readonly organizationId: string,
  readonly steps: OnboardingSteps,
  readonly finished: boolean,
}

export const onboardingWizardsService = defineService(
  'onboardingWizards',
  onboardingWizardsRepository,
).implement({
  getOnboardingWizard: async ({ repo, eventOrigin }): Promise<OnboardingWizard | null> => {
    requireTenantId(eventOrigin);
    const row = await repo.findFirstOnboardingWizard();
    if (!row) {
      return null;
    }
    const profile = await repo.findFinancialProfile(row.organizationId);
    const progress = profile === undefined ? undefined : computeProgress(profile);
    const steps = stepStatusesOf({
      sectorId: row.sectorId,
      hasCountry: row.hasCountry,
      declaredKinds: await repo.countDeclaredEstateKinds(row.organizationId),
      hasSupportingAsset: await repo.hasSupportingAsset(),
      hasThreat: await repo.hasThreat(),
      capabilities: await repo.countCapabilityAssessments(row.organizationId),
      financeProgress: progress && { answered: progress.answeredCount, total: progress.totalCount },
      hasTolerance: row.toleranceId !== null,
      hasPrimaryAsset: await repo.hasPrimaryAsset(row.organizationId),
      hasComputedScenario: await repo.hasComputedRiskScenario(row.organizationId),
    });
    return { id: row.id, organizationId: row.organizationId, steps, finished: isFinished(steps) };
  },
});
