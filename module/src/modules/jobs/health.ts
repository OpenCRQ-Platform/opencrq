import type { TerminalRunStatus } from './schema';

export const JOB_HEALTHS = ['running', 'queued', 'never_ran', 'healthy', 'failing'] as const;
export type JobHealth = (typeof JOB_HEALTHS)[number];

interface JobHealthInput {
  activeRunStatus: 'queued' | 'running' | null,
  /** Null when no run has ever stopped, which is what `never_ran` reads. */
  lastTerminalRunStatus: TerminalRunStatus | null,
}

/**
 * The health of a job kind. Conditions are ordered and the first match wins, which puts a run in
 * flight above the last terminal run: `running` reads `running`, `queued` reads `queued`, either
 * even if the previous run reached the dead-letter queue.
 *
 * A cancelled run reads `healthy`: it is a deliberate stop, not a failure.
 */
export const deriveJobHealth = ({ activeRunStatus, lastTerminalRunStatus }: JobHealthInput): JobHealth => {
  if (activeRunStatus === 'running') {
    return 'running';
  }
  if (activeRunStatus === 'queued') {
    return 'queued';
  }
  if (lastTerminalRunStatus === null) {
    return 'never_ran';
  }
  return lastTerminalRunStatus === 'dlq' ? 'failing' : 'healthy';
};

/**
 * The health of each job kind in each tenant, never merged across tenants, so XTM One names the
 * tenant whose job fails: a kind failing in one tenant and healthy in another is two rows. Sorted
 * by kind, then tenant id, so two equal platforms give equal answers.
 */
export const tenantJobHealths = <T extends { kind: string, tenantId: string }>(perTenant: ReadonlyArray<T>): Array<T> =>
  [...perTenant].sort((a, b) => a.kind.localeCompare(b.kind) || a.tenantId.localeCompare(b.tenantId));
