import { clientReportQueue } from '../stores/client-report-queue';

const RELOADED_AT_KEY = 'app:chunk-reload-at';
// Covers the reload and the route it lands on: a chunk failing again this soon is unreachable, not
// one a redeploy removed, and a reload would loop.
const RELOAD_GUARD_MS = 60_000;

/**
 * Whether a failed chunk download may reload the page, recording the reload when it may. Never
 * without session storage to record it in, since nothing would then stop a loop.
 */
export const claimChunkReload = (storage: () => Pick<Storage, 'getItem' | 'setItem'>, now: number): boolean => {
  try {
    const store = storage();
    const reloadedAt = Number(store.getItem(RELOADED_AT_KEY));
    if (Number.isFinite(reloadedAt) && now - reloadedAt < RELOAD_GUARD_MS) {
      return false;
    }
    store.setItem(RELOADED_AT_KEY, String(now));
    return true;
  } catch {
    return false;
  }
};

/**
 * A redeploy renames every chunk, so a tab opened before it fails to load a module or a stylesheet it
 * had not loaded yet: reload it once onto the new version. The error still reaches its importer,
 * since cancelling it would resolve the import to `undefined`: for a route module, TanStack's
 * `lazyRouteComponent` then reloads too, in the same page, behind a guard of its own, so a module
 * still missing after that one reload reaches the error boundary.
 */
export const reloadOnMissingChunk = (): void => {
  window.addEventListener('vite:preloadError', () => {
    if (claimChunkReload(() => window.sessionStorage, Date.now())) {
      clientReportQueue.ignoreChunkErrorsUntilReload();
      window.location.reload();
    }
  });
};
