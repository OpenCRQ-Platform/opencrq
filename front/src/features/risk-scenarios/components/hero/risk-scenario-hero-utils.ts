import type { MissingDataKey } from '../use-missing-data-items';

/** The items of `useMissingDataItems` that an input edited since the latest run raises. */
const EDITED_SINCE_RUN_KEYS: ReadonlySet<MissingDataKey> = new Set(['what-if-stale', 'financial-stale', 'tef-stale']);

export const inputsChangedSinceRun = (items: ReadonlyArray<{ key: MissingDataKey }>): boolean =>
  items.some((item) => EDITED_SINCE_RUN_KEYS.has(item.key));

export type LastRunState = 'pending' | 'failed' | 'running' | 'never' | 'outdated' | 'current';

/**
 * `latestRun` is undefined while it loads and null when the scenario never ran. A run going on is
 * said first: the latest run it is about to replace says nothing about it.
 */
export const lastRunState = ({ latestRun, failed, isRunning, inputsChanged }: {
  latestRun: { createdAt: string | Date } | null | undefined,
  failed: boolean,
  isRunning: boolean,
  inputsChanged: boolean,
}): LastRunState => {
  if (isRunning) {
    return 'running';
  }
  if (latestRun === undefined) {
    return failed ? 'failed' : 'pending';
  }
  if (latestRun === null) {
    return 'never';
  }
  return inputsChanged ? 'outdated' : 'current';
};
