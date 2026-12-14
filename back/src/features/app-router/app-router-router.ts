import type { DrizzleDB, OpenctiThreatVisibility } from '@app/module';
import { allServiceDefinitions, createServices, PlatformCapability_ManageUsers } from '@app/module';
import { TRPCError } from '@trpc/server';
import type { PublicProcedure } from '../../trpc';
import type { ActivityHooks } from '../../services/usage-telemetry';
import type { ServedProcedureManifest } from './procedure-manifest';
import type { UsageTelemetryStatus } from '../../services/usage-telemetry/usage-status';
import { authenticatedProcedure, protectedProcedure, router, tenantScopedProcedure } from '../../trpc';
import { platformVersion } from '../../utils/platform-version';
import { config } from '../../config';
import { aleChangeExplainRouter } from './ale-change-explain';
import { attackOutcomesRouter } from './attack-outcomes';
import { assetDependenciesRouter } from './asset-dependencies';
import { capabilitiesRouter } from './capabilities';
import { controlCapabilitiesRouter } from './controls';
import { controlValidationRouter } from './control-validation';
import { countriesRouter } from './countries';
import { dashboardRouter } from './dashboard';
import { financialProfilesRouter } from './financial-profiles';
import { declaredEstateRouter } from './declared-estate';
import { findingScoreRouter } from './finding-score';
import { groupsRouter } from './groups';
import { markingDefinitionsRouter } from './marking-definitions';
import { threatsRouter } from './threats';
import { jobsRouter } from './jobs';
import { lossDriversRouter } from './loss-drivers';
import { membersRouter, platformMembersRouter } from './members';
import { mitreAttackRouter } from './mitre-attack';
import { notificationsRouter } from './notifications';
import { onboardingWizardRouter } from './onboarding-wizard';
import { organizationsRouter } from './organizations';
import { businessValueCategoriesRouter } from './business-value-categories';
import { platformCapabilitiesRouter } from './platform-capabilities';
import { platformGroupsRouter } from './platform-groups';
import { platformRolesRouter } from './platform-roles';
import { primaryAssetsRouter } from './primary-assets';
import { riskScenariosRouter } from './risk-scenarios';
import { rolesRouter } from './roles';
import { scenarioLossEstimatesRouter } from './scenario-loss-estimates';
import { sectorsRouter } from './sectors';
import { globalSearchRouter } from './global-search';
import { supportingAssetsRouter } from './supporting-assets';
import { threatRelevanceSettingsRouter } from './threat-relevance-settings';
import { tenantsRouter } from './tenants';
import { crqIndicatorSettingsRouter } from './crq-indicator-settings';
import { crqIndicatorsRouter } from './crq-indicators';
import { cveRouter } from './cve';
import { cweRouter } from './cwe';
import { fileStorageRouter } from './file-storage';
import { serviceAccountsRouter } from './service-accounts';
import { integrationsRouter } from './integrations/integrations-router';
import { readerScopeAuthorization, xtmRouter } from './xtm/xtm-router';
import { connectorsRouter } from './connectors/connectors-router';
import { openctiRouter } from './opencti/opencti-router';
import { defaultThreatsRouter } from './default-threats/default-threats-router';
import { drataRouter } from './drata/drata-router';
import { treatmentPlansRouter } from './treatment-plans';
import { budgetReviewsRouter } from './budget-reviews';
import { complianceAssessmentsRouter } from './compliance-assessments';
import { suppliersRouter } from './suppliers';
import { usersRouter } from './users';
import { usageTelemetryRouter } from './usage-telemetry/usage-telemetry-router';

import { callerReachesTenantOnce, TenantAccessDeniedError } from './tenant-access-utils';
import { isTenantReachableOnce } from './tenant-edition-utils';
import { readerMarkings, withReaderScope } from './xtm/reader-markings';

const instantiateServices = (db: DrizzleDB) => createServices([...allServiceDefinitions], db);

/**
 * The tenant of a client origin travels in a client-supplied `x-tenant-id`, so every tenant-scoped
 * call is refused here unless the caller reaches that tenant, then unless the edition does:
 *
 * - Membership, through the tenants policy (a `tenant_users` row, or the super administrator). The
 *   policies narrow what the tables return, but the deployment configuration read by tenant id
 *   (`config().connectors`) goes through none. Refused with the `TENANT_ACCESS_DENIED` reason.
 * - Multi-tenancy is an Enterprise Edition feature, so a Community deployment serves a member
 *   exactly one of their tenants: filtering `getTenants` is not enough. Asked second, so the
 *   licence message only reaches a member the edition put out of reach.
 *
 * Only client origins are narrowed. A connector's tenant is bound server-side to its service
 * account and it can see no other, so there is nothing here for it to claim.
 */
