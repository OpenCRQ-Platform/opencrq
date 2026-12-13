import { AsyncLocalStorage } from 'node:async_hooks';

const seeding = new AsyncLocalStorage<true>();

/** Runs `fn` as the platform seed, the one writer allowed to date a finding write in the past. */
export const runAsPlatformSeed = <T>(fn: () => Promise<T>): Promise<T> => seeding.run(true, fn);

export const isPlatformSeedRunning = (): boolean => seeding.getStore() === true;
