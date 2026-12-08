import { defineConfig } from 'vitest/config';

// The check reads another repository's release: it runs on its own schedule, never in the test suite.
export default defineConfig({
  test: {
    include: ['scripts/tls-pqc-injector-wording.check.ts'],
  },
});
