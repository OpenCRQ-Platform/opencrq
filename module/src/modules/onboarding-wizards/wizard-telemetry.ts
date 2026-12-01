import { eq, sql } from 'drizzle-orm';
import type { DrizzleDB } from '../../db';
import type { OnboardingSteps, WizardFacts } from './wizard-steps';
import { controlCapabilities, controlCapabilityAssessments, controlCapabilityScopeOverrides } from '../controls/capability/schema';
import { crqIndicatorRuns } from '../crq-indicators/schema';
import { declaredEstate } from '../declared-estate/schema';
import { financialProfiles } from '../financial-profiles/schema';
import { computeProgress } from '../financial-profiles/questionnaire-progress';
import { organizationRiskTolerances, organizations } from '../organizations/schema';
import { primaryAssets } from '../primary-assets/schema';
import { riskScenarios } from '../risk-scenarios/schema';
import { supportingAssets } from '../supporting-assets/schema';
import { threatAnalyses } from '../threat-analyses/schema';
import { onboardingWizards } from './schema';
import { stepStatusesOf } from './wizard-steps';

/**
 * What every wizard's steps are computed from, across tenants, for the usage telemetry. The facts are
 * the ones the Get started page reads for a tenant, and `stepStatusesOf` decides the status for both,
 * so the two cannot drift apart. Each fact is an `exists` or a `count` probe correlated on the
 * wizard's tenant or scope, served by the indexes the page's own reads use.
 *
 * It reads under no tenant, so it sees what a member cleared for every marking would see.
 */
export const readWizardFacts = async (db: DrizzleDB): Promise<Array<WizardFacts>> => {
  const [catalogue] = await db.select({ total: sql<number>`count(*)::int` }).from(controlCapabilities);
  const total = catalogue?.total ?? 0;
  const wizard = onboardingWizards;

  const rows = await db
    .select({
      sectorId: organizations.sectorId,
      countryId: organizations.countryId,
      declaredKinds: sql<number>`(select count(*) from ${declaredEstate} where ${declaredEstate.organizationId} = ${wizard.organizationId})::int`,
      hasSupportingAsset: sql<boolean>`exists (select 1 from ${supportingAssets} where ${supportingAssets.tenantId} = ${wizard.tenantId})`,
      hasThreat: sql<boolean>`exists (select 1 from ${threatAnalyses} where ${threatAnalyses.tenantId} = ${wizard.tenantId})`,
      assessed: sql<number>`(
        select count(*) from ${controlCapabilities}
        where exists (
          select 1 from ${controlCapabilityAssessments}
          where ${controlCapabilityAssessments.capabilityId} = ${controlCapabilities.id}
            and ${controlCapabilityAssessments.tenantId} = ${wizard.tenantId}
        ) or exists (
          select 1 from ${controlCapabilityScopeOverrides}
          where ${controlCapabilityScopeOverrides.capabilityId} = ${controlCapabilities.id}
            and ${controlCapabilityScopeOverrides.organizationId} = ${wizard.organizationId}
        )
      )::int`,
      hasTolerance: sql<boolean>`exists (select 1 from ${organizationRiskTolerances} where ${organizationRiskTolerances.organizationId} = ${wizard.organizationId})`,
      hasPrimaryAsset: sql<boolean>`exists (select 1 from ${primaryAssets} where ${primaryAssets.organizationId} = ${wizard.organizationId})`,
      hasComputedScenario: sql<boolean>`exists (
        select 1 from ${riskScenarios}
        where ${riskScenarios.organizationId} = ${wizard.organizationId}
          and (
            select ${crqIndicatorRuns.aleMean} from ${crqIndicatorRuns}
            where ${crqIndicatorRuns.riskScenarioId} = ${riskScenarios.id}
            order by ${crqIndicatorRuns.createdAt} desc, ${crqIndicatorRuns.id} desc
            limit 1
          ) is not null
      )`,
      profile: financialProfiles,
    })
    .from(wizard)
    .innerJoin(organizations, eq(organizations.id, wizard.organizationId))
    .leftJoin(financialProfiles, eq(financialProfiles.organizationId, wizard.organizationId));

  return rows.map(({ assessed, profile, ...facts }) => {
    const progress = profile === null ? undefined : computeProgress(profile);
    return {
      ...facts,
      capabilities: { assessed, total },
      financeProgress: progress && { answered: progress.answeredCount, total: progress.totalCount },
    };
  });
};

export const readWizardStepStatuses = async (db: DrizzleDB): Promise<Array<OnboardingSteps>> =>
  (await readWizardFacts(db)).map(stepStatusesOf);
