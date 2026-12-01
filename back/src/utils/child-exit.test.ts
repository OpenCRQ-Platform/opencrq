import { describe, expect, it } from 'vitest';
import { planAfterChildExit } from './child-exit';
import { RELEASE_FENCED_EXIT_CODE } from './release-fence';

describe('what the process manager does once a child has exited on its own', () => {
  it('should wait to be stopped when a newer release fenced the child', () => {
    expect(planAfterChildExit(RELEASE_FENCED_EXIT_CODE)).toEqual({ fenced: true });
  });

  it('should exit with the child\'s code, never 0, after any other exit', () => {
    expect(planAfterChildExit(3)).toEqual({ fenced: false, exitCode: 3 });
    expect(planAfterChildExit(0)).toEqual({ fenced: false, exitCode: 1 });
    expect(planAfterChildExit(null)).toEqual({ fenced: false, exitCode: 1 });
  });
});
