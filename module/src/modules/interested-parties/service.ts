import { newError, StructuredError } from '@app/utils';
import type { InterestedPartyKind } from './constants';
import { isUniqueViolationOf } from '../../db/pg-errors';
import { defineService } from '../../registry';
import { requireTenantId } from '../../security';
import { interestedPartiesRepository } from './repository';
import { INTERESTED_PARTY_NAME_UNIQUE } from './schema';

export interface InterestedPartyWriteValues {
  name: string,
  description: string | null,
  kind: InterestedPartyKind,
}

/** Two parties of one risk scope whose names differ only by case or accents are taken for the same. */
export class InterestedPartyNameTakenError extends StructuredError {
  override readonly name: string = 'InterestedPartyNameTakenError';
  override readonly reason = 'INTERESTED_PARTY_NAME_TAKEN';

  constructor() {
    super('This interested party name is already taken in the risk scope', { data: {} });
  }
}

/** Deleting these parties would leave a requirement with none, which a requirement never has. */
export class InterestedPartyIsOnlyPartyError extends StructuredError {
  override readonly name: string = 'InterestedPartyIsOnlyPartyError';
  override readonly reason = 'INTERESTED_PARTY_IS_ONLY_PARTY';

  constructor(readonly requirementCount: number) {
    super('This interested party is the only one of a requirement', { data: { requirementCount } });
  }
}

const withNameFree = async <T>(write: () => Promise<T>): Promise<T> => {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolationOf(error, INTERESTED_PARTY_NAME_UNIQUE)) {
      throw new InterestedPartyNameTakenError();
    }
    throw error;
  }
};

export const interestedPartiesService = defineService(
  'interestedParties',
  interestedPartiesRepository,
).implement({
  createInterestedParty: async ({ atomic, eventOrigin }, values: InterestedPartyWriteValues & { id: string, organizationId: string }) => {
    const tenantId = requireTenantId(eventOrigin);
    await withNameFree(() => atomic(async ({ repo }) => {
      await repo.validateOrganization(values.organizationId);
      await repo.insertInterestedParty({ ...values, tenantId });
    }));
  },

  updateInterestedParty: async ({ atomic }, id: string, values: Partial<InterestedPartyWriteValues>) => {
    await withNameFree(() => atomic(async ({ repo }) => {
      if (!await repo.findInterestedPartyById(id)) {
        throw newError('Access Denied');
      }
      if (Object.keys(values).length > 0) {
        await repo.updateInterestedParty(id, values);
      }
    }));
  },

  /** Refused as a whole when one of the parties is the last one of a requirement. */
  deleteInterestedParties: async ({ atomic }, ids: Array<string>) => {
    await atomic(async ({ repo }) => {
      const deleted = new Set(ids);
      const links = await repo.findLinksOfRequirementsNaming(ids);
      const remaining = new Map<string, boolean>();
      for (const link of links) {
        remaining.set(link.requirementId, (remaining.get(link.requirementId) ?? false) || !deleted.has(link.interestedPartyId));
      }
      const orphaned = [...remaining.values()].filter((kept) => !kept).length;
      if (orphaned > 0) {
        throw new InterestedPartyIsOnlyPartyError(orphaned);
      }
      await repo.deleteInterestedParties(ids);
    });
  },

  getInterestedParty: async ({ repo }, id: string) => await repo.findInterestedPartyById(id),

  getInterestedParties: async ({ repo }, organizationId: string) => {
    const [parties, counts] = await Promise.all([
      repo.findInterestedParties(organizationId),
      repo.countRequirementsPerParty(organizationId),
    ]);
    const countById = new Map(counts.map((row) => [row.interestedPartyId, row.requirementCount]));
    return parties.map((party) => ({ ...party, requirementCount: countById.get(party.id) ?? 0 }));
  },
});
