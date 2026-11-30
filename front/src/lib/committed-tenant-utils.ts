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

export const getTenantIdFromMatches = (matches: ReadonlyArray<MatchWithRouteId>): string | null => {
  const tenantId = matches.at(-1)?.params.tenantId;
  return typeof tenantId === 'string' ? tenantId : null;
};
