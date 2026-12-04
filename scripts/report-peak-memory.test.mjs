/**
 * Pins what the lint job reads from each ESLint process: the reporter prints its resident peak and
 * the heap limit it ran under, warns in GitHub Actions only once the margin falls under 1.5 GB, and
 * never changes the exit code of the process it reports on. Run with `yarn test:scripts`.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPORTER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'ci', 'report-peak-memory.mjs');

const run = ({ heapMb, workspace, code = '', githubActions = true }) => {
  const env = { ...process.env };
  delete env.LINT_WORKSPACE;
  delete env.NODE_OPTIONS;
  delete env.GITHUB_ACTIONS;
  if (workspace !== undefined) {
    env.LINT_WORKSPACE = workspace;
  }
  if (githubActions) {
    env.GITHUB_ACTIONS = 'true';
  }
  return spawnSync(
    process.execPath,
    [`--max-old-space-size=${heapMb}`, '--import', REPORTER, '-e', code],
    { env, encoding: 'utf8' },
  );
};

describe('report-peak-memory', () => {
  it('prints the resident peak and the heap limit, without a warning under a large margin', () => {
    const { stderr } = run({ heapMb: 4096, workspace: 'front' });
    const lines = stderr.split('\n').filter((line) => line.startsWith('peak memory of'));
    assert.equal(lines.length, 1);
    const [, resident, limit] = /^peak memory of front: (\d+) MB resident, heap limit (\d+) MB$/.exec(lines[0]);
    assert.ok(Number(resident) > 0);
    assert.ok(Number(limit) >= 4096 && Number(limit) <= 4400, `heap limit ${limit}`);
    assert.ok(!stderr.includes('::warning::'));
  });

  it('warns when the heap limit is less than 1.5 GB above the resident peak', () => {
    const { stderr } = run({ heapMb: 1024, workspace: 'front' });
    assert.match(stderr, /::warning::lint front peaked at \d+ MB resident against its \d+ MB heap limit, a margin of \d+ MB, under 1\.5 GB:/);
  });

  it('counts memory outside the V8 heap, and prints a negative margin once above the heap limit', () => {
    const { stderr } = run({ heapMb: 128, workspace: 'front', code: 'globalThis.b = Buffer.alloc(400 * 2 ** 20, 1)' });
    const [, resident] = /^peak memory of front: (\d+) MB resident/m.exec(stderr);
    assert.ok(Number(resident) >= 400, `resident ${resident}`);
    assert.match(stderr, /, a margin of -\d+ MB, under 1\.5 GB:/);
  });

  it('does not warn outside GitHub Actions, where the heap limit is not the job\'s', () => {
    const { stderr } = run({ heapMb: 1024, workspace: 'front', githubActions: false });
    assert.match(stderr, /^peak memory of front: /m);
    assert.ok(!stderr.includes('::warning::'));
  });

  it('names the process eslint when the workspace is not set', () => {
    const { stderr } = run({ heapMb: 4096 });
    assert.match(stderr, /^peak memory of eslint: /m);
  });

  it('passes the exit code of the process through', () => {
    assert.equal(run({ heapMb: 4096, code: 'process.exitCode = 3' }).status, 3);
  });
});
