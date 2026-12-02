import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChildHealth } from './health-check-server';
import { createChildExitHandling } from './child-exit';
import { createHealthCheckServer, LIVENESS_PATH } from './health-check-server';
import { RELEASE_FENCED_EXIT_CODE } from './release-fence';

const HEARTBEAT_TIMEOUT_MS = 30_000;

describe('the process manager health check server', () => {
  const children = new Map<string, ChildHealth>();
  const exitCode = process.exitCode;
  let childExit: ReturnType<typeof createChildExitHandling>;
  let server: ReturnType<typeof createHealthCheckServer>;
  let baseUrl: string;

  const answers = async () => {
    const [readiness, liveness] = await Promise.all([fetch(`${baseUrl}/health`), fetch(`${baseUrl}${LIVENESS_PATH}`)]);
    return { readiness: readiness.status, liveness: liveness.status };
  };

  const setChildren = (status: ChildHealth['status'], lastHeartbeat = Date.now()) => {
    children.set('http', { status, lastHeartbeat });
    children.set('worker', { status, lastHeartbeat });
  };

  beforeEach(async () => {
    children.clear();
    childExit = createChildExitHandling({ logTrace: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logErrorFromError: vi.fn() });
    server = createHealthCheckServer({
      children,
      heartbeatTimeoutMs: HEARTBEAT_TIMEOUT_MS,
      isWaitingToBeStopped: childExit.isWaitingToBeStopped,
      logger: { logTrace: vi.fn() },
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- listening on a TCP port, never a pipe
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    childExit.onStopRequested();
    process.exitCode = exitCode;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('should answer 200 on both endpoints while every child runs', async () => {
    setChildren('RUNNING');

    expect(await answers()).toEqual({ readiness: 200, liveness: 200 });
  });

  it('should answer 503 on both endpoints while a child hangs past the heartbeat timeout', async () => {
    setChildren('RUNNING');
    children.set('worker', { status: 'RUNNING', lastHeartbeat: Date.now() - HEARTBEAT_TIMEOUT_MS - 1_000 });

    expect(await answers()).toEqual({ readiness: 503, liveness: 503 });
  });

  it('should keep liveness up, and readiness down, while it waits to be stopped after a release takeover', async () => {
    setChildren('RUNNING');
    childExit.onChildExit((onStop) => onStop?.(), { processName: 'worker', script: 'index-worker.mjs', code: RELEASE_FENCED_EXIT_CODE, signal: null });
    setChildren('EXITED');

    const liveness = await fetch(`${baseUrl}${LIVENESS_PATH}`);
    expect(liveness.status).toBe(200);
    expect(await liveness.json()).toMatchObject({ live: true, waitingToBeStopped: true });
    expect((await fetch(`${baseUrl}/health`)).status).toBe(503);
  });

  it('should take liveness down with readiness once a stop ends the wait', async () => {
    childExit.onChildExit((onStop) => onStop?.(), { processName: 'worker', script: 'index-worker.mjs', code: RELEASE_FENCED_EXIT_CODE, signal: null });
    setChildren('EXITED');
    childExit.onStopRequested();

    expect(await answers()).toEqual({ readiness: 503, liveness: 503 });
  });

  it('should answer 503 on both endpoints while the children boot, as before', async () => {
    setChildren('BOOTING');

    expect(await answers()).toEqual({ readiness: 503, liveness: 503 });
  });

  it('should answer readiness on any path other than the liveness one', async () => {
    setChildren('EXITED');
    childExit.onChildExit((onStop) => onStop?.(), { processName: 'worker', script: 'index-worker.mjs', code: RELEASE_FENCED_EXIT_CODE, signal: null });

    const root = await fetch(`${baseUrl}/`);
    expect(root.status).toBe(503);
    expect(await root.json()).toMatchObject({ healthy: false });
    expect((await fetch(`${baseUrl}${LIVENESS_PATH}?probe=1`)).status).toBe(200);
  });

  it('should answer readiness on a target no URL parser accepts', async () => {
    setChildren('RUNNING');

    // `fetch` normalises the target, so the raw one goes through `node:http`.
    const status = await new Promise<number | undefined>((resolve, reject) => {
      request(`${baseUrl}/`, { path: '//[' }, (res) => {
        res.resume();
        resolve(res.statusCode);
      }).on('error', reject).end();
    });

    expect(status).toBe(200);
  });
});
