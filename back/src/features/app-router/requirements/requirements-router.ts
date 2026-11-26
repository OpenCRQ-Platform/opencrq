import { RequirementWithoutTargetError } from '@app/module';
import { z } from 'zod';
import type { TenantProcedure } from '../app-router-router';
import { router } from '../../../trpc';
import { withConflictOn } from '../structured-error-conflict';

const NamedRefSchema = z.object({ id: z.uuid(), name: z.string() });

const RequirementSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  protectsConfidentiality: z.boolean(),
  protectsIntegrity: z.boolean(),
  protectsAvailability: z.boolean(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  primaryAssets: z.array(NamedRefSchema),
  businessValueCategories: z.array(NamedRefSchema.extend({ code: z.string() })),
  lossDrivers: z.array(NamedRefSchema),
  interestedParties: z.array(NamedRefSchema),
});

/** A requirement that protects nothing, targets nothing or opens nothing could never be broken, and one owed to nobody is not a requirement. */
const RequirementValuesSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().nullable().transform((value) => (value === '' ? null : value)),
  interestedPartyIds: z.array(z.uuid()).min(1),
  protectsConfidentiality: z.boolean(),
  protectsIntegrity: z.boolean(),
  protectsAvailability: z.boolean(),
  primaryAssetIds: z.array(z.uuid()),
  businessValueCategoryIds: z.array(z.uuid()),
  lossDriverIds: z.array(z.uuid()).min(1),
});

const refineRequirement = (values: z.infer<typeof RequirementValuesSchema>, ctx: z.RefinementCtx) => {
  if (!values.protectsConfidentiality && !values.protectsIntegrity && !values.protectsAvailability) {
    ctx.addIssue({ code: 'custom', message: 'A requirement protects at least one criterion', path: ['protectsAvailability'] });
  }
  if (values.primaryAssetIds.length + values.businessValueCategoryIds.length === 0) {
    ctx.addIssue({ code: 'custom', message: 'A requirement has at least one target', path: ['primaryAssetIds'] });
  }
};

export const requirementsRouter = (procedure: TenantProcedure) => router({
  createRequirement: procedure
    .input(RequirementValuesSchema.extend({ id: z.uuid(), organizationId: z.uuid() }).superRefine(refineRequirement))
    .mutation(async ({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .requirements.createRequirement(input)),
  updateRequirement: procedure
    .input(RequirementValuesSchema.extend({ id: z.uuid() }).superRefine(refineRequirement))
    .mutation(async ({ input, ctx: { services, origin } }) => {
      const { id, ...values } = input;
      return services.withOrigin(origin).requirements.updateRequirement(id, values);
    }),
  /** Changes only what a requirement targets or who it is owed to, so a page managing one of them never rewrites the other values. */
  updateRequirementLinks: procedure
    .input(z.object({
      id: z.uuid(),
      targets: z.object({ primaryAssetIds: z.array(z.uuid()), businessValueCategoryIds: z.array(z.uuid()) })
        .refine((targets) => targets.primaryAssetIds.length + targets.businessValueCategoryIds.length > 0, 'A requirement has at least one target')
        .optional(),
      interestedPartyIds: z.array(z.uuid()).min(1).optional(),
    }))
    .mutation(async ({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .requirements.updateRequirement(input.id, { ...input.targets, interestedPartyIds: input.interestedPartyIds })),
  linkPrimaryAsset: procedure
    .input(z.object({ primaryAssetId: z.uuid(), requirementIds: z.array(z.uuid()).min(1) }))
    .mutation(async ({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .requirements.linkPrimaryAsset(input.primaryAssetId, input.requirementIds)),
  unlinkPrimaryAsset: procedure
    .input(z.object({ primaryAssetId: z.uuid(), requirementId: z.uuid() }))
    .mutation(async ({ input, ctx: { services, origin } }) => withConflictOn(RequirementWithoutTargetError, async () => services.withOrigin(origin)
      .requirements.unlinkPrimaryAsset(input.primaryAssetId, input.requirementId))),
  deleteRequirements: procedure
    .input(z.array(z.uuid()))
    .mutation(async ({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .requirements.deleteRequirements(input)),
  getRequirement: procedure
    .input(z.object({ id: z.uuid() }))
    .output(RequirementSchema.nullable())
    .query(async ({ input, ctx: { services, origin } }) => await services.withOrigin(origin)
      .requirements.getRequirement(input.id) ?? null),
  // eslint-disable-next-line app/no-unbounded-list-query -- grows with the requirements users write in the risk scope
  getRequirements: procedure
    .input(z.object({ organizationId: z.uuid() }))
    .output(z.array(RequirementSchema))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .requirements.getRequirements(input.organizationId)),
  // bounded-by: the requirements of the scenario's risk scope
  getBrokenRequirements: procedure
    .input(z.object({ riskScenarioId: z.uuid() }))
    .output(z.array(z.object({
      id: z.uuid(),
      name: z.string(),
      interestedParties: z.array(NamedRefSchema),
      lossDrivers: z.array(NamedRefSchema),
    })))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .requirements.getBrokenRequirements(input.riskScenarioId)),
  // bounded-by: the requirements of one risk scope, each with the scenarios of that scope
  getBrokenRequirementsInScope: procedure
    .input(z.object({ organizationId: z.uuid() }))
    .output(z.array(z.object({
      requirementId: z.uuid(),
      riskScenarios: z.array(NamedRefSchema),
    })))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .requirements.getBrokenRequirementsInScope(input.organizationId)),
  // bounded-by: the risk scenarios of one risk scope
  getScenarioGraphInScope: procedure
    .input(z.object({ organizationId: z.uuid() }))
    .output(z.array(z.object({
      id: z.uuid(),
      name: z.string(),
      attackOutcome: NamedRefSchema,
      reachedCriteria: z.array(z.enum(['confidentiality', 'integrity', 'availability'])),
      primaryAssetIds: z.array(z.uuid()),
      brokenRequirementIds: z.array(z.uuid()),
      annualLoss: z.number().nullable(),
    })))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .requirements.getScenarioGraphInScope(input.organizationId)),
});
