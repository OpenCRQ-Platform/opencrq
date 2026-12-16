import { StructuredError } from '@app/utils';
import { memoizePerRequest } from './per-request-memo';

type ClientOrConnectorOrigin =
  | { type: 'client', tenantId: string | undefined, userId: string }
  | { type: 'connector', tenantId: string };

/**
 * Whether `origin` may read tenant-keyed deployment config (e.g. `connectors.*`) for its own
 * `tenantId`. A connector's tenantId is already bound server-side to its service account, but a
 * client's comes straight off the unauthenticated `x-tenant-id` header, so it must be checked
 * against the tenants the caller reaches before being trusted: `callerReachesTenant` answers
 * through the tenants policy (`tenants.callerReachesTenant`), so the super administrator, who is a
 * member of none, passes as the policies let it.
 */
export const isOriginAuthorizedForItsTenant = async (
  origin: ClientOrConnectorOrigin,
  callerReachesTenant: (tenantId: string) => Promise<boolean>,
): Promise<boolean> => {
  if (!origin.tenantId) {
    return false;
  }
  return origin.type === 'connector' || callerReachesTenant(origin.tenantId);
};

const membershipOnce = memoizePerRequest<boolean>();

/** `callerReachesTenant` for `tenantId`, answered once per `request` (see `memoizePerRequest`). */
export const callerReachesTenantOnce = (
  request: object,
  tenantId: string,
  callerReachesTenant: (tenantId: string) => Promise<boolean>,
): Promise<boolean> => membershipOnce(request, tenantId, () => callerReachesTenant(tenantId));

/**
 * A tenant procedure called for a tenant the caller does not reach. Its `reason` is what the front
 * switches on to drop the error toast of every query it fails, since the tenant route already sends
 * the reader away.
 */
export class TenantAccessDeniedError extends StructuredError {
  override readonly name: string = 'TenantAccessDeniedError';

  override readonly reason: string = 'TENANT_ACCESS_DENIED';

  constructor() {
    super('You do not have access to this tenant', { data: {} });
  }
}
