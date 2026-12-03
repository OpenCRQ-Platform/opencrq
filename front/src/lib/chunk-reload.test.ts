import { describe, expect, it } from 'vitest';
import { claimChunkReload } from './chunk-reload';

const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
};

describe('claimChunkReload', () => {
  it('should reload on a first failure, and not again within the guard window', () => {
    const storage = memoryStorage();
    expect(claimChunkReload(() => storage, 1_000_000)).toBe(true);
    expect(claimChunkReload(() => storage, 1_030_000)).toBe(false);
  });

  it('should reload again once the guard window has passed, for a later redeploy', () => {
    const storage = memoryStorage();
    expect(claimChunkReload(() => storage, 1_000_000)).toBe(true);
    expect(claimChunkReload(() => storage, 1_060_000)).toBe(true);
  });

  it('should never reload without a session storage to record it in', () => {
    expect(claimChunkReload(() => {
      throw new Error('The operation is insecure.');
    }, 1_000_000)).toBe(false);
    expect(claimChunkReload(() => ({
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    }), 1_000_000)).toBe(false);
  });
});
