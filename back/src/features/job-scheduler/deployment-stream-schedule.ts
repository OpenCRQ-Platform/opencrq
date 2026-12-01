import type { EnqueueJobOptions, EnqueueJobResult, RunSummary } from '@app/module';
import type { DeploymentConnection, OpenctiBindingSettings } from '../deployment-integrations/deployment-integrations';
import {
  DEPLOYMENT_STREAM_MAX_ATTEMPTS,
  deploymentServiceAccountId,
  OPENCTI_DEPLOYMENT_STREAM_JOB,
  openctiBindingKind,
  openctiDeploymentStreamKey,
} from '../deployment-integrations/deployment-integrations';
import { retryDue } from './connector-schedule';

/** How long a tenant not connected waits after a provisioning run before the next one. */
export const DEPLOYMENT_STREAM_RETRY_MS = 5 * 60 * 1000;

/**
 * Whether the tenant still owes a provisioning: nothing is bound (OpenCTI was down, or the token
 * lacked a right), or the binding is the deployment's own and its stream no longer authenticates,
 * which is how OpenCTI answers for a stream deleted there. A binding an admin made owes none.
 */
export const needsDeploymentStream = (settings: OpenctiBindingSettings | null | undefined): boolean => {
  const binding = openctiBindingKind(settings);
  return binding === 'none' || (binding === 'deployment' && settings?.authFailedAt !== null);
};

/**
 * Whether the binding is an admin's on the deployment account, which the provisioning adopts when it
 * sits on the managed stream: how a binding made before its owner was stored reads. The account alone
 * cannot tell it from an admin who kept the preselected account, so it is retried only until a run
 * has succeeded.
 */
export const mayAdoptDeploymentStream = (tenantId: string, settings: OpenctiBindingSettings | null | undefined): boolean =>
  openctiBindingKind(settings) === 'admin' && !!settings?.streamId
  && settings.serviceAccountId === deploymentServiceAccountId(tenantId, 'opencti');

export interface DeploymentStreamScheduleDeps {
  connection: (tenantId: string) => DeploymentConnection | undefined,
  getSettings: (tenantId: string) => Promise<OpenctiBindingSettings | null | undefined>,
  jobs: {
    getRunSummariesByKind: (tenantId: string, kinds: ReadonlyArray<string>) => Promise<Array<RunSummary>>,
    enqueueJob: (options: EnqueueJobOptions) => Promise<EnqueueJobResult>,
  },
  now: () => number,
}

export type DeploymentStreamScheduleReport = { outcome: 'skipped' | 'skipped_active' | 'enqueued' };

/**
 * Whether a tenant that owes no provisioning still gets a run: an admin binding awaiting adoption until
 * a run has succeeded, and a deployment binding whose last run did not succeed, so a run that failed
 * while the peer was starting is replaced and the kind does not read as failing for good.
 */
const retryOwedWhenConnected = (tenantId: string, settings: OpenctiBindingSettings | null | undefined, summary: RunSummary | undefined): boolean => {
  const lastStatus = summary?.lastTerminalRun?.status;
  if (mayAdoptDeploymentStream(tenantId, settings)) {
    return lastStatus !== 'succeeded';
  }
  return openctiBindingKind(settings) === 'deployment' && lastStatus !== undefined && lastStatus !== 'succeeded';
};

/**
 * Asks for the tenant's provisioning again while it is not connected, its binding awaits adoption, or
 * the deployment's binding has a last run that did not succeed, at most once per retry period.
 */
export const runDeploymentStreamSchedule = async (
  tenantId: string,
  deps: DeploymentStreamScheduleDeps,
): Promise<DeploymentStreamScheduleReport> => {
  if (!deps.connection(tenantId)) {
    return { outcome: 'skipped' };
  }
  const settings = await deps.getSettings(tenantId);
  const owed = needsDeploymentStream(settings);
  if (!owed && !mayAdoptDeploymentStream(tenantId, settings) && openctiBindingKind(settings) !== 'deployment') {
    return { outcome: 'skipped' };
  }
  const [summary] = await deps.jobs.getRunSummariesByKind(tenantId, [OPENCTI_DEPLOYMENT_STREAM_JOB]);
  if ((!owed && !retryOwedWhenConnected(tenantId, settings, summary)) || !retryDue(summary, deps.now(), DEPLOYMENT_STREAM_RETRY_MS)) {
    return { outcome: 'skipped' };
  }
  const enqueued = await deps.jobs.enqueueJob({
    kind: OPENCTI_DEPLOYMENT_STREAM_JOB,
    tenantId,
    payload: {},
    idempotencyKey: openctiDeploymentStreamKey(tenantId),
    triggeredBy: 'scheduler',
    interactive: false,
    skipIfActive: true,
    maxAttempts: DEPLOYMENT_STREAM_MAX_ATTEMPTS,
  });
  return { outcome: enqueued.alreadyExisted ? 'skipped_active' : 'enqueued' };
};
