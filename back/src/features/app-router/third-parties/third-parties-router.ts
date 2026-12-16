import {
  ASSET_CATEGORY_VALUES,
  InvalidThirdPartyDomainError,
  requireTenantId,
  SUPPORT_TO_PRIMARY_LINK_ROLES,
  THIRD_PARTY_DESCRIPTION_MAX_LENGTH,
  THIRD_PARTY_DOMAIN_INPUT_MAX_LENGTH,
  THIRD_PARTY_DOMAINS_MAX_COUNT,
  THIRD_PARTY_NAME_MAX_LENGTH,
  THIRD_PARTY_RELATIONSHIPS,
  THIRD_PARTY_SEARCH_MAX_LENGTH,
  ThirdPartyEndpointNotFromOpenaevError,
  UnknownThreatIntelOrganizationError,
} from '@app/module';
import type { DrizzleDB } from '@app/module';
import { z } from 'zod';
import type { TenantProcedure } from '../app-router-router';
import { config } from '../../../config';
import { router } from '../../../trpc';
import { withBadRequestOn } from '../structured-error-conflict';
import { getXtmOneSettings } from '../../xtm-one/xtm-one-config';
import { readerAuthorization, xtmOneReaderHeaders } from '../xtm/xtm-router';
import { READER_ACCESS_ISSUES } from '../xtm/reader-access-issue';
import { readThirdPartyReports } from './opencti-reports';
import { readThirdPartyCtemCases } from './xtm-one-cases';

const STIX_ID_MAX_LENGTH = 256;

const ThirdPartySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  relationship: z.enum(THIRD_PARTY_RELATIONSHIPS),
  domains: z.array(z.string()),
  openctiOrganizationStixId: z.string().nullable(),
  organizationName: z.string().nullable(),
});

const EndpointSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  derivedName: z.string().nullable(),
  categoryId: z.enum(ASSET_CATEGORY_VALUES),
});

const thirdPartyFields = {
  name: z.string().trim().min(1).max(THIRD_PARTY_NAME_MAX_LENGTH),
  description: z.string().max(THIRD_PARTY_DESCRIPTION_MAX_LENGTH).nullable(),
  relationship: z.enum(THIRD_PARTY_RELATIONSHIPS),
  domains: z.array(z.string().max(THIRD_PARTY_DOMAIN_INPUT_MAX_LENGTH)).max(THIRD_PARTY_DOMAINS_MAX_COUNT),
  openctiOrganizationStixId: z.string().trim().min(1).max(STIX_ID_MAX_LENGTH).nullable(),
};

