import { dbEngine } from '../../engines/db';
import { httpServerEngine } from '../../engines/http-server';
import { createLogger } from '../../utils/logger';
import { registerFeature } from '../features-manager';
import { createObservationsRouteDeps } from './observations-deps';
import { registerObservationsRoutes } from './observations-routes';

const { logFromError } = createLogger({ feature: 'observations-api' });

registerFeature({
  key: 'observations-api',
  activate: () => {
    httpServerEngine.registerHttpRoutes((server) => {
      registerObservationsRoutes(server, createObservationsRouteDeps(dbEngine.db, (error, message) => logFromError(error, message)));
    });
  },
});
