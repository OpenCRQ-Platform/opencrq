// Loaded by `node --import` in each ESLint process of scripts/ci/lint.sh. The resident peak is the
// figure compared, since it is the one the lint job's heap margin is kept against. The warning is
// for the job only: a local run has Node's default heap limit, not the job's.
import v8 from 'node:v8';

const MARGIN_MB = 1536;

process.on('exit', () => {
  const name = process.env.LINT_WORKSPACE ?? 'eslint';
  const resident = Math.round(process.resourceUsage().maxRSS / 1024);
  const limit = Math.round(v8.getHeapStatistics().heap_size_limit / 2 ** 20);
  process.stderr.write(`peak memory of ${name}: ${resident} MB resident, heap limit ${limit} MB\n`);
  const margin = limit - resident;
  if (process.env.GITHUB_ACTIONS === 'true' && margin < MARGIN_MB) {
    process.stderr.write(
      `::warning::lint ${name} peaked at ${resident} MB resident against its ${limit} MB heap limit, a margin of ${margin} MB, under ${MARGIN_MB / 1024} GB: cut its memory or raise the lint job's NODE_OPTIONS\n`,
    );
  }
});
