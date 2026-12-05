import {
  ASSET_CATEGORY_VALUES,
  SUPPLIER_DESCRIPTION_MAX_LENGTH,
  SUPPLIER_NAME_MAX_LENGTH,
  SUPPLIER_SEARCH_MAX_LENGTH,
  SupplierEndpointNotFromOpenaevError,
  SUPPORT_TO_PRIMARY_LINK_ROLES,
  UnknownThreatIntelOrganizationError,
} from '@app/module';
import { z } from 'zod';
import type { TenantProcedure } from '../app-router-router';
import { router } from '../../../trpc';
import { withBadRequestOn } from '../structured-error-conflict';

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

export const suppliersRouter = (procedure: TenantProcedure) => router({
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
});
