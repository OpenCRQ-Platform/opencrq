import { describe, expect, it } from 'vitest';
import { applicationNameFor, isCausedByReleaseFence, ReleaseFencedError } from './release-fence';

describe('the application name of a connection', () => {
  it('carries the commit date first, the version after', () => {
    expect(applicationNameFor({ version: '0.261127.0-dev.0fed327', committedAt: 1_764_250_212 })).toBe('opencrq:1764250212:0.261127.0-dev.0fed327');
  });

  it('carries no release for a process without one', () => {
    expect(applicationNameFor(undefined)).toBe('opencrq');
  });

  it('fits in what PostgreSQL keeps of it', () => {
    expect(applicationNameFor({ version: '0.261127.0-dev.0fed327', committedAt: 99_999_999_999 }).length).toBeLessThanOrEqual(63);
  });
});

describe('a failure caused by the release fence', () => {
  const fenced = new ReleaseFencedError(
    { version: '0.261127.0', committedAt: 1_764_250_000 },
    { version: '0.261130.0', committedAt: 1_764_500_000 },
  );

  it('is recognised directly', () => {
    expect(isCausedByReleaseFence(fenced)).toBe(true);
  });

  it('is recognised behind the query error that wraps it', () => {
    expect(isCausedByReleaseFence(new Error('Failed query: update "opencti_stream_state"', { cause: fenced }))).toBe(true);
  });

  it('is not any other failure, nor something that is not an error', () => {
    expect(isCausedByReleaseFence(new Error('connect ECONNREFUSED', { cause: new Error('socket') }))).toBe(false);
    expect(isCausedByReleaseFence('ReleaseFencedError')).toBe(false);
  });

  it('stops on a cause that loops back on itself', () => {
    const looping = new Error('outer');
    looping.cause = looping;
    expect(isCausedByReleaseFence(looping)).toBe(false);
  });
});
