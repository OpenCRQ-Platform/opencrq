import { dbEngine } from '../../engines/db';
import { httpServerEngine } from '../../engines/http-server';
import { count } from '../../services/usage-telemetry';
import { registerFeature } from '../features-manager';
import { appRouter } from './app-router-router';
import { servedProcedureManifest } from './served-procedure-manifest';
import { usageTelemetryHooks } from './usage-telemetry-hooks';

const APP_ROUTER_FEATURE_KEY = 'app-router';

const activateAppRouter = () => {
  const { db, checkConnection } = dbEngine;

  // Anonymous usage telemetry hooks (feature activation counts only), injected so the tRPC routers
  // stay free of the telemetry storage.
  const { appRouter: telemetry } = usageTelemetryHooks(count);
  httpServerEngine.registerRouter(({ publicProcedure }) => appRouter({ publicProcedure }, db, checkConnection, telemetry, servedProcedureManifest));
};

registerFeature({
  key: APP_ROUTER_FEATURE_KEY,
  activate: activateAppRouter,
});