export const createTenantProcedure = (services: ReturnType<typeof instantiateServices>, db: DrizzleDB) =>
  tenantScopedProcedure.use(async ({ ctx, next }) => {
    const { origin } = ctx;
    if (origin.type === 'client' && origin.tenantId !== undefined) {
      const { tenantId } = origin;
      const reachesTenant = await callerReachesTenantOnce(
        ctx.req,
        tenantId,
        (t) => services.withOrigin(origin).tenants.callerReachesTenant(t),
      );
      if (!reachesTenant) {
        const denied = new TenantAccessDeniedError();
        throw new TRPCError({ code: 'FORBIDDEN', message: denied.messageKey, cause: denied });
      }
      const reachable = await isTenantReachableOnce(
        ctx.req,
        tenantId,
        async () => (await services.withOrigin(origin).tenants.getTenants()).map(({ id }) => id),
      );
      if (!reachable) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Reaching more than one tenant requires an Enterprise Edition license' });
      }
      // The objects mirrored from OpenCTI a person reads are the ones OpenCTI lets them read
      // (opencrq #31, #35): their markings and identity there, asked as them, ride on the origin
      // every view reads.
      // The visibility is read on every call, cached scope or not, so that its change refreshes
      // every query of the tenant through the doorbell of `opencti_connector_settings`, which no
      // checkpoint of the stream writes.
      const connection = config().connectors?.opencti?.[tenantId];
      const threatVisibility = connection?.url ? await services.withOrigin(origin).openctiConnector.getThreatVisibility(tenantId) : 'per_member';
      const scope = await readerMarkings.resolve(
        tenantId,
        origin.userId,
        connection,
        threatVisibility,
        readerScopeAuthorization(db, ctx.user, threatVisibility),
      );
      const { origin: markedOrigin, readerAccessIssue } = withReaderScope(origin, scope, threatVisibility);
      return next({ ctx: { ...ctx, origin: markedOrigin, services, readerAccessIssue, threatVisibility } });
    }
    return next({ ctx: { ...ctx, services, readerAccessIssue: null, threatVisibility: 'per_member' as OpenctiThreatVisibility } });
  });

export type TenantProcedure = ReturnType<typeof createTenantProcedure>;

/** For the surface reachable before a tenant is picked: tenants, the acting user, platform groups/roles/capabilities. */
export const createPlatformProcedure = (services: ReturnType<typeof instantiateServices>) =>
  authenticatedProcedure.use(({ ctx, next }) => next({ ctx: { ...ctx, services } }));

export type PlatformProcedure = ReturnType<typeof createPlatformProcedure>;

/**
 * For every procedure that reads or writes the platform group/role tables, other than the caller's
 * own capability checks: the policy layer (`platformSecurityPolicy`) is the floor that no endpoint
 * can forget, but on its own it lets `update`/`delete` fail as a silent 0-row no-op and leaves
 * every read open to any authenticated caller. This middleware is what turns an uncapable call
 * into an explicit `FORBIDDEN`, reads included.
 *
 * A `client` origin becomes a `platform` one: `views.users` would narrow it to the members of the
 * `x-tenant-id` tenant, a header the front sends on the platform scope of a tenant's Security section.
 */
export const createPlatformSecurityProcedure = (services: ReturnType<typeof instantiateServices>) =>
  createPlatformProcedure(services).use(async ({ ctx, next }) => {
    const origin = ctx.origin.type === 'client' ? { type: 'platform' as const, userId: ctx.origin.userId } : ctx.origin;
    const hasManageUsers = await services.withOrigin(origin).platformCapabilities
      .hasPlatformCapability(PlatformCapability_ManageUsers);
    if (!hasManageUsers) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'The MANAGE_USERS platform capability is required' });
    }
    return next({ ctx: { ...ctx, origin, tenantId: undefined } });
  });

export type PlatformSecurityProcedure = ReturnType<typeof createPlatformSecurityProcedure>;

/**
 * `groups`, `roles`, `members`, `serviceAccounts`, `crqIndicatorSettings`, `threatRelevanceSettings`,
 * the mutations of `cwe` and the dependency rule procedures of `assetDependencies`, whose manual
 * link procedures stay on the tenant procedure. Their policies never tell the caller it was
 * refused: an uncapable update or delete affects no row, an insert fails as an opaque server error, and
 * `manageSecurityPolicy` answers a read with an empty result. The two settings tables have no read
 * rule at all, since the engine reads them under any member's origin, so this middleware alone
 * closes their reads. It sits on the base procedure, so it answers `FORBIDDEN` before any input
 * is validated.
 */
export const createTenantSecurityProcedure = (services: ReturnType<typeof instantiateServices>, db: DrizzleDB) =>
  createTenantProcedure(services, db).use(async ({ ctx, next }) => {
    const hasManageSecurity = await services.withOrigin(ctx.origin).capabilities.hasManageSecurity();
    if (!hasManageSecurity) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'The MANAGE_SECURITY capability is required' });
    }
    return next({ ctx });
  });

export type TenantSecurityProcedure = ReturnType<typeof createTenantSecurityProcedure>;

