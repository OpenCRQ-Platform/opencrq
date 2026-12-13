import { StructuredError } from '@app/utils';
import { uuidv7 } from 'uuidv7';
import { isUniqueViolationOf } from '../../db/pg-errors';
import { defineService } from '../../registry';
import { requireTenantId } from '../../security';
import { serviceAccountTokensService } from '../service-account-tokens/service';
import { serviceAccountsService } from '../service-accounts/service';
import { FINDING_SOURCE_TYPE_PATTERN, RESERVED_FINDING_SOURCE_TYPES } from '../supporting-assets/constants';
import { findingSourcesRepository } from './repository';

const SOURCE_TYPE_UNIQUE = 'finding_source_registrations_source_uq';

/** A source type no outside source may take: one of the platform's own, malformed, or already registered in the tenant. */
export class FindingSourceTypeRefusedError extends StructuredError {
  override readonly name: string = 'FindingSourceTypeRefusedError';

  constructor(reason: 'reserved' | 'malformed' | 'taken') {
    super('This source type cannot be registered', { data: { reason } });
  }
}

export class FindingSourceNotFoundError extends StructuredError {
  override readonly name: string = 'FindingSourceNotFoundError';

  constructor() {
    super('This finding source does not exist', { data: {} });
  }
}

export const findingSourcesService = defineService('findingSources', findingSourcesRepository)
  .dependsOn(() => [serviceAccountsService, serviceAccountTokensService])
  .implement({
    listOutsideSources: ({ repo }) => repo.findOutsideSources(),

    /** The outside source an account calls as, undefined for an account that carries none. */
    findOutsideSourceByAccount: ({ repo }, serviceAccountId: string) => repo.findOutsideSourceByAccount(serviceAccountId),

    /**
     * Registers an outside source with the service account it alone calls as, and returns that
     * account's first token, which is shown once and never stored in clear. The token opens the
     * observations endpoint and no other route, and does not expire: it is rotated or revoked from
     * the service accounts page.
     */
    registerOutsideSource: async ({ atomic, eventOrigin }, input: { sourceType: string, closesItself: boolean }) => {
      const tenantId = requireTenantId(eventOrigin);
      if (!FINDING_SOURCE_TYPE_PATTERN.test(input.sourceType)) {
        throw new FindingSourceTypeRefusedError('malformed');
      }
      if (RESERVED_FINDING_SOURCE_TYPES.includes(input.sourceType)) {
        throw new FindingSourceTypeRefusedError('reserved');
      }
      return atomic(async ({ repo, deps }) => {
        const id = uuidv7();
        const serviceAccountId = uuidv7();
        await deps.serviceAccounts.createServiceAccount({
          id: serviceAccountId,
          name: `Finding source ${input.sourceType}`,
          description: `Posts the observations of the outside source ${input.sourceType}.`,
        });
        try {
          await repo.insertOutsideSource({ id, tenantId, source: input.sourceType, closesItself: input.closesItself, serviceAccountId });
        } catch (error) {
          if (isUniqueViolationOf(error, SOURCE_TYPE_UNIQUE)) {
            throw new FindingSourceTypeRefusedError('taken');
          }
          throw error;
        }
        const { plainToken } = await deps.serviceAccountTokens.generateToken({ serviceAccountId, name: input.sourceType, expiresAt: null, scope: 'observations' });
        return { id, serviceAccountId, plainToken };
      });
    },

    /**
     * Removes an outside source: its account's tokens are revoked and the account disabled, and its
     * observations stay, still attributed to its source type.
     */
    deleteOutsideSource: async ({ atomic }, id: string) => atomic(async ({ repo, deps }) => {
      const source = await repo.findOutsideSourceById(id);
      if (source === undefined) {
        throw new FindingSourceNotFoundError();
      }
      await repo.deleteOutsideSource(id);
      if (source.serviceAccountId !== null) {
        await deps.serviceAccountTokens.revokeAccountTokens(source.serviceAccountId);
        await deps.serviceAccounts.updateServiceAccount(source.serviceAccountId, { active: false });
      }
    }),
  });
