import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { RELEASE_FENCED_EXIT_CODE } from '@app/back/src/utils/release-fence';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';

// The process manager is a script: only running its built bundle reaches its wiring.
const backRoot = path.dirname(createRequire(import.meta.url).resolve('@app/back/package.json'));
const distDir = path.join(backRoot, 'dist');
const processManagerPath = path.join(distDir, 'index-pm.mjs');
const backendIsBuilt = existsSync(processManagerPath);

if (!backendIsBuilt && !process.env.CI) {
  // eslint-disable-next-line no-console -- the only visible signal a plain `yarn test` gives for this skip
  console.warn('[process-manager-fenced-child.test.ts] Skipped: back is not built. Run `yarn workspace @app/back build` first.');
}

const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    server.close(() => (typeof address === 'object' && address ? resolve(address.port) : reject(new Error('No port'))));
  });
});

interface Started {
  process: ChildProcess,
  output: () => string,
  waitFor: (text: string, timeoutMs: number) => Promise<void>,
  exited: Promise<number | null>,
}

/** Starts the process manager with a single child, a script that exits with `childExitCode`. */
const startProcessManager = (childScript: string, childExitCode: number, healthPort: number): Started => {
  const started = spawn(process.execPath, [processManagerPath], {
    cwd: backRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      INIT_CWD: backRoot,
      ENV: 'production',
      FIXTURE_EXIT_CODE: String(childExitCode),
      HEALTHCHECK_HTTP_SERVER__PORT: String(healthPort),
      PROCESS_MANAGER__PROFILE: 'fence_test',
      PROCESS_MANAGER__HEARTBEAT_TIMEOUT: '60000',
      PROCESS_MANAGER__FENCE_TEST__CHILD__SCRIPT: path.relative(distDir, childScript),
      PROCESS_MANAGER__FENCE_TEST__CHILD__MEMORY: '128',
      TELEMETRY__OBSERVABILITY__SERVICE_NAME: 'fenced-child-test',
      TELEMETRY__OBSERVABILITY__PROMETHEUS__ENABLED: 'false',
      XTM_ONE__URL: 'http://127.0.0.1:1',
      XTM_ONE__TOKEN: 'fenced-child-test',
      XTM_ONE__PLATFORM_URL: 'http://127.0.0.1:1',
      POSTGRES__HOST: pgConfig.host,
      POSTGRES__PORT: String(pgConfig.port),
      POSTGRES__USER: pgConfig.user,
      POSTGRES__PASSWORD: pgConfig.password,
      POSTGRES__DATABASE: getWorkerDbName(),
    },
  });
  let output = '';
  const waiters: Array<() => void> = [];
  const onData = (chunk: Buffer) => {
    output += chunk.toString('utf8');
    waiters.forEach((check) => check());
  };
  started.stdout?.on('data', onData);
  started.stderr?.on('data', onData);
  const exited = new Promise<number | null>((resolve) => {
    started.once('exit', (code) => resolve(code));
  });
  const waitFor = (text: string, timeoutMs: number) => new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for "${text}". Output:\n${output}`)), timeoutMs);
    const check = () => {
      if (output.includes(text)) {
        clearTimeout(timer);
        resolve();
      }
    };
    waiters.push(check);
    check();
  });
  return { process: started, output: () => output, waitFor, exited };
};

const settledWithin = <T>(promise: Promise<T>, ms: number): Promise<T | 'pending'> => Promise.race([
  promise,
  new Promise<'pending'>((resolve) => {
    setTimeout(() => resolve('pending'), ms);
  }),
]);

describe.skipIf(!backendIsBuilt && !process.env.CI)('the process manager once a child has exited on its own', () => {
  let fixtureDir: string;
  let childScript: string;
  const started: Array<ChildProcess> = [];

  beforeAll(() => {
    expect(backendIsBuilt, 'back is not built — run `yarn workspace @app/back build`').toBe(true);
    fixtureDir = mkdtempSync(path.join(tmpdir(), 'fenced-child-'));
    childScript = path.join(fixtureDir, 'child.mjs');
    writeFileSync(childScript, 'setTimeout(() => process.exit(Number(process.env.FIXTURE_EXIT_CODE)), 300);\n');
  });

  afterEach(() => {
    while (started.length > 0) {
      started.pop()?.kill('SIGKILL');
    }
  });

  afterAll(() => {
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  it('should wait to be stopped, failing its health check, when a newer release fenced the child', async () => {
    const healthPort = await freePort();
    const processManager = startProcessManager(childScript, RELEASE_FENCED_EXIT_CODE, healthPort);
    started.push(processManager.process);

    await processManager.waitFor('waiting to be stopped', 15_000);
    await processManager.waitFor('All children exited', 5_000);
    expect(await settledWithin(processManager.exited, 2_000)).toBe('pending');
    const health = await fetch(`http://127.0.0.1:${healthPort}/health`);
    expect(health.status).toBe(503);

    processManager.process.kill('SIGTERM');
    expect(await settledWithin(processManager.exited, 5_000)).toBe(0);
    expect(processManager.output()).not.toContain('Process unexpectedly exited');
  });

  it('should exit with the child\'s code after any other exit', async () => {
    const processManager = startProcessManager(childScript, 3, await freePort());
    started.push(processManager.process);

    expect(await settledWithin(processManager.exited, 15_000)).toBe(3);
    expect(processManager.output()).toContain('Process unexpectedly exited');
  });
});