export const appRouter = (
  { publicProcedure }: { publicProcedure: PublicProcedure },
  db: DrizzleDB,
  checkDbConnection: () => boolean = () => true,
  telemetry: ActivityHooks = {},
  procedureManifest: () => ServedProcedureManifest | null = () => null,
  readUsageTelemetryStatus?: () => Promise<UsageTelemetryStatus>,
) => {
  const services = instantiateServices(db);
  const authProcedure = createTenantProcedure(services, db);
  const platformProcedure = createPlatformProcedure(services);
  const platformSecurityProcedure = createPlatformSecurityProcedure(services);
  const tenantSecurityProcedure = createTenantSecurityProcedure(services, db);

  return router({
    health: publicProcedure.meta({ reads: [] }).query(() => ({
      status: checkDbConnection() ? 'ok' : 'error',
      timestamp: new Date().toISOString(),
      version: platformVersion(),
      // What an integration may call on this instance; XTM One answers "not supported" without it.
      features: { pushedEvidence: true },
    })),
    // Read by an integration that calls procedures by name (XTM One): what this instance serves and
    // the input each accepts, which only the running code knows.
    procedureManifest: authenticatedProcedure.meta({ reads: [] }).query(() => {
      const manifest = procedureManifest();
      if (manifest === null) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'The procedure manifest is not available yet' });
      }
      return manifest;
    }),
    users: usersRouter(platformProcedure, platformSecurityProcedure),
    tenants: tenantsRouter(platformProcedure, authProcedure),
    platformCapabilities: platformCapabilitiesRouter(platformProcedure, platformSecurityProcedure),
    businessValueCategories: businessValueCategoriesRouter(authProcedure),
    platformGroups: platformGroupsRouter(platformSecurityProcedure),
    platformRoles: platformRolesRouter(platformSecurityProcedure),
    groups: groupsRouter(tenantSecurityProcedure),
    markingDefinitions: markingDefinitionsRouter(authProcedure, tenantSecurityProcedure),
    roles: rolesRouter(tenantSecurityProcedure),
    capabilities: capabilitiesRouter(authProcedure),
    organizations: organizationsRouter(authProcedure),
    onboardingWizard: onboardingWizardRouter(authProcedure),
    members: membersRouter(tenantSecurityProcedure, db),
    platformMembers: platformMembersRouter(platformSecurityProcedure, db),
    jobs: jobsRouter(authProcedure),
    notifications: notificationsRouter(platformProcedure),
    sectors: sectorsRouter(authProcedure),
    countries: countriesRouter(authProcedure),
    attackOutcomes: attackOutcomesRouter(authProcedure),
    threats: threatsRouter(authProcedure),
    riskScenarios: riskScenariosRouter(authProcedure, telemetry),
    lossDrivers: lossDriversRouter(authProcedure),
    scenarioLossEstimates: scenarioLossEstimatesRouter(authProcedure, telemetry),
    mitreAttack: mitreAttackRouter(authProcedure),
    controlCapabilities: controlCapabilitiesRouter(authProcedure),
    controlValidation: controlValidationRouter(authProcedure),
    primaryAssets: primaryAssetsRouter(authProcedure),
    supportingAssets: supportingAssetsRouter(authProcedure, tenantSecurityProcedure),
    assetDependencies: assetDependenciesRouter(authProcedure, tenantSecurityProcedure),
    threatRelevanceSettings: threatRelevanceSettingsRouter(tenantSecurityProcedure),
    crqIndicatorSettings: crqIndicatorSettingsRouter(tenantSecurityProcedure),
    crqIndicators: crqIndicatorsRouter(authProcedure, telemetry),
    aleChangeExplain: aleChangeExplainRouter(authProcedure),
    dashboard: dashboardRouter(authProcedure),
    financialProfiles: financialProfilesRouter(authProcedure),
    declaredEstate: declaredEstateRouter(authProcedure),
    findingScore: findingScoreRouter(authProcedure),
    cve: cveRouter(authProcedure),
    globalSearch: globalSearchRouter(authProcedure),
    cwe: cweRouter(authProcedure, tenantSecurityProcedure),
    fileStorage: fileStorageRouter(authProcedure),
    serviceAccounts: serviceAccountsRouter(tenantSecurityProcedure),
    integrations: integrationsRouter(authProcedure),
    connectors: connectorsRouter(authProcedure, telemetry),
    opencti: openctiRouter(authProcedure, db),
    xtm: xtmRouter(authProcedure, db),
    defaultThreats: defaultThreatsRouter(authProcedure),
    drata: drataRouter(authProcedure),
    treatmentPlans: treatmentPlansRouter(authProcedure),
    budgetReviews: budgetReviewsRouter(authProcedure),
    complianceAssessments: complianceAssessmentsRouter(authProcedure),
    suppliers: suppliersRouter(authProcedure, db),
    usageTelemetry: usageTelemetryRouter(protectedProcedure, telemetry, readUsageTelemetryStatus),
  });
};

export type AppRouter = ReturnType<typeof appRouter>;
