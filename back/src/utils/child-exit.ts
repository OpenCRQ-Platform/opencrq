import { RELEASE_FENCED_EXIT_CODE } from './release-fence';

/**
 * What the process manager does once a child has exited on its own: a child a newer release fenced
 * makes it wait to be stopped, any other exit makes it exit with a code that is not 0.
 */
export type ChildExitPlan = { fenced: true } | { fenced: false, exitCode: number };

export const planAfterChildExit = (code: number | null): ChildExitPlan => (
  code === RELEASE_FENCED_EXIT_CODE ? { fenced: true } : { fenced: false, exitCode: code || 1 }
);
