import type { DrizzleDB, OnboardingSteps, WizardFacts } from '@app/module';
import { isNotLayer, schema, stepStatusesOf } from '@app/module';
import { computeProgress } from '@app/module/client';
import { eq, sql } from 'drizzle-orm';

const {
  controlCapabilities,
  controlCapabilityAssessments,
  controlCapabilityScopeOverrides,
  crqIndicatorRuns,
  declaredEstate,
  financialProfiles,
  onboardingWizards,
  organizationCountries,
  organizationRiskTolerances,
  organizations,
  primaryAssets,
  riskScenarios,
  supportingAssets,
  threatAnalyses,
} = schema;

interface TenantFacts {
  hasSupportingAsset: boolean,
  hasThreat: boolean,
}

const NO_TENANT_FACTS: TenantFacts = { hasSupportingAsset: false, hasThreat: false };

/**
 * What a tenant's wizards share, read once per tenant: a probe correlated on each wizard is planned
 * as a sequential scan that reads the whole table for a tenant owning no row, once per wizard. The
 * outer select is over a `distinct` subquery, which the planner does not flatten, so each probe runs
 * once per tenant. The subquery's column is named in the SQL: Drizzle writes it unqualified, and inside
 * the probe it would then read the probed table's own `tenant_id`.
 */
const readTenantFacts = async (db: DrizzleDB): Promise<Map<string, TenantFacts>> => {
  const wizardTenants = db.selectDistinct({ tenantId: onboardingWizards.tenantId }).from(onboardingWizards).as('wizard_tenants');
  const rows = await db
    .select({
      tenantId: wizardTenants.tenantId,
      hasSupportingAsset: sql<boolean>`exists (select 1 from ${supportingAssets} where ${supportingAssets.tenantId} = wizard_tenants.tenant_id)`,
      hasThreat: sql<boolean>`exists (select 1 from ${threatAnalyses} where ${threatAnalyses.tenantId} = wizard_tenants.tenant_id)`,
    })
    .from(wizardTenants);
  return new Map(rows.map(({ tenantId, ...facts }) => [tenantId, facts]));
};

/**
 * What every wizard's steps are computed from, across tenants. The facts are the ones the Get
 * started page reads for a tenant, and `stepStatusesOf` decides the status for both, so the two
 * cannot drift apart. Each fact is an `exists` or a `count` probe, per tenant (`readTenantFacts`) or
 * correlated on the wizard's scope, served by the indexes the page's own reads use.
 *
 * It reads under no tenant, so it sees what a member cleared for every marking would see.
 */
export const readWizardFacts = async (db: DrizzleDB): Promise<Array<WizardFacts>> => {
  const [catalogue] = await db.select({ total: sql<number>`count(*)::int` }).from(controlCapabilities).where(isNotLayer(controlCapabilities));
  const total = catalogue?.total ?? 0;
  const tenantFacts = await readTenantFacts(db);
  const wizard = onboardingWizards;

  const rows = await db
    .select({
      tenantId: wizard.tenantId,
      sectorId: organizations.sectorId,
      hasCountry: sql<boolean>`exists (select 1 from ${organizationCountries} where ${organizationCountries.organizationId} = ${wizard.organizationId})`,
      declaredKinds: sql<number>`(select count(*) from ${declaredEstate} where ${declaredEstate.organizationId} = ${wizard.organizationId})::int`,
      assessed: sql<number>`(
        select count(*) from ${controlCapabilities}
        where ${isNotLayer(controlCapabilities)} and (exists (
          select 1 from ${controlCapabilityAssessments}
          where ${controlCapabilityAssessments.capabilityId} = ${controlCapabilities.id}
            and ${controlCapabilityAssessments.tenantId} = ${wizard.tenantId}
        ) or exists (
          select 1 from ${controlCapabilityScopeOverrides}
          where ${controlCapabilityScopeOverrides.capabilityId} = ${controlCapabilities.id}
            and ${controlCapabilityScopeOverrides.organizationId} = ${wizard.organizationId}
        ))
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

  return rows.map(({ tenantId, assessed, profile, ...facts }) => {
    const progress = profile === null ? undefined : computeProgress(profile);
    return {
      ...facts,
      ...(tenantFacts.get(tenantId) ?? NO_TENANT_FACTS),
      capabilities: { assessed, total },
      financeProgress: progress && { answered: progress.answeredCount, total: progress.totalCount },
    };
  });
};

export const readWizardStepStatuses = async (db: DrizzleDB): Promise<Array<OnboardingSteps>> =>
  (await readWizardFacts(db)).map(stepStatusesOf);
