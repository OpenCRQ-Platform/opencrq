import { INTERESTED_PARTY_KINDS, InterestedPartyIsOnlyPartyError, InterestedPartyNameTakenError } from '@app/module';
import { z } from 'zod';
import type { TenantProcedure } from '../app-router-router';
import { router } from '../../../trpc';
import { withConflictOn } from '../structured-error-conflict';

const InterestedPartySchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  kind: z.enum(INTERESTED_PARTY_KINDS),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

const InterestedPartyValuesSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().nullable().transform((value) => (value === '' ? null : value)),
  kind: z.enum(INTERESTED_PARTY_KINDS),
});

export const interestedPartiesRouter = (procedure: TenantProcedure) => router({
  createInterestedParty: procedure
    .input(InterestedPartyValuesSchema.extend({ id: z.uuid(), organizationId: z.uuid() }))
    .mutation(({ input, ctx: { services, origin } }) => withConflictOn(InterestedPartyNameTakenError, () =>
      services.withOrigin(origin).interestedParties.createInterestedParty(input))),
  updateInterestedParty: procedure
    .input(InterestedPartyValuesSchema.extend({ id: z.uuid() }))
    .mutation(({ input, ctx: { services, origin } }) => {
      const { id, ...values } = input;
      return withConflictOn(InterestedPartyNameTakenError, () =>
        services.withOrigin(origin).interestedParties.updateInterestedParty(id, values));
    }),
  deleteInterestedParties: procedure
    .input(z.array(z.uuid()).min(1))
    .mutation(({ input, ctx: { services, origin } }) => withConflictOn(InterestedPartyIsOnlyPartyError, () =>
      services.withOrigin(origin).interestedParties.deleteInterestedParties(input))),
  getInterestedParty: procedure
    .input(z.object({ id: z.uuid() }))
    .output(InterestedPartySchema.nullable())
    .query(async ({ input, ctx: { services, origin } }) => await services.withOrigin(origin)
      .interestedParties.getInterestedParty(input.id) ?? null),
  // eslint-disable-next-line app/no-unbounded-list-query -- grows with the parties users name in the risk scope
  getInterestedParties: procedure
    .input(z.object({ organizationId: z.uuid() }))
    .output(z.array(InterestedPartySchema.extend({ requirementCount: z.number().int() })))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin)
      .interestedParties.getInterestedParties(input.organizationId)),
});
