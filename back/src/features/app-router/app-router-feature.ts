import { dbEngine } from '../../engines/db';
import { httpServerEngine } from '../../engines/http-server';
import { count } from '../../services/usage-telemetry';
import { readUsageTelemetryStatus } from '../../services/usage-telemetry/usage-status-read';
import { setXtmOneCallHook } from '../../trpc';
import { registerFeature } from '../features-manager';
import { appRouter } from './app-router-router';
import { servedProcedureManifest } from './served-procedure-manifest';
import { usageTelemetryHooks } from './usage-telemetry-hooks';

const APP_ROUTER_FEATURE_KEY = 'app-router';

const activateAppRouter = () => {
  const { db, checkConnection } = dbEngine;

  // Anonymous usage telemetry hooks (feature activation counts only), injected so the tRPC routers
  // stay free of the telemetry storage.
  const { appRouter: telemetry, onXtmOneCall } = usageTelemetryHooks(count);
  setXtmOneCallHook(onXtmOneCall);
  httpServerEngine.registerRouter(({ publicProcedure }) => appRouter({ publicProcedure }, db, checkConnection, { ...telemetry, readUsageTelemetryStatus: () => readUsageTelemetryStatus(db) }, servedProcedureManifest));
};

registerFeature({
  key: APP_ROUTER_FEATURE_KEY,
  activate: activateAppRouter,
});
