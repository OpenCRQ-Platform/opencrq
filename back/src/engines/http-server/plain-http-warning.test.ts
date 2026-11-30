import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { fastify } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPlainHttpPageRequest, registerSpaWithPlainHttpWarning } from './plain-http-warning';

const pageRequest = (hostname: string, headers: Record<string, string> = {}, encrypted = false) => ({
  hostname,
  headers,
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- only the socket's TLS flag is read
  raw: { socket: encrypted ? { encrypted: true } : {} } as never,
});

describe('isPlainHttpPageRequest', () => {
  it.each(['localhost', 'app.localhost', '127.0.0.1', '127.1.2.3', '[::1]', '::1'])('ignores the loopback host %s', (hostname) => {
    expect(isPlainHttpPageRequest(pageRequest(hostname))).toBe(false);
  });

  it('ignores a request that arrived over TLS on its own socket', () => {
    expect(isPlainHttpPageRequest(pageRequest('10.0.0.5', {}, true))).toBe(false);
  });

  it('ignores a request a proxy received over HTTPS', () => {
    expect(isPlainHttpPageRequest(pageRequest('opencrq.lab', { 'x-forwarded-proto': 'https' }))).toBe(false);
    expect(isPlainHttpPageRequest(pageRequest('opencrq.lab', { 'x-forwarded-proto': 'HTTPS, http' }))).toBe(false);
  });

  it('flags a request a proxy received over plain HTTP', () => {
    expect(isPlainHttpPageRequest(pageRequest('opencrq.lab', { 'x-forwarded-proto': 'http' }))).toBe(true);
  });

  it('flags a plain HTTP request with no proxy in front', () => {
    expect(isPlainHttpPageRequest(pageRequest('10.0.0.5'))).toBe(true);
  });
});

describe('registerSpaWithPlainHttpWarning', () => {
  let root: string;
  let server: FastifyInstance;
  let clock: number;
  const logWarn = vi.fn();

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'plain-http-warning-'));
    writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>OpenCRQ</title>');
    writeFileSync(path.join(root, 'app.js'), 'export {};');
    clock = 0;
    logWarn.mockReset();
    server = fastify();
    registerSpaWithPlainHttpWarning(server, {
      root, logWarn, expectedAddress: 'https://opencrq.lab', now: () => clock, intervalMs: 1000, maxTrackedAddresses: 2,
    });
    server.get('/api/ping', () => ({ ok: true }));
    server.get('/api/proxied', (_req, reply) => reply.type('text/html').send('<html>upstream error</html>'));
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  });

  const get = (url: string, host: string, headers: Record<string, string> = {}) => server.inject({ method: 'GET', url, headers: { host, ...headers } });

  it('warns once with the address opened and the configured one, for the root and the fallback alike', async () => {
    await get('/', '10.0.0.5:4000');
    await get('/assessments', '10.0.0.5:4000');

    expect(logWarn).toHaveBeenCalledTimes(1);
    expect(logWarn.mock.calls[0][0]).toContain('OpenCRQ was opened at http://10.0.0.5:4000: it must be served over HTTPS (configured address: https://opencrq.lab)');
    expect(logWarn.mock.calls[0][0]).toContain('X-Forwarded-Proto');
  });

  it('warns again for the same address once the interval has passed, and at once for another address', async () => {
    await get('/', '10.0.0.5:4000');
    await get('/', '10.0.0.6:4000');
    clock = 999;
    await get('/', '10.0.0.5:4000');
    clock = 1000;
    await get('/', '10.0.0.5:4000');

    expect(logWarn.mock.calls.map(([, meta]) => meta))
      .toEqual(['http://10.0.0.5:4000', 'http://10.0.0.6:4000', 'http://10.0.0.5:4000'].map((address) => expect.objectContaining({ address })));
  });

  it('keeps the addresses warned within the interval when the map is full, and skips a new one until an entry expires', async () => {
    await get('/', '10.0.0.5:4000');
    await get('/', '10.0.0.6:4000');
    await get('/', '10.0.0.7:4000');
    await get('/', '10.0.0.5:4000');
    clock = 1000;
    await get('/', '10.0.0.7:4000');

    expect(logWarn.mock.calls.map(([, meta]) => meta))
      .toEqual(['http://10.0.0.5:4000', 'http://10.0.0.6:4000', 'http://10.0.0.7:4000'].map((address) => expect.objectContaining({ address })));
  });

  it('stays silent on assets and API calls, an API reply with an HTML body included', async () => {
    const proxied = await get('/api/proxied', '10.0.0.5:4000');
    await get('/app.js', '10.0.0.5:4000');
    await get('/api/ping', '10.0.0.5:4000');

    expect(proxied.headers['content-type']).toContain('text/html');

    expect(logWarn).not.toHaveBeenCalled();
  });

  it('stays silent at localhost and behind a proxy that received HTTPS', async () => {
    await get('/', 'localhost:4000');
    await get('/', 'opencrq.lab', { 'x-forwarded-proto': 'https' });

    expect(logWarn).not.toHaveBeenCalled();
  });
});
