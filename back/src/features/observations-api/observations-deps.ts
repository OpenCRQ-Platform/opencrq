import type { DrizzleDB } from '@app/module';
import { createServices, findingSourcesService, serviceAccountTokensService, supportingAssetsService } from '@app/module';
import type { ObservationsRouteDeps, ServiceAccountIdentity } from './observations-routes';
import { createInFlightGate, createRateLimiter } from './rate-limiter';

const CALLS_PER_MINUTE = 60;
const CALLS_AT_ONCE = 4;

/** The route's dependencies on the module: the account's own origin scopes every read and write to its tenant. */
export const createObservationsRouteDeps = (db: DrizzleDB, logError: ObservationsRouteDeps['logError']): ObservationsRouteDeps => {
  const services = createServices([serviceAccountTokensService, findingSourcesService, supportingAssetsService], db);
  const asAccount = ({ serviceAccountId, tenantId }: ServiceAccountIdentity) => services.withOrigin({ type: 'connector', serviceAccountId, tenantId });
  return {
    authenticate: (rawToken) => services.withOrigin({ type: 'system' }).serviceAccountTokens.validateToken(rawToken),
    findSource: (account) => asAccount(account).findingSources.findOutsideSourceByAccount(account.serviceAccountId),
    apply: (account, source, items) => asAccount(account).supportingAssets.applyOutsideMessages(source, items),
    record: (account, source, call) => asAccount(account).findingSources.recordCall(source.id, call),
    limiter: createRateLimiter({ capacity: CALLS_PER_MINUTE, windowMs: 60_000 }),
    inFlight: createInFlightGate({ max: CALLS_AT_ONCE }),
    logError,
  };
};
