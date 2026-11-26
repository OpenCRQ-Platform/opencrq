import { count, eq, inArray, sql } from 'drizzle-orm';
import { newError } from '@app/utils';
import type { SecuredSchema } from '../../security';
import { orderByFolded } from '../../db/fold-text';
import { defineRepository } from '../../registry';
import { interestedParties } from './schema';

export type InterestedPartyUpdate = Partial<Pick<typeof interestedParties.$inferInsert, 'name' | 'description' | 'kind'>>;

const partySelection = (views: SecuredSchema) => ({
  id: views.interestedParties.id,
  organizationId: views.interestedParties.organizationId,
  name: views.interestedParties.name,
  description: views.interestedParties.description,
  kind: views.interestedParties.kind,
  createdAt: views.interestedParties.createdAt,
  updatedAt: views.interestedParties.updatedAt,
});

export const interestedPartiesRepository = defineRepository({
  insertInterestedParty: ({ db }, values: typeof interestedParties.$inferInsert) =>
    db.insert(interestedParties).values([values]),

  updateInterestedParty: ({ db }, id: string, values: InterestedPartyUpdate) => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
    const updatedAt = sql`now()` as unknown as Date;
    return db.update(interestedParties).set({ ...values, updatedAt }).where(eq(interestedParties.id, id));
  },

  deleteInterestedParties: ({ db }, ids: Array<string>) =>
    db.delete(interestedParties).where(inArray(interestedParties.id, ids)),

  findInterestedParties: ({ db, views }, organizationId: string) =>
    db.select(partySelection(views))
      .from(views.interestedParties)
      .where(eq(views.interestedParties.organizationId, organizationId))
      .orderBy(...orderByFolded(views.interestedParties.nameFolded, views.interestedParties.name, false)),

  findInterestedPartyById: ({ db, views }, id: string) =>
    db.select(partySelection(views))
      .from(views.interestedParties)
      .where(eq(views.interestedParties.id, id))
      .limit(1)
      .then((rows) => rows.at(0)),

  findInterestedPartiesByIds: ({ db, views }, ids: Array<string>) =>
    db.select({ id: views.interestedParties.id, name: views.interestedParties.name })
      .from(views.interestedParties)
      .where(inArray(views.interestedParties.id, ids)),

  /** How many requirements each party is linked to. A party with no requirement has no row. */
  countRequirementsPerParty: ({ db, views }, organizationId: string) =>
    db.select({
      interestedPartyId: views.requirementInterestedParties.interestedPartyId,
      requirementCount: count(),
    })
      .from(views.requirementInterestedParties)
      .innerJoin(views.interestedParties, eq(views.interestedParties.id, views.requirementInterestedParties.interestedPartyId))
      .where(eq(views.interestedParties.organizationId, organizationId))
      .groupBy(views.requirementInterestedParties.interestedPartyId),

  /** Every link of the requirements that name at least one of the parties. */
  findLinksOfRequirementsNaming: ({ db, views }, interestedPartyIds: Array<string>) => {
    const requirementIds = db.select({ id: views.requirementInterestedParties.requirementId })
      .from(views.requirementInterestedParties)
      .where(inArray(views.requirementInterestedParties.interestedPartyId, interestedPartyIds));
    return db.select({
      requirementId: views.requirementInterestedParties.requirementId,
      interestedPartyId: views.requirementInterestedParties.interestedPartyId,
    })
      .from(views.requirementInterestedParties)
      .where(inArray(views.requirementInterestedParties.requirementId, requirementIds));
  },

  validateOrganization: async ({ db, views }, organizationId: string) => {
    const found = await db.select({ id: views.organizations.id })
      .from(views.organizations)
      .where(eq(views.organizations.id, organizationId))
      .limit(1);
    if (found.length === 0) {
      throw newError('Access Denied');
    }
  },
});
