import { registerEngine } from '../../engines/engines-manager';
import { createLogger } from '../../utils/logger';
import { OPENCTI_DRAIN_MS } from '../../utils/shutdown-budget';
import { settlesWithin } from '../../utils/utils';
import { registerFeature } from '../features-manager';
import { startAll, whenAllConsumersStopped } from './opencti-connector-manager';

const OPENCTI_FEATURE_KEY = 'opencti';

const { logWarn } = createLogger({ feature: 'opencti' });

registerFeature({
  key: OPENCTI_FEATURE_KEY,
  activate: () => {
    // Deferred to `onEnginesStarted` so this doesn't race the DB engine's migration
    // (the manager queries `opencti_connector_settings` on boot).
    registerEngine({
      key: OPENCTI_FEATURE_KEY,
      start: (signal) => ({
        onEnginesStarted: () => startAll(signal),
        // Before the database engine ends its pool, which each consumer's final flush still writes through.
        onEnginesStopping: async () => {
          if (!await settlesWithin(whenAllConsumersStopped(), OPENCTI_DRAIN_MS)) {
            logWarn('Shutdown drain timed out, OpenCTI stream work still running');
          }
        },
      }),
    });
  },
});
