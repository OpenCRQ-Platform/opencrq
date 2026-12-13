import { describe, expect, it } from 'vitest';
import { isPlatformSeedRunning, runAsPlatformSeed } from './seed-replay';

describe('the platform seed scope', () => {
  it('holds inside the seed, across awaits, and nowhere else', async () => {
    expect(isPlatformSeedRunning()).toBe(false);
    const inside = await runAsPlatformSeed(async () => {
      await Promise.resolve();
      return isPlatformSeedRunning();
    });
    expect(inside).toBe(true);
    expect(isPlatformSeedRunning()).toBe(false);
  });
});
