import {
  ASSET_CATEGORY_VALUES,
  requireTenantId,
  SUPPLIER_DESCRIPTION_MAX_LENGTH,
  SUPPLIER_NAME_MAX_LENGTH,
  SUPPLIER_SEARCH_MAX_LENGTH,
  SupplierEndpointNotFromOpenaevError,
  SUPPORT_TO_PRIMARY_LINK_ROLES,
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
import { readSupplierReports } from './opencti-reports';
import { readSupplierCtemCases } from './xtm-one-cases';

const STIX_ID_MAX_LENGTH = 256;

const SupplierSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  openctiOrganizationStixId: z.string().nullable(),
  organizationName: z.string().nullable(),
});

const EndpointSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  derivedName: z.string().nullable(),
  categoryId: z.enum(ASSET_CATEGORY_VALUES),
});

const supplierFields = {
  name: z.string().trim().min(1).max(SUPPLIER_NAME_MAX_LENGTH),
  description: z.string().max(SUPPLIER_DESCRIPTION_MAX_LENGTH).nullable(),
  openctiOrganizationStixId: z.string().trim().min(1).max(STIX_ID_MAX_LENGTH).nullable(),
};

export const suppliersRouter = (procedure: TenantProcedure, db: DrizzleDB) => router({
  createSupplier: procedure
    .input(z.object({ id: z.uuid(), ...supplierFields }))
    .mutation(async ({ input, ctx: { services, origin } }) => withBadRequestOn(
      UnknownThreatIntelOrganizationError,
      async () => services.withOrigin(origin).suppliers.createSupplier(input),
    )),
  updateSupplier: procedure
    .input(z.object({ id: z.uuid() }).extend(z.object(supplierFields).partial().shape))
    .mutation(async ({ input: { id, ...values }, ctx: { services, origin } }) => withBadRequestOn(
      UnknownThreatIntelOrganizationError,
      async () => services.withOrigin(origin).suppliers.updateSupplier(id, values),
    )),
  deleteSuppliers: procedure
    .input(z.array(z.uuid()))
    .mutation(async ({ input, ctx: { services, origin } }) => services.withOrigin(origin).suppliers.deleteSuppliers(input)),
  // bounded-by: the suppliers users create in the tenant
  getSuppliers: procedure
    .output(z.array(SupplierSchema.extend({ endpointCount: z.number().int() })))
    .query(({ ctx: { services, origin } }) => services.withOrigin(origin).suppliers.getSuppliers()),
  getSupplier: procedure
    .input(z.object({ id: z.uuid() }))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).suppliers.getSupplier(input.id)),
  // bounded-by: the endpoints users pick for one supplier
  getSupplierEndpoints: procedure
    .input(z.object({ supplierId: z.uuid() }))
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
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).suppliers.getSupplierEndpoints(input.supplierId)),
  setSupplierEndpoints: procedure
    .input(z.object({ supplierId: z.uuid(), supportingAssetIds: z.array(z.uuid()) }))
    .mutation(async ({ input, ctx: { services, origin } }) => withBadRequestOn(
      SupplierEndpointNotFromOpenaevError,
      async () => services.withOrigin(origin).suppliers.setSupplierEndpoints(input.supplierId, input.supportingAssetIds),
    )),
  // bounded-by: SUPPLIER_SEARCH_LIMIT
  searchEndpointCandidates: procedure
    .input(z.object({ search: z.string().max(SUPPLIER_SEARCH_MAX_LENGTH).nullable() }))
    .output(z.array(EndpointSchema))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).suppliers.searchEndpointCandidates(input.search)),
  // bounded-by: SUPPLIER_SEARCH_LIMIT
  searchThreatIntelOrganizations: procedure
    .input(z.object({ search: z.string().max(SUPPLIER_SEARCH_MAX_LENGTH) }))
    .output(z.array(z.object({ stixId: z.string(), name: z.string() })))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).suppliers.searchThreatIntelOrganizations(input.search)),
  getSupplierCompromiseSignal: procedure
    .input(z.object({ supplierId: z.uuid() }))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).suppliers.getSupplierCompromiseSignal(input.supplierId)),
  // bounded-by: the targets relationships naming one organization
  getSupplierTargetingThreats: procedure
    .input(z.object({ supplierId: z.uuid() }))
    .output(z.array(z.object({
      relationshipStixId: z.string(),
      threatStixId: z.string().nullable(),
      threatId: z.uuid().nullable(),
      threatName: z.string().nullable(),
      threatType: z.string().nullable(),
      startAt: z.string().nullable(),
      authorName: z.string().nullable(),
    })))
    .query(({ input, ctx: { services, origin } }) => services.withOrigin(origin).suppliers.getSupplierTargetingThreats(input.supplierId)),
  // bounded-by: SUPPLIER_REPORTS_LIMIT
  getSupplierReports: procedure
    // OpenCTI's answer, which no table write here moves.
    .meta({ reads: [] })
    .input(z.object({ supplierId: z.uuid() }))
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
      z.object({ available: z.literal(false) }),
    ]))
    .query(async ({ input, ctx: { services, origin, user } }) => {
      const tenantId = requireTenantId(origin);
      const supplier = await services.withOrigin(origin).suppliers.getSupplier(input.supplierId);
      const organizationStixId = supplier?.openctiOrganizationStixId ?? null;
      if (organizationStixId === null) {
        return { available: true as const, reports: [], truncated: false };
      }
      // As the reader, whatever the tenant's threat visibility: a report is read for them alone.
      return readSupplierReports(config().connectors?.opencti?.[tenantId], readerAuthorization(db, user), organizationStixId);
    }),
  // bounded-by: the supplier's endpoints, one XTM One read per distinct name
  getSupplierCtemCases: procedure
    // XTM One's answer, which no table write here moves.
    .meta({ reads: [] })
    .input(z.object({ supplierId: z.uuid() }))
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
      const scoped = services.withOrigin(origin).suppliers;
      const endpoints = (await scoped.getSupplierEndpoints(input.supplierId)).map((endpoint) => ({
        id: endpoint.id,
        names: [...new Set([endpoint.name, endpoint.derivedName].flatMap((name) => (name === null || name.trim() === '' ? [] : [name])))],
      }));
      if (endpoints.every((endpoint) => endpoint.names.length === 0)) {
        return { available: true as const, cases: [], truncated: false };
      }
      // As the reader: XTM One shows each person their own cases.
      const read = await readSupplierCtemCases(getXtmOneSettings()?.url ?? null, xtmOneReaderHeaders(db, user), endpoints);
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
