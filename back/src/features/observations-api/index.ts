import { createServices, findingSourcesService, serviceAccountTokensService, supportingAssetsService } from '@app/module';
import { dbEngine } from '../../engines/db';
import { httpServerEngine } from '../../engines/http-server';
import { createLogger } from '../../utils/logger';
import { registerFeature } from '../features-manager';
import { registerObservationsRoutes } from './observations-routes';
import { createRateLimiter } from './rate-limiter';

const { logFromError } = createLogger({ feature: 'observations-api' });

const CALLS_PER_MINUTE = 60;

registerFeature({
  key: 'observations-api',
  activate: () => {
    httpServerEngine.registerHttpRoutes((server) => {
      const services = createServices([serviceAccountTokensService, findingSourcesService, supportingAssetsService], dbEngine.db);
      const asAccount = ({ serviceAccountId, tenantId }: { serviceAccountId: string, tenantId: string }) =>
        services.withOrigin({ type: 'connector', serviceAccountId, tenantId });
      registerObservationsRoutes(server, {
        authenticate: (rawToken) => services.withOrigin({ type: 'system' }).serviceAccountTokens.validateToken(rawToken),
        findSource: (account) => asAccount(account).findingSources.findOutsideSourceByAccount(account.serviceAccountId),
        apply: (account, source, items) => asAccount(account).supportingAssets.applyOutsideMessages(source, items),
        limiter: createRateLimiter({ capacity: CALLS_PER_MINUTE, windowMs: 60_000 }),
        logError: (error, message) => logFromError(error, message),
      });
    });
  },
});
