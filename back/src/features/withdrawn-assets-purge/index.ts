import type { JobCatalogueKind } from '@app/module';
import { jobRuntimeEngine } from '../../engines/job-runtime';
import { registerFeature } from '../features-manager';
import { withdrawnAssetsPurgeHandler } from './withdrawn-assets-purge-handler';

const WITHDRAWN_ASSETS_PURGE_JOB = 'withdrawn-assets-purge' satisfies JobCatalogueKind;

registerFeature({
  key: 'withdrawn-assets-purge',
  activate: () => {
    jobRuntimeEngine.registerHandler(WITHDRAWN_ASSETS_PURGE_JOB, withdrawnAssetsPurgeHandler, { daily: true });
  },
});