export const thirdPartiesRouter = (procedure: TenantProcedure, db: DrizzleDB) => router({
  createThirdParty: procedure
    .input(z.object({ id: z.uuid(), ...thirdPartyFields }))
    .mutation(async ({ input, ctx: { services, origin } }) => withBadRequestOn(
      UnknownThreatIntelOrganizationError,
      async () => withBadRequestOn(InvalidThirdPartyDomainError, async () => services.withOrigin(origin).thirdParties.createThirdParty(input)),
    )),
  updateThirdParty: procedure
    .input(z.object({ id: z.uuid() }).extend(z.object(thirdPartyFields).partial().shape))
    .mutation(async ({ input: { id, ...values }, ctx: { services, origin } }) => withBadRequestOn(
      UnknownThreatIntelOrganizationError,
      async () => withBadRequestOn(InvalidThirdPartyDomainError, async () => services.withOrigin(origin).thirdParties.updateThirdParty(id, values)),
    )),
  deleteThirdParties: procedure
    .input(z.array(z.uuid()))
    .mutation(async ({ input, ctx: { services, origin } }) => services.withOrigin(origin).thirdParties.deleteThirdParties(input)),
  // bounded-by: the third parties users create in the tenant
  getThirdParties: procedure
    .output(z.array(ThirdPartySchema.extend({ endpointCount: z.number().int() })))
    .query(({ ctx: { services, origin } }) => services.withOrigin(origin).thirdParties.getThirdParties()),
  getThirdParty: procedure
    .input(z.object({ id: z.uuid() }))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).thirdParties.getThirdParty(input.id)),
  // bounded-by: the endpoints users pick for one third party
  getThirdPartyEndpoints: procedure
    .input(z.object({ thirdPartyId: z.uuid() }))
    .output(z.array(EndpointSchema.extend({
      dataLinks: z.array(z.object({
        primaryAssetId: z.uuid(),
        primaryAssetName: z.string(),
        sensitivityLifetimeYears: z.number().int().nullable(),
        organizationId: z.uuid(),
        organizationName: z.string(),
        roles: z.array(z.enum(SUPPORT_TO_PRIMARY_LINK_ROLES)),
      })),
    })))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).thirdParties.getThirdPartyEndpoints(input.thirdPartyId)),
  setThirdPartyEndpoints: procedure
    .input(z.object({ thirdPartyId: z.uuid(), supportingAssetIds: z.array(z.uuid()) }))
    .mutation(async ({ input, ctx: { services, origin } }) => withBadRequestOn(
      ThirdPartyEndpointNotFromOpenaevError,
      async () => services.withOrigin(origin).thirdParties.setThirdPartyEndpoints(input.thirdPartyId, input.supportingAssetIds),
    )),
  // bounded-by: THIRD_PARTY_SEARCH_LIMIT
  searchEndpointCandidates: procedure
    .input(z.object({ search: z.string().max(THIRD_PARTY_SEARCH_MAX_LENGTH).nullable() }))
    .output(z.array(EndpointSchema))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).thirdParties.searchEndpointCandidates(input.search)),
  // bounded-by: THIRD_PARTY_SEARCH_LIMIT
  searchThreatIntelOrganizations: procedure
    .input(z.object({ search: z.string().max(THIRD_PARTY_SEARCH_MAX_LENGTH) }))
    .output(z.array(z.object({ stixId: z.string(), name: z.string() })))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).thirdParties.searchThreatIntelOrganizations(input.search)),
  getThirdPartyCompromiseSignal: procedure
    .input(z.object({ thirdPartyId: z.uuid() }))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).thirdParties.getThirdPartyCompromiseSignal(input.thirdPartyId)),
  // bounded-by: the targets relationships naming one organization
  getThirdPartyTargetingThreats: procedure
    .input(z.object({ thirdPartyId: z.uuid() }))
    .output(z.array(z.object({
      relationshipStixId: z.string(),
      threatStixId: z.string().nullable(),
      threatId: z.uuid().nullable(),
      threatName: z.string().nullable(),
      threatType: z.string().nullable(),
      startAt: z.string().nullable(),
      authorName: z.string().nullable(),
    })))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).thirdParties.getThirdPartyTargetingThreats(input.thirdPartyId)),
  // bounded-by: THIRD_PARTY_REPORTS_LIMIT
  getThirdPartyReports: procedure
    // OpenCTI's answer, which no table write here moves.
    .meta({ reads: [] })
    .input(z.object({ thirdPartyId: z.uuid() }))
    .output(z.discriminatedUnion('available', [
      z.object({
        available: z.literal(true),
        reports: z.array(z.object({
          stixId: z.string(),
          title: z.string(),
          publishedAt: z.string().nullable(),
          authorName: z.string().nullable(),
          citedThreats: z.array(z.object({ stixId: z.string(), name: z.string() })),
        })),
        truncated: z.boolean(),
      }),
      z.object({ available: z.literal(false), issue: z.enum(READER_ACCESS_ISSUES) }),
    ]))
    .query(async ({ input, ctx: { services, origin, user } }) => {
      const tenantId = requireTenantId(origin);
      const thirdParty = await services.withOrigin(origin).thirdParties.getThirdParty(input.thirdPartyId);
      const organizationStixId = thirdParty?.openctiOrganizationStixId ?? null;
      if (organizationStixId === null) {
        return { available: true as const, reports: [], truncated: false };
      }
      // As the reader, whatever the tenant's threat visibility: a report is read for them alone.
      return readThirdPartyReports(config().connectors?.opencti?.[tenantId], readerAuthorization(db, user), organizationStixId);
    }),
  // bounded-by: the third party's endpoints, one XTM One read per distinct name
  getThirdPartyCtemCases: procedure
    // XTM One's answer, which no table write here moves.
    .meta({ reads: [] })
    .input(z.object({ thirdPartyId: z.uuid() }))
    .output(z.discriminatedUnion('available', [
      z.object({
        available: z.literal(true),
        cases: z.array(z.object({
          id: z.string(),
          title: z.string(),
          state: z.string(),
          priority: z.string().nullable(),
          ownerName: z.string().nullable(),
          openedAt: z.string().nullable(),
          url: z.string(),
          endpointIds: z.array(z.uuid()),
        })),
        truncated: z.boolean(),
      }),
      z.object({ available: z.literal(false) }),
    ]))
    .query(async ({ input, ctx: { services, origin, user } }) => {
      requireTenantId(origin);
      const scoped = services.withOrigin(origin).thirdParties;
      const endpoints = (await scoped.getThirdPartyEndpoints(input.thirdPartyId)).map((endpoint) => ({
        id: endpoint.id,
        names: [...new Set([endpoint.name, endpoint.derivedName].flatMap((name) => (name === null || name.trim() === '' ? [] : [name])))],
      }));
      if (endpoints.every((endpoint) => endpoint.names.length === 0)) {
        return { available: true as const, cases: [], truncated: false };
      }
      // As the reader: XTM One shows each person their own cases.
      const read = await readThirdPartyCtemCases(getXtmOneSettings()?.url ?? null, xtmOneReaderHeaders(db, user), endpoints);
      if (!read.available) {
        return read;
      }
      const owners = await scoped.getMemberNamesByXtmSubjects(read.cases.flatMap((found) => (found.ownerUserId === null ? [] : [found.ownerUserId])));
      return {
        ...read,
        cases: read.cases.map(({ ownerUserId, ...found }) => ({ ...found, ownerName: ownerUserId === null ? null : owners[ownerUserId] ?? null })),
      };
    }),
});
