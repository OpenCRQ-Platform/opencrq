import { z } from 'zod';

export interface MatchWithRouteId {
  routeId: string,
  params: Record<string, unknown>,
}

const PLATFORM_ROUTE_IDS = ['/_auth/platform'];

/**
 * Whether a leaf route sits on the tenant-less platform surface. The platform scope of a tenant's
 * Security section is not on it: that page lives in the tenant's shell and keeps its tenant, which
 * the platform procedures ignore. Route ids are hierarchical, so the leaf alone reflects every ancestor.
 */
export const isPlatformScope = (routeId: string | undefined): boolean =>
  routeId !== undefined && PLATFORM_ROUTE_IDS.some((id) => routeId === id || routeId.startsWith(`${id}/`));

/**
 * Whether a first path segment reads as a damaged tenant id rather than a mistyped page: it starts
 * with the eight hex digits of a uuid's first group, which a short number (`/404`) does not. An id
 * cut inside that group reads as a mistyped page.
 */
export const looksLikeTenantId = (segment: string): boolean => /^[\da-f]{8}(-[\da-f-]*)?$/i.test(segment);

/**
 * The tenant the address names. The segment holds whatever was typed, and one that is not a tenant
 * id names none: sent as `x-tenant-id`, a control character would make `fetch` refuse every request.
 */
export const getTenantIdFromMatches = (matches: ReadonlyArray<MatchWithRouteId>): string | null => {
  const tenantId = matches.at(-1)?.params.tenantId;
  return typeof tenantId === 'string' && z.uuid().safeParse(tenantId).success ? tenantId : null;
};
