import { JOB_LEASE_MS } from '@app/module';
import { describe, expect, it } from 'vitest';
import { CHILD_EXIT_DEADLINE_MS, CHILD_STOP_DEADLINE_MS, JOB_DRAIN_MS, JOB_RELEASE_HOLD_MS, JOB_RELEASE_SETTLE_MS } from '../../utils/shutdown-budget';
import { DEFAULT_LEASE_RENEW_INTERVAL_MS } from './execution-loop';

describe('the shutdown budget of a job preempted by the stop', () => {
  it('should release the job inside the drain, before the database pools close', () => {
    expect(JOB_RELEASE_SETTLE_MS).toBeLessThan(JOB_DRAIN_MS);
  });

  it('should hold a job released under a running handler until the process is killed', () => {
    expect(JOB_RELEASE_SETTLE_MS + JOB_RELEASE_HOLD_MS).toBeGreaterThanOrEqual(CHILD_STOP_DEADLINE_MS);
    expect(JOB_RELEASE_SETTLE_MS + JOB_RELEASE_HOLD_MS).toBeGreaterThanOrEqual(CHILD_EXIT_DEADLINE_MS);
  });

  // A release the database refuses leaves the job to its lease, last renewed up to one interval
  // before the release: it must not lapse while the handler can still write.
  it('should keep a lease alive past the process stop', () => {
    const lastRenewal = JOB_RELEASE_SETTLE_MS - DEFAULT_LEASE_RENEW_INTERVAL_MS;
    expect(lastRenewal + JOB_LEASE_MS).toBeGreaterThanOrEqual(CHILD_STOP_DEADLINE_MS);
  });
});
